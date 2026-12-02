import { normalizeTitle, platformConfig } from './pricecharting.mjs';

export const PRICECHARTING_PAL_SUPPLEMENT_VERSION = 1;
export const PRICECHARTING_PAL_SUPPLEMENT_SOURCE = 'pricecharting-pal-supplement';

const PRICE_FIELDS = ['loose', 'cib', 'new'];

function validIsoDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function normalizeAliases(values = []) {
  return [...new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value ?? '').trim())
    .filter(Boolean))];
}

function expectedPalSlug(platform) {
  return platformConfig(platform)?.slugs?.find((slug) => slug.startsWith('pal-')) ?? null;
}

function validatePrice(value, field, label) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 1_000_000) {
    throw new Error(`Invalid supplement ${field} for ${label}: ${value}`);
  }
  return number;
}

function validateUrl(urlValue, platform, label) {
  let url;
  try { url = new URL(urlValue); }
  catch { throw new Error(`Invalid supplement PriceCharting URL for ${label}`); }
  const parts = url.pathname.split('/').filter(Boolean);
  const expected = expectedPalSlug(platform);
  if (!expected || url.protocol !== 'https:' || url.hostname !== 'www.pricecharting.com'
      || parts[0] !== 'game' || parts[1] !== expected || !parts[2]) {
    throw new Error(`Wrong PAL supplement URL for ${label}`);
  }
  return url.href;
}

export function normalizePricechartingPalSupplementEntry(raw, index = 0) {
  const platform = String(raw?.platform ?? '').trim();
  const title = String(raw?.title ?? '').trim();
  const label = `${platform || '(missing platform)'} / ${title || '(missing title)'}`;
  if (!platformConfig(platform)) throw new Error(`Invalid supplement platform at games[${index}]: ${platform || '(missing)'}`);
  if (String(raw?.region ?? 'PAL').trim().toUpperCase() !== 'PAL') throw new Error(`Non-PAL supplement entry: ${label}`);
  if (!title) throw new Error(`Missing supplement title at games[${index}]`);
  const normalizedTitle = normalizeTitle(title);
  if (!normalizedTitle) throw new Error(`Empty normalized supplement title: ${label}`);
  if (raw?.normalizedTitle && normalizeTitle(raw.normalizedTitle) !== normalizedTitle) {
    throw new Error(`Supplement normalizedTitle mismatch: ${label}`);
  }
  const pricechartingUrl = validateUrl(raw?.pricechartingUrl, platform, label);
  const fetchedAt = raw?.fetchedAt ?? raw?.scrapedAt;
  if (!validIsoDate(fetchedAt)) throw new Error(`Invalid supplement fetchedAt: ${label}`);

  const entry = {
    platform,
    region: 'PAL',
    title,
    normalizedTitle,
    aliases: normalizeAliases(raw?.aliases),
    pricechartingUrl,
    pricechartingId: raw?.pricechartingId ?? null,
    pricechartingSlug: raw?.pricechartingSlug ?? null,
    loose: validatePrice(raw?.loose, 'loose', label),
    cib: validatePrice(raw?.cib, 'cib', label),
    new: validatePrice(raw?.new, 'new', label),
    scrapedAt: raw?.scrapedAt ?? fetchedAt,
    fetchedAt,
    provenance: String(raw?.provenance ?? 'targeted-live-refresh')
  };
  if (!validIsoDate(entry.scrapedAt)) throw new Error(`Invalid supplement scrapedAt: ${label}`);
  return entry;
}

export function validatePricechartingPalSupplement(supplement = {}) {
  if (!supplement || typeof supplement !== 'object' || Array.isArray(supplement)) {
    throw new Error('PriceCharting PAL supplement must be an object');
  }
  if (supplement.version !== PRICECHARTING_PAL_SUPPLEMENT_VERSION) {
    throw new Error(`Unsupported PriceCharting PAL supplement version: ${supplement.version ?? '(missing)'}`);
  }
  if (supplement.source !== PRICECHARTING_PAL_SUPPLEMENT_SOURCE) {
    throw new Error(`Unexpected PriceCharting PAL supplement source: ${supplement.source ?? '(missing)'}`);
  }
  if (String(supplement.region ?? '').toUpperCase() !== 'PAL') throw new Error('PriceCharting PAL supplement region must be PAL');
  if (!validIsoDate(supplement.generatedAt)) throw new Error('PriceCharting PAL supplement generatedAt must be valid ISO');
  if (!Array.isArray(supplement.games)) throw new Error('PriceCharting PAL supplement games must be an array');

  const seenUrls = new Set();
  const games = supplement.games.map((raw, index) => {
    const entry = normalizePricechartingPalSupplementEntry(raw, index);
    if (seenUrls.has(entry.pricechartingUrl)) throw new Error(`Duplicate supplement URL: ${entry.pricechartingUrl}`);
    seenUrls.add(entry.pricechartingUrl);
    return entry;
  });
  return { ...supplement, games };
}

function entryKeys(entry) {
  return [...new Set([entry.normalizedTitle ?? normalizeTitle(entry.title), ...(entry.aliases ?? []).map(normalizeTitle)].filter(Boolean))];
}

function cloneMainEntry(entry) {
  return {
    ...entry,
    aliases: normalizeAliases(entry?.aliases),
    normalizedTitle: entry?.normalizedTitle || normalizeTitle(entry?.title)
  };
}

export function mergePricechartingPalSupplement(mainCatalog = {}, supplement = null) {
  if (!Array.isArray(mainCatalog?.games)) throw new Error('Main PriceCharting PAL catalog must contain games');
  if (!supplement) return { ...mainCatalog, games: mainCatalog.games.map(cloneMainEntry), supplement: null };
  const validSupplement = validatePricechartingPalSupplement(supplement);
  const games = mainCatalog.games.map(cloneMainEntry);
  const byUrl = new Map();
  const byTitle = new Map();
  const occupied = new Map();

  const occupy = (entry, ownerUrl) => {
    if (!occupied.has(entry.platform)) occupied.set(entry.platform, new Map());
    const map = occupied.get(entry.platform);
    for (const key of entryKeys(entry)) {
      if (!map.has(key)) map.set(key, ownerUrl);
      else if (map.get(key) !== ownerUrl) map.set(key, null);
    }
  };

  for (const entry of games) {
    const url = String(entry.pricechartingUrl ?? '');
    if (url) byUrl.set(url, entry);
    const titleKey = `${entry.platform}|${entry.normalizedTitle}`;
    if (!byTitle.has(titleKey)) byTitle.set(titleKey, entry);
    else byTitle.set(titleKey, null);
    occupy(entry, url);
  }

  let addedGameCount = 0;
  let mergedMainGameCount = 0;
  let addedAliasCount = 0;
  let filledPriceCount = 0;

  for (const supplementEntry of validSupplement.games) {
    const mainByUrl = byUrl.get(supplementEntry.pricechartingUrl) ?? null;
    const titleKey = `${supplementEntry.platform}|${supplementEntry.normalizedTitle}`;
    const mainByTitle = byTitle.get(titleKey);

    if (!mainByUrl && mainByTitle) {
      throw new Error(`Supplement title collision with different URL: ${supplementEntry.platform} / ${supplementEntry.title}`);
    }

    if (mainByUrl) {
      if (mainByUrl.platform !== supplementEntry.platform) {
        throw new Error(`Supplement URL platform collision: ${supplementEntry.pricechartingUrl}`);
      }
      const aliasesToAdd = normalizeAliases([
        ...supplementEntry.aliases,
        ...(supplementEntry.normalizedTitle !== mainByUrl.normalizedTitle ? [supplementEntry.title] : [])
      ]).filter((alias) => normalizeTitle(alias) !== mainByUrl.normalizedTitle);
      const platformOccupied = occupied.get(mainByUrl.platform) ?? new Map();
      for (const alias of aliasesToAdd) {
        const key = normalizeTitle(alias);
        const owner = platformOccupied.get(key);
        if (owner === null || (owner && owner !== mainByUrl.pricechartingUrl)) {
          throw new Error(`Supplement alias collision: ${mainByUrl.platform} / ${alias}`);
        }
      }
      const beforeAliases = new Set(mainByUrl.aliases);
      mainByUrl.aliases = normalizeAliases([...mainByUrl.aliases, ...aliasesToAdd]);
      addedAliasCount += mainByUrl.aliases.filter((alias) => !beforeAliases.has(alias)).length;
      for (const field of PRICE_FIELDS) {
        if ((mainByUrl[field] === null || mainByUrl[field] === undefined) && supplementEntry[field] != null) {
          mainByUrl[field] = supplementEntry[field];
          filledPriceCount += 1;
        }
      }
      mainByUrl.supplementFetchedAt = supplementEntry.fetchedAt;
      mainByUrl.supplementProvenance = supplementEntry.provenance;
      mergedMainGameCount += 1;
      occupy(mainByUrl, mainByUrl.pricechartingUrl);
      continue;
    }

    const platformOccupied = occupied.get(supplementEntry.platform) ?? new Map();
    for (const key of entryKeys(supplementEntry)) {
      if (platformOccupied.has(key)) {
        throw new Error(`Supplement lookup collision: ${supplementEntry.platform} / ${key}`);
      }
    }
    const added = { ...supplementEntry, supplementOnly: true };
    games.push(added);
    byUrl.set(added.pricechartingUrl, added);
    byTitle.set(titleKey, added);
    occupy(added, added.pricechartingUrl);
    addedGameCount += 1;
  }

  return {
    ...mainCatalog,
    source: validSupplement.games.length ? `${mainCatalog.source ?? 'pricecharting-pal-local-snapshot'}+supplement` : mainCatalog.source,
    games,
    supplement: {
      version: validSupplement.version,
      source: validSupplement.source,
      generatedAt: validSupplement.generatedAt,
      inputGameCount: validSupplement.games.length,
      addedGameCount,
      mergedMainGameCount,
      addedAliasCount,
      filledPriceCount
    }
  };
}
