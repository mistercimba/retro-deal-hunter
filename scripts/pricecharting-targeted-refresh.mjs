import {
  normalizeTitle,
  parseProductPage,
  parseSearchLinks,
  platformConfig,
  slugifyTitle
} from './pricecharting.mjs';
import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  PRICECHARTING_LOCAL_LOOKUP_REASONS,
  classifyPricechartingLocalLookup
} from './pricecharting-local-miss.mjs';
import {
  mergePricechartingPalSupplement,
  PRICECHARTING_PAL_SUPPLEMENT_SOURCE,
  PRICECHARTING_PAL_SUPPLEMENT_VERSION,
  validatePricechartingPalSupplement
} from './pricecharting-pal-supplement.mjs';

const PC_BASE = 'https://www.pricecharting.com';
const RETRYABLE = new Set([500, 502, 503, 504]);
const REPAIRABLE_REASONS = new Set([
  PRICECHARTING_LOCAL_LOOKUP_REASONS.NOT_IN_LOCAL_CATALOG,
  PRICECHARTING_LOCAL_LOOKUP_REASONS.LOCAL_MATCH_FAILED,
  PRICECHARTING_LOCAL_LOOKUP_REASONS.PRICE_DATA_MISSING
]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const optionalNumber = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(value)
  : null;

function palSlug(platform) {
  return platformConfig(platform)?.slugs?.find((slug) => slug.startsWith('pal-')) ?? null;
}

function allowedPalUrl(urlValue, platform) {
  try {
    const url = new URL(urlValue, PC_BASE);
    const parts = url.pathname.toLowerCase().split('/').filter(Boolean);
    return url.protocol === 'https:' && url.hostname === 'www.pricecharting.com'
      && parts[0] === 'game' && parts[1] === palSlug(platform) && Boolean(parts[2]);
  } catch {
    return false;
  }
}

function antiBot(status, text) {
  return status === 403 || status === 429
    || /captcha|cloudflare|verify you are human|rate\s*limit|too many requests/i.test(String(text ?? ''));
}

function repairStatusFromHttp(status, text) {
  if (status === 429 || /rate\s*limit|too many requests/i.test(String(text ?? ''))) return 'rate-limited';
  return 'anti-bot';
}

export async function fetchTargetedPricechartingPalProduct({
  platform,
  title,
  fetchImpl = globalThis.fetch,
  maxRequests = 4,
  requestDelayMs = 0,
  timeoutMs = 25_000
} = {}) {
  const slug = palSlug(platform);
  const queryTitle = String(title ?? '').trim();
  const budget = Math.max(0, Math.min(4, Math.floor(Number(maxRequests) || 0)));
  if (!slug || !queryTitle) {
    return { status: 'unsupported', result: null, httpAttempts: 0, stopReason: 'unsupported-platform-or-empty-title' };
  }
  if (!budget) return { status: 'budget-exhausted', result: null, httpAttempts: 0, stopReason: 'zero-budget' };

  let httpAttempts = 0;
  let stopReason = null;
  const get = async (url) => {
    let lastError = null;
    for (let retry = 0; retry < 2; retry += 1) {
      if (httpAttempts >= budget) return { budgetExhausted: true };
      httpAttempts += 1;
      try {
        const response = await fetchImpl(url, {
          headers: {
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
            Referer: PC_BASE,
            'User-Agent': 'Mozilla/5.0 retro-pricecharting-targeted-refresh/1.0'
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(timeoutMs)
        });
        const text = await response.text();
        if (requestDelayMs) await sleep(requestDelayMs);
        if (antiBot(response.status, text)) {
          stopReason = repairStatusFromHttp(response.status, text);
          return { blocked: true };
        }
        if (response.status === 404) return { missing: true, url: response.url || url };
        if (!response.ok) {
          lastError = new Error(`PriceCharting HTTP ${response.status}`);
          if (RETRYABLE.has(response.status) && retry === 0 && httpAttempts < budget) continue;
          return { error: lastError.message };
        }
        return { text, url: response.url || url };
      } catch (error) {
        lastError = error;
        if (retry === 0 && httpAttempts < budget) continue;
        return { error: `PriceCharting request failed: ${lastError?.message ?? 'unknown error'}` };
      }
    }
    return { error: lastError?.message ?? 'PriceCharting request failed' };
  };

  const directUrl = `${PC_BASE}/game/${slug}/${slugifyTitle(queryTitle)}`;
  const direct = await get(directUrl);
  if (stopReason) return { status: 'blocked', result: null, httpAttempts, stopReason };
  if (direct?.error) return { status: 'error', result: null, httpAttempts, stopReason: direct.error };
  if (direct?.text && allowedPalUrl(direct.url, platform)) {
    const parsed = parseProductPage(direct.text, direct.url, platform, queryTitle);
    if (parsed) return { status: 'found', result: parsed, httpAttempts, stopReason: null, source: 'direct-pal-page' };
  }

  if (httpAttempts >= budget) return { status: 'budget-exhausted', result: null, httpAttempts, stopReason: 'request-budget-exhausted' };
  const search = await get(`${PC_BASE}/search-products?q=${encodeURIComponent(queryTitle)}&type=prices`);
  if (stopReason) return { status: 'blocked', result: null, httpAttempts, stopReason };
  if (search?.error) return { status: 'error', result: null, httpAttempts, stopReason: search.error };
  if (search?.budgetExhausted) return { status: 'budget-exhausted', result: null, httpAttempts, stopReason: 'request-budget-exhausted' };

  const links = search?.text
    ? parseSearchLinks(search.text, platform, queryTitle)
      .filter((link) => allowedPalUrl(link.url, platform)).slice(0, 2)
    : [];
  for (const link of links) {
    if (httpAttempts >= budget) break;
    const page = await get(link.url);
    if (stopReason) return { status: 'blocked', result: null, httpAttempts, stopReason };
    if (page?.error) return { status: 'error', result: null, httpAttempts, stopReason: page.error };
    if (page?.text && allowedPalUrl(page.url, platform)) {
      const parsed = parseProductPage(page.text, page.url, platform, queryTitle);
      if (parsed) return { status: 'found', result: parsed, httpAttempts, stopReason: null, source: 'public-search' };
    }
  }

  if (httpAttempts >= budget && links.length) {
    return { status: 'budget-exhausted', result: null, httpAttempts, stopReason: 'request-budget-exhausted' };
  }
  return { status: 'not-found', result: null, httpAttempts, stopReason: null };
}

function supplementEntryFromLiveResult({ platform, queryTitle, result, fetchedAt }) {
  const canonicalTitle = String(result?.title ?? '').trim();
  const url = new URL(result.url);
  const slug = url.pathname.split('/').filter(Boolean)[2] ?? null;
  const aliases = normalizeTitle(queryTitle) !== normalizeTitle(canonicalTitle) ? [queryTitle] : [];
  return {
    platform,
    region: 'PAL',
    title: canonicalTitle,
    normalizedTitle: normalizeTitle(canonicalTitle),
    aliases,
    pricechartingUrl: url.href,
    pricechartingId: null,
    pricechartingSlug: slug,
    loose: optionalNumber(result.looseUsd),
    cib: optionalNumber(result.cibUsd),
    new: optionalNumber(result.newUsd),
    scrapedAt: fetchedAt,
    fetchedAt,
    provenance: 'targeted-live-refresh'
  };
}

function emptySupplement(generatedAt) {
  return {
    version: PRICECHARTING_PAL_SUPPLEMENT_VERSION,
    generatedAt,
    source: PRICECHARTING_PAL_SUPPLEMENT_SOURCE,
    region: 'PAL',
    currency: 'USD',
    games: []
  };
}

function upsertSupplementEntry(supplement, entry, generatedAt) {
  const current = supplement ? validatePricechartingPalSupplement(supplement) : emptySupplement(generatedAt);
  const games = current.games.map((game) => ({ ...game, aliases: [...game.aliases] }));
  const index = games.findIndex((game) => game.pricechartingUrl === entry.pricechartingUrl);
  if (index >= 0) {
    const before = games[index];
    games[index] = {
      ...before,
      title: entry.title,
      normalizedTitle: entry.normalizedTitle,
      aliases: [...new Set([...(before.aliases ?? []), ...(entry.aliases ?? [])])],
      pricechartingId: entry.pricechartingId ?? before.pricechartingId ?? null,
      pricechartingSlug: entry.pricechartingSlug ?? before.pricechartingSlug ?? null,
      loose: entry.loose ?? before.loose ?? null,
      cib: entry.cib ?? before.cib ?? null,
      new: entry.new ?? before.new ?? null,
      scrapedAt: entry.scrapedAt,
      fetchedAt: entry.fetchedAt,
      provenance: entry.provenance
    };
  } else {
    games.push(entry);
  }
  return validatePricechartingPalSupplement({
    ...current,
    generatedAt,
    games
  });
}

export async function refreshPricechartingPalSupplementProduct({
  platform,
  title,
  mainCatalog,
  supplement = null,
  fetchImpl = globalThis.fetch,
  maxRequests = 4,
  requestDelayMs = 0,
  timeoutMs = 25_000,
  now = new Date().toISOString(),
  force = false
} = {}) {
  const mergedBefore = mergePricechartingPalSupplement(mainCatalog, supplement);
  const indexBefore = buildPricechartingLocalCatalogIndex(mergedBefore);
  const diagnosisBefore = classifyPricechartingLocalLookup({ platform, title, region: 'PAL' }, indexBefore);

  if (diagnosisBefore.status === 'matched' && !force) {
    return {
      status: 'already-local',
      changed: false,
      diagnosisBefore,
      diagnosisAfter: diagnosisBefore,
      supplement: supplement ?? emptySupplement(now),
      httpAttempts: 0,
      live: null
    };
  }
  if (diagnosisBefore.status === 'miss' && !REPAIRABLE_REASONS.has(diagnosisBefore.reason)) {
    return {
      status: 'not-repairable',
      changed: false,
      diagnosisBefore,
      diagnosisAfter: diagnosisBefore,
      supplement: supplement ?? emptySupplement(now),
      httpAttempts: 0,
      live: null
    };
  }

  const live = await fetchTargetedPricechartingPalProduct({
    platform, title, fetchImpl, maxRequests, requestDelayMs, timeoutMs
  });
  if (live.status !== 'found') {
    return {
      status: live.status,
      changed: false,
      diagnosisBefore,
      diagnosisAfter: diagnosisBefore,
      supplement: supplement ?? emptySupplement(now),
      httpAttempts: live.httpAttempts,
      live
    };
  }

  const entry = supplementEntryFromLiveResult({ platform, queryTitle: String(title).trim(), result: live.result, fetchedAt: now });
  const updatedSupplement = upsertSupplementEntry(supplement, entry, now);
  const mergedAfter = mergePricechartingPalSupplement(mainCatalog, updatedSupplement);
  const indexAfter = buildPricechartingLocalCatalogIndex(mergedAfter);
  const diagnosisAfter = classifyPricechartingLocalLookup({ platform, title, region: 'PAL' }, indexAfter);
  if (diagnosisAfter.status !== 'matched') {
    throw new Error(`Targeted PriceCharting refresh did not repair local lookup: ${diagnosisAfter.reason}`);
  }

  return {
    status: 'repaired',
    changed: true,
    diagnosisBefore,
    diagnosisAfter,
    supplement: updatedSupplement,
    httpAttempts: live.httpAttempts,
    live
  };
}
