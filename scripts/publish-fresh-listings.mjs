import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { acceptOlxResult, filterSearchesByFeedback } from './feedback-integration.mjs';
import { terminalOlxCardReason } from './olx-review-queue.mjs';
import { normalizeOlxText, qualityRejectReason } from './olx-quality-filter.mjs';
import { fetchOlxSearchPages, inferPlatform } from './search-olx.mjs';
import { assertOlxSearchHealthy } from './olx-source-health.mjs';
import { publishFreshListings, readFreshListings } from './fresh-listings.mjs';
import { observeNotification, readNotificationState, writeNotificationState } from './notification-state.mjs';
import { OLX_FRESH_SEARCH_IDENTITIES } from './targets/index.mjs';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');
const DEFAULT_FX_CACHE_PATH = path.join(DATA_DIR, 'cex-value-cache.json');
const DEFAULT_NOTIFICATION_STATE_PATH = path.join(DATA_DIR, 'notification-state.json');
export const OLX_FRESH_EVIDENCE_VERSION = 2;

const FRESH_QUERY_STOP_WORDS = new Set([
  'a', 'as', 'de', 'do', 'da', 'dos', 'das', 'e', 'and', 'the', 'for', 'para', 'com', 'with',
  'jogo', 'jogos', 'game', 'games', 'jeu', 'jeux', 'console', 'consola', 'consolas', 'retro',
  'lote', 'lot', 'bundle', 'pack', 'conjunto', 'colecao', 'collection', 'cartas', 'cards', 'caixa', 'box',
  'nintendo', 'sony', 'sega', 'playstation', 'original', 'originais'
]);

// The shared quality filter already rejects common accessories (cables, controllers,
// adapters, stands, etc.). These are strong accessory-only forms that were still
// leaking into the fresh feed merely because a supported platform appeared in the title.
const FRESH_OBVIOUS_ACCESSORY_SIGNAL = /^(?:(?:retro|wireless|sem fios)\s+)?(?:receiver|receptor)\b|^(?:hdmi\s+)?(?:conversor|converter)\b|^(?:chave\s+)?(?:tri[\s-]?wing|tres[\s-]?fendas)\b|\b(?:chave\s+(?:tri[\s-]?wing|tres[\s-]?fendas)|tri[\s-]?wing\s+(?:screwdriver|tool)|screwdriver\s+(?:para|for)|kit\s+(?:de\s+)?ferramentas\s+(?:para|for)|tool\s+kit\s+(?:para|for))\b|\b(?:adaptadores?\b.{0,24}\bscart\b|scart\b.{0,24}\badaptadores?\b)|\b(?:sensor(?:\s+de)?\s+movimento|motion\s+sensor|sensor\s+bar|barra\s+sensor)\b|\bmanual\s+(?:da|do|de)\s+(?:consola|console)\b|\b(?:teclado|keyboard)\b/;
const FRESH_GAME_MEDIA_SIGNAL = /\b(?:jogo|jogos|jeu|jeux|cartucho|cartuchos|cartridge|cartridges|disco|discos|disc|discs)\b|\bgames?\b(?!\s+(?:boy|cube)\b)/;
const FRESH_CONSOLE_OFFER_SIGNAL = /^(?:consola|console)\b|^(?:(?:nintendo|sony|sega)\s+)?(?:game\s*cube|gamecube|playstation\s*(?:1|2|one)|ps[12]|psx|nes|snes|super\s+nintendo|nintendo\s*64|n64|game\s*boy(?:\s*(?:color|colour|advance(?:\s*sp)?))?|gameboy(?:\s*(?:color|colour|advance(?:\s*sp)?))?|gba(?:\s*sp)?|gbc|nintendo\s*ds|nds|3ds|wii(?:\s*u)?|nintendo\s*switch|switch|mega\s*drive|master\s*system|mega[\s-]*cd|sega\s*saturn|dreamcast)\b.*(?:\+|\b(?:com|with|inclui|includes?|contem)\b)/;
const FRESH_MULTICART_MEDIA_SIGNAL = /\b(?:cartuchos?|cartridges?)\b/;
const FRESH_EXPLICIT_FLASHCART_SIGNAL = /\b(?:multicart|flashcart)\b/;
const FRESH_MASS_MULTICART_COUNT_SIGNAL = /\b(\d{2,5})\s*(?:[- ]?(?:em|in)[- ]?)\s*1\b/g;

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

export function cachedFreshFx(payload) {
  const rate = Number(payload?.fx?.rate);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return {
    rate,
    source: String(payload?.fx?.source ?? '').trim() || null,
    fetchedAt: String(payload?.fx?.fetchedAt ?? '').trim() || null
  };
}

async function readFreshFx(fxCachePath) {
  return cachedFreshFx(await readJson(fxCachePath, { version: 3, fx: null, items: {} }));
}

async function recordFreshNotifications(additions, {
  notificationStatePath = DEFAULT_NOTIFICATION_STATE_PATH,
  now = new Date().toISOString(),
  surface
} = {}) {
  let state = await readNotificationState(notificationStatePath);
  const decisions = [];
  for (const item of additions) {
    const observed = observeNotification(state, item, {
      surface,
      reason: 'new-listing',
      now
    });
    state = observed.state;
    decisions.push({ ...observed.decision, source: item.source, listingId: String(item.listingId ?? item.id ?? '') });
  }
  await writeNotificationState(state, notificationStatePath);
  return { state, decisions, notificationCount: decisions.filter((decision) => decision.shouldNotify).length };
}

function vintedAdditions(payload) {
  const firstSeenAt = payload?.meta?.generatedAt ?? payload?.meta?.triagedAt ?? new Date().toISOString();
  return (Array.isArray(payload?.items) ? payload.items : []).map((item) => ({
    source: 'vinted',
    listingId: item.id,
    title: item.title,
    price: item.price,
    currency: item.currency,
    platform: item.triage?.platform ?? null,
    url: item.url,
    photoUrl: item.photoUrl ?? null,
    firstSeenAt,
    category: item.triage?.label ?? item.triage?.category ?? null,
    priority: item.triage?.score ?? null,
    confidence: item.triage?.confidence ?? null,
    isBundle: item.triage?.isBundle ?? null
  }));
}

export async function publishVintedFreshListings({
  candidatesPath = path.join(DATA_DIR, 'new-candidates.json'),
  feedPath = path.join(DATA_DIR, 'fresh-listings.json'),
  fxCachePath = DEFAULT_FX_CACHE_PATH,
  notificationStatePath = DEFAULT_NOTIFICATION_STATE_PATH,
  localCatalog,
  now
} = {}) {
  const payload = await readJson(candidatesPath, { meta: {}, items: [] });
  const additions = vintedAdditions(payload);
  const localFx = await readFreshFx(fxCachePath);
  const observedAt = now ?? new Date().toISOString();
  const feed = await publishFreshListings(additions, {
    file: feedPath,
    now: observedAt,
    localCatalog,
    localFx
  });
  const notifications = await recordFreshNotifications(additions, {
    notificationStatePath,
    now: observedAt,
    surface: 'vinted-fresh'
  });
  console.log(`Fresh Vinted feed: ${additions.length} observed, ${feed.meta.addedThisRun} feed-new, ${notifications.notificationCount} globally-notifiable, ${feed.items.length} retained.`);
  return { additions, feed, notifications };
}

function primaryMatch(item) {
  return [...(item?.matches ?? [])].sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0))[0] ?? null;
}

function titleWords(value) {
  return new Set((normalizeOlxText(value).match(/[a-z0-9]+/g) ?? []).filter(Boolean));
}

function distinctiveQueryTitleEvidence(item) {
  const words = titleWords(item?.title);
  for (const match of item?.matches ?? []) {
    const tokens = (normalizeOlxText(match?.query).match(/[a-z0-9]+/g) ?? [])
      .filter((token) => token.length >= 3 && !FRESH_QUERY_STOP_WORDS.has(token));
    const overlap = [...new Set(tokens.filter((token) => words.has(token)))];
    if (overlap.length >= 2 || overlap.some((token) => token.length >= 5)) {
      return { type: 'query-title', match, overlap };
    }
  }
  return null;
}

function strongBundleTitle(value) {
  const title = normalizeOlxText(value);
  const bundle = '(?:lote|lot|bundle|pack|conjunto|colecao|collection)';
  const games = '(?:jogos?|games?|jeux?|cartuchos?|cartridges?)';
  return new RegExp(`\\b${bundle}\\b.{0,48}\\b${games}\\b|\\b${games}\\b.{0,48}\\b${bundle}\\b`).test(title)
    || /\b(?:consola|console)\b.{0,48}\b(?:com|with|inclui|includes?|contem)?\s*\d*\s*(?:jogos?|games?|jeux?)\b/.test(title);
}

export function obviousOlxFreshAccessoryOnly(itemOrTitle) {
  const title = normalizeOlxText(typeof itemOrTitle === 'string' ? itemOrTitle : itemOrTitle?.title);
  if (!title || !FRESH_OBVIOUS_ACCESSORY_SIGNAL.test(title)) return false;

  // Never let an accessory keyword hide an actual game, console offer or mixed bundle.
  if (FRESH_GAME_MEDIA_SIGNAL.test(title) || FRESH_CONSOLE_OFFER_SIGNAL.test(title) || strongBundleTitle(title)) return false;
  return true;
}

export function obviousOlxFreshMassMulticart(itemOrTitle) {
  const title = normalizeOlxText(typeof itemOrTitle === 'string' ? itemOrTitle : itemOrTitle?.title);
  if (!title) return false;

  // Preserve a real console/game bundle even when a multicart is one of the extras.
  if (FRESH_CONSOLE_OFFER_SIGNAL.test(title) || strongBundleTitle(title)) return false;
  if (FRESH_EXPLICIT_FLASHCART_SIGNAL.test(title)) return true;
  if (!FRESH_MULTICART_MEDIA_SIGNAL.test(title)) return false;

  for (const match of title.matchAll(FRESH_MASS_MULTICART_COUNT_SIGNAL)) {
    if ((Number(match[1]) || 0) >= 50) return true;
  }
  return false;
}

function structuredCardPlatform(item) {
  const category = String(item?.category ?? item?.structuredCard?.category ?? '').trim();
  if (!category) return null;
  return inferPlatform({ title: `jogos ${category}`, category });
}

export function olxFreshCardEvidence(item) {
  if (obviousOlxFreshAccessoryOnly(item)) {
    return { accepted: false, reason: 'accessory-only-title' };
  }
  if (obviousOlxFreshMassMulticart(item)) {
    return { accepted: false, reason: 'mass-multicart-title' };
  }

  const match = primaryMatch(item);
  const inferredPlatform = inferPlatform(item);
  const searchIdentity = OLX_FRESH_SEARCH_IDENTITIES.get(match?.label) ?? null;
  const qualityPlatform = inferredPlatform ?? searchIdentity?.platform ?? null;
  const rejectReason = qualityRejectReason({
    ...item,
    platform: qualityPlatform,
    dealType: match?.label ?? null,
    searchMatches: item?.matches ?? []
  });
  if (rejectReason) return { accepted: false, reason: `quality:${rejectReason}` };

  if (inferredPlatform) {
    return { accepted: true, type: 'title-platform', platform: inferredPlatform, confidence: 'title' };
  }

  const categoryPlatform = structuredCardPlatform(item);
  if (categoryPlatform) {
    return { accepted: true, type: 'structured-card-platform', platform: categoryPlatform, confidence: 'structured-card' };
  }

  if (strongBundleTitle(item?.title)) {
    return { accepted: true, type: 'bundle-title', platform: null, confidence: 'title' };
  }

  if (searchIdentity) {
    return { accepted: true, type: searchIdentity.acceptType, platform: null, confidence: 'title' };
  }

  const queryEvidence = distinctiveQueryTitleEvidence(item);
  if (queryEvidence) {
    return { accepted: true, type: 'query-title', platform: null, confidence: 'query-title', overlap: queryEvidence.overlap };
  }

  return { accepted: false, reason: 'no-positive-card-evidence' };
}

export async function publishOlxFreshListings({
  configPath = path.join(ROOT, 'config', 'olx-searches.json'),
  feedbackPath = path.join(ROOT, 'config', 'feedback.json'),
  seenPath = path.join(DATA_DIR, 'olx-seen.json'),
  feedPath = path.join(DATA_DIR, 'fresh-listings.json'),
  fxCachePath = DEFAULT_FX_CACHE_PATH,
  notificationStatePath = DEFAULT_NOTIFICATION_STATE_PATH,
  localCatalog,
  now = new Date().toISOString(),
  requestBudget = Number(process.env.OLX_FRESH_REQUEST_BUDGET || 40),
  delayMs = Number(process.env.OLX_FRESH_SEARCH_DELAY_MS || 700),
  fetchClient,
  sleepClient
} = {}) {
  const config = await readJson(configPath, null);
  if (!config?.searches?.length) throw new Error('Missing OLX search configuration');
  const feedback = normalizeFeedbackState(await readJson(feedbackPath, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  const seen = await readJson(seenPath, { ids: {} });
  const searches = filterSearchesByFeedback(config.searches, feedback, 'olx')
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
  const budget = Math.max(1, Math.min(Math.trunc(Number(requestBudget) || 40), searches.length));
  const run = await fetchOlxSearchPages(searches, {
    baseUrl: config.baseUrl,
    seenIds: seen.ids,
    requestBudget: budget,
    pageCap: 1,
    highValuePageCap: 1,
    highChurnPageCap: 1,
    delayMs,
    ...(fetchClient && { fetchClient }),
    ...(sleepClient && { sleepClient })
  });
  const searchHealth = assertOlxSearchHealthy(run, { context: 'OLX Fresh search' });

  const additions = [];
  let evidenceRejected = 0;
  for (const item of run.found.values()) {
    if (seen.ids?.[String(item.id)]) continue;
    if (terminalOlxCardReason(item)) continue;
    if (!acceptOlxResult(item, feedback, seen).accepted) continue;
    const evidence = olxFreshCardEvidence(item);
    if (!evidence.accepted) {
      evidenceRejected += 1;
      continue;
    }
    const match = primaryMatch(item);
    additions.push({
      source: 'olx',
      listingId: item.id,
      title: item.title,
      price: item.price,
      currency: item.currency,
      platform: evidence.platform,
      url: item.url,
      photoUrl: item.image ?? (Array.isArray(item.images) ? item.images[0] : null),
      firstSeenAt: now,
      category: match?.label ?? null,
      priority: Math.max(0, ...(item.matches ?? []).map((entry) => Number(entry.priority) || 0)),
      confidence: evidence.confidence,
      evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
      evidence: evidence.type,
      isBundle: strongBundleTitle(item.title)
    });
  }

  const previous = await readFreshListings(feedPath);
  const previousItems = Array.isArray(previous?.items) ? previous.items : [];
  const legacyOlx = previousItems
    .filter((item) => item?.source === 'olx' && Number(item?.evidenceVersion) !== OLX_FRESH_EVIDENCE_VERSION).length;
  const accessoryOlx = previousItems
    .filter((item) => item?.source === 'olx'
      && Number(item?.evidenceVersion) === OLX_FRESH_EVIDENCE_VERSION
      && obviousOlxFreshAccessoryOnly(item)).length;
  const multicartOlx = previousItems
    .filter((item) => item?.source === 'olx'
      && Number(item?.evidenceVersion) === OLX_FRESH_EVIDENCE_VERSION
      && obviousOlxFreshMassMulticart(item)).length;
  const previousPayload = legacyOlx > 0 || accessoryOlx > 0 || multicartOlx > 0
    ? {
        ...previous,
        items: previousItems.filter((item) => item?.source !== 'olx'
          || (Number(item?.evidenceVersion) === OLX_FRESH_EVIDENCE_VERSION
            && !obviousOlxFreshAccessoryOnly(item)
            && !obviousOlxFreshMassMulticart(item)))
      }
    : previous;
  const localFx = await readFreshFx(fxCachePath);

  const feed = await publishFreshListings(additions, { file: feedPath, now, previousPayload, localCatalog, localFx });
  const notifications = await recordFreshNotifications(additions, {
    notificationStatePath,
    now,
    surface: 'olx-fresh'
  });
  console.log(`Fresh OLX feed: ${run.requests} search requests, ${searchHealth.errorCount} search errors, ${run.found.size} cards, ${additions.length} evidence-backed candidates, ${evidenceRejected} rejected without sufficient card evidence, ${legacyOlx} legacy OLX entries pruned, ${accessoryOlx} accessory-only OLX entries pruned, ${multicartOlx} mass-multicart OLX entries pruned, ${feed.meta.addedThisRun} feed-new, ${notifications.notificationCount} globally-notifiable.`);
  return {
    additions,
    feed,
    notifications,
    evidenceRejected,
    legacyOlxPruned: legacyOlx,
    accessoryOlxPruned: accessoryOlx,
    multicartOlxPruned: multicartOlx,
    search: {
      requests: run.requests,
      queries: run.queries,
      budgetExhausted: run.budgetExhausted,
      errorCount: searchHealth.errorCount,
      successfulRequests: searchHealth.successfulRequests,
      statusCounts: searchHealth.statusCounts
    }
  };
}

async function main() {
  const mode = String(process.argv[2] ?? '').toLowerCase();
  if (mode === 'vinted') return publishVintedFreshListings();
  if (mode === 'olx') return publishOlxFreshListings();
  throw new Error('Usage: node scripts/publish-fresh-listings.mjs <olx|vinted>');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
