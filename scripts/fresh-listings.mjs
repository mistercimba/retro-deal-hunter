import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson } from './atomic-write.mjs';
import { FRESH_PLATFORM_ALIASES, OLX_NON_HARDWARE_IDENTITIES } from './targets/index.mjs';
import {
  getDefaultPricechartingLocalCatalogIndex,
  lookupPricechartingLocal
} from './pricecharting-local-catalog.mjs';

export const FRESH_LISTINGS_VERSION = 2;
export const DEFAULT_FRESH_LISTINGS_PATH = path.resolve('data/fresh-listings.json');
export const DEFAULT_FRESH_RETENTION_DAYS = 14;
export const DEFAULT_FRESH_MAX_ITEMS = 1500;

const DAY_MS = 24 * 60 * 60 * 1000;

const finitePrice = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};

const finiteNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const validIso = (value) => {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};

const text = (value) => String(value ?? '').trim();

function normalizeFreshFx(value) {
  const rate = finiteNumber(value?.rate);
  if (!Number.isFinite(rate) || rate <= 0) return null;
  return {
    rate,
    source: text(value?.source) || null,
    fetchedAt: validIso(value?.fetchedAt)
  };
}

function localPriceEur(value, currency, fx) {
  const price = finitePrice(value);
  if (price === null) return null;
  if (currency === 'EUR') return Number(price.toFixed(2));
  if (currency === 'USD' && Number.isFinite(fx?.rate) && fx.rate > 0) {
    return Number((price * fx.rate).toFixed(2));
  }
  return null;
}

export function freshListingKey(source, listingId) {
  const normalizedSource = text(source).toLowerCase();
  const id = text(listingId);
  return normalizedSource && id ? `${normalizedSource}:${id}` : null;
}

export function normalizeFreshPlatform(value) {
  const input = text(value);
  if (!input) return null;
  const normalized = input.toLowerCase().replace(/[ _-]+/g, ' ').trim();
  const aliases = new Map([
    ['playstation 1', 'PS1'], ['ps1', 'PS1'], ['psx', 'PS1'],
    ['playstation 2', 'PS2'], ['ps2', 'PS2'],
    ['gamecube', 'GameCube'], ['game cube', 'GameCube'], ['ngc', 'GameCube'],
    ['nes', 'NES'], ['nintendo entertainment system', 'NES'],
    ['snes', 'SNES'], ['super nintendo', 'SNES'],
    ['n64', 'N64'], ['nintendo 64', 'N64'],
    ['game boy', 'Game Boy'], ['gameboy', 'Game Boy'],
    ['gbc', 'GBC'], ['game boy color', 'GBC'], ['game boy colour', 'GBC'],
    ['gba', 'GBA'], ['game boy advance', 'GBA'], ['gba sp', 'GBA'], ['game boy advance sp', 'GBA'],
    ['ds', 'DS'], ['nintendo ds', 'DS'], ['3ds', '3DS'], ['nintendo 3ds', '3DS'],
    ['wii', 'Wii'], ['wii u', 'Wii U'],
    ['switch', 'Switch'], ['nintendo switch', 'Switch'],
    ...FRESH_PLATFORM_ALIASES
  ]);
  return aliases.get(normalized) ?? input;
}

export function inferFreshPlatform(title, suppliedPlatform = null) {
  const supplied = normalizeFreshPlatform(suppliedPlatform);
  // Target identities that are not a console (Zelda, Magic Bulk) never count as a supplied platform.
  if (supplied && supplied !== 'Unconfirmed' && !OLX_NON_HARDWARE_IDENTITIES.has(supplied)) return supplied;
  const value = text(title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/\bpsp\b|playstation\s+portable/.test(value)) return null;
  if (/game\s*boy\s*advance\s*sp|gameboy\s*advance\s*sp|\bgba\s*sp\b/.test(value)) return 'GBA';
  if (/game\s*cube|gamecube|\bngc\b/.test(value)) return 'GameCube';
  if (/playstation\s*(?:1|one)|\bps1\b|\bpsx\b/.test(value)) return 'PS1';
  if (/playstation\s*2|\bps2\b/.test(value)) return 'PS2';
  if (/\bsnes\b|super nintendo/.test(value)) return 'SNES';
  if (/nintendo\s*64|\bn64\b/.test(value)) return 'N64';
  if (/game\s*boy\s*advance|gameboy\s*advance|\bgba\b/.test(value)) return 'GBA';
  if (/game\s*boy\s*colou?r|gameboy\s*colou?r|\bgbc\b/.test(value)) return 'GBC';
  if (/game\s*boy|gameboy/.test(value)) return 'Game Boy';
  if (/wii\s*u/.test(value)) return 'Wii U';
  if (/\b3ds\b/.test(value)) return '3DS';
  if (/\b(?:nintendo\s*)?ds\b/.test(value)) return 'DS';
  if (/\bwii\b/.test(value)) return 'Wii';
  if (/nintendo\s*switch|\bswitch\b/.test(value)) return 'Switch';
  if (/\bnes\b|nintendo entertainment system/.test(value)) return 'NES';
  return supplied && supplied !== 'Unconfirmed' ? supplied : null;
}

const PLATFORM_TITLE_PATTERNS = new Map([
  ['PS1', /\b(?:playstation\s*(?:1|one)|ps1|psx)\b/gi],
  ['PS2', /\b(?:playstation\s*2|ps2)\b/gi],
  ['GameCube', /\b(?:game\s*cube|gamecube|ngc)\b/gi],
  ['NES', /\b(?:nintendo\s+entertainment\s+system|nes)\b/gi],
  ['SNES', /\b(?:super\s+nintendo|snes)\b/gi],
  ['N64', /\b(?:nintendo\s*64|n64)\b/gi],
  ['Game Boy', /\b(?:game\s*boy|gameboy)\b/gi],
  ['GBC', /\b(?:game\s*boy\s*colou?r|gameboy\s*colou?r|gbc)\b/gi],
  ['GBA', /\b(?:game\s*boy\s*advance(?:\s*sp)?|gameboy\s*advance(?:\s*sp)?|gba(?:\s*sp)?)\b/gi],
  ['DS', /\b(?:nintendo\s*ds|nds|ds)\b/gi],
  ['3DS', /\b(?:nintendo\s*3ds|3ds)\b/gi],
  ['Wii', /\b(?:nintendo\s*wii|wii)\b/gi],
  ['Wii U', /\b(?:nintendo\s*wii\s*u|wii\s*u)\b/gi],
  ['Switch', /\b(?:nintendo\s*switch|switch)\b/gi]
]);

export function freshLocalLookupTitles(title, platform) {
  const raw = text(title);
  if (!raw) return [];
  const candidates = [raw];
  const pattern = PLATFORM_TITLE_PATTERNS.get(platform);
  if (pattern) {
    const stripped = raw.replace(pattern, ' ').replace(/[|:/()\[\]_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (stripped && stripped.toLowerCase() !== raw.toLowerCase()) candidates.push(stripped);
  }
  return [...new Set(candidates)];
}

function lookupFreshLocal(title, platform, localCatalog) {
  if (!platform || !title) return null;
  for (const lookupTitle of freshLocalLookupTitles(title, platform)) {
    const match = lookupPricechartingLocal({ platform, title: lookupTitle }, localCatalog);
    if (match) return match;
  }
  return null;
}

// Listing photo for the Collection's Ofertas cards: https only, marketplace CDNs only, bounded length.
const PHOTO_HOSTS = /(^|\.)(vinted\.net|olxcdn\.com|apollo\.olxcdn\.com)$/i;
export function freshListingPhoto(input) {
  const candidate = [input?.photoUrl, input?.image, Array.isArray(input?.images) ? input.images[0] : null]
    .find((value) => typeof value === 'string' && value.length <= 600);
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' && PHOTO_HOSTS.test(url.hostname) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function normalizeFreshListing(input, {
  now = new Date().toISOString(),
  localCatalog = getDefaultPricechartingLocalCatalogIndex(),
  localFx = null
} = {}) {
  const source = text(input?.source).toLowerCase();
  const listingId = text(input?.listingId ?? input?.id);
  const key = freshListingKey(source, listingId);
  if (!key) return null;

  const title = text(input?.title);
  const platform = inferFreshPlatform(title, input?.platform);
  const local = lookupFreshLocal(title, platform, localCatalog);
  const localCurrency = local ? (text(localCatalog?.currency).toUpperCase() || null) : null;
  const fx = normalizeFreshFx(localFx);
  const usdFx = localCurrency === 'USD' ? fx : null;

  return {
    key,
    source,
    listingId,
    title,
    price: finitePrice(input?.price),
    currency: text(input?.currency) || 'EUR',
    platform,
    url: text(input?.url) || null,
    photoUrl: freshListingPhoto(input),
    firstSeenAt: validIso(input?.firstSeenAt) ?? validIso(now) ?? new Date().toISOString(),
    lastSeenAt: validIso(input?.lastSeenAt) ?? validIso(now) ?? new Date().toISOString(),
    category: text(input?.category) || null,
    priority: finiteNumber(input?.priority),
    confidence: text(input?.confidence) || null,
    detailStatus: text(input?.detailStatus) || 'pending',
    evaluationConfidence: text(input?.evaluationConfidence) || 'limited',
    evidenceVersion: finiteNumber(input?.evidenceVersion),
    evidence: text(input?.evidence) || null,
    isBundle: typeof input?.isBundle === 'boolean' ? input.isBundle : null,
    localMatch: local ? {
      title: local.title,
      normalizedTitle: local.normalizedTitle,
      pricechartingUrl: local.pricechartingUrl ?? null
    } : null,
    localCurrency,
    localLoose: finitePrice(local?.loose),
    localCib: finitePrice(local?.cib),
    localNew: finitePrice(local?.new),
    localFxUsdEur: usdFx?.rate ?? null,
    localFxSource: usdFx?.source ?? null,
    localFxFetchedAt: usdFx?.fetchedAt ?? null,
    localLooseEur: localPriceEur(local?.loose, localCurrency, fx),
    localCibEur: localPriceEur(local?.cib, localCurrency, fx),
    localNewEur: localPriceEur(local?.new, localCurrency, fx)
  };
}

export function mergeFreshListings(payload, additions = [], {
  now = new Date().toISOString(),
  retentionDays = DEFAULT_FRESH_RETENTION_DAYS,
  maxItems = DEFAULT_FRESH_MAX_ITEMS,
  localCatalog = getDefaultPricechartingLocalCatalogIndex(),
  localFx = null
} = {}) {
  const nowIso = validIso(now) ?? new Date().toISOString();
  const existing = Array.isArray(payload?.items) ? payload.items : [];
  const byKey = new Map();

  for (const item of existing) {
    const normalized = normalizeFreshListing(item, {
      now: item?.lastSeenAt ?? item?.firstSeenAt ?? nowIso,
      localCatalog,
      localFx
    });
    if (normalized) byKey.set(normalized.key, { ...normalized, firstSeenAt: validIso(item?.firstSeenAt) ?? normalized.firstSeenAt });
  }

  const observedKeys = new Set();
  let addedThisRun = 0;
  for (const candidate of additions) {
    const normalized = normalizeFreshListing(candidate, { now: nowIso, localCatalog, localFx });
    if (!normalized) continue;
    observedKeys.add(normalized.key);
    const previous = byKey.get(normalized.key);
    if (!previous) addedThisRun += 1;
    byKey.set(normalized.key, {
      ...previous,
      ...normalized,
      // A re-sighting without a photo must not erase the one captured earlier.
      photoUrl: normalized.photoUrl ?? previous?.photoUrl ?? null,
      firstSeenAt: previous?.firstSeenAt ?? normalized.firstSeenAt,
      lastSeenAt: normalized.lastSeenAt
    });
  }

  const retentionMs = Math.max(1, Number(retentionDays) || DEFAULT_FRESH_RETENTION_DAYS) * DAY_MS;
  const nowMs = Date.parse(nowIso);
  const items = [...byKey.values()]
    .filter((item) => {
      const last = Date.parse(item.lastSeenAt ?? item.firstSeenAt ?? '');
      return Number.isFinite(last) && nowMs - last <= retentionMs;
    })
    .sort((a, b) => Date.parse(b.firstSeenAt) - Date.parse(a.firstSeenAt) || a.key.localeCompare(b.key))
    .slice(0, Math.max(1, Math.trunc(Number(maxItems) || DEFAULT_FRESH_MAX_ITEMS)));

  return {
    version: FRESH_LISTINGS_VERSION,
    meta: {
      generatedAt: nowIso,
      itemCount: items.length,
      observedThisRun: observedKeys.size,
      addedThisRun,
      retentionDays: Math.max(1, Number(retentionDays) || DEFAULT_FRESH_RETENTION_DAYS),
      maxItems: Math.max(1, Math.trunc(Number(maxItems) || DEFAULT_FRESH_MAX_ITEMS)),
      sourceCounts: Object.fromEntries(['olx', 'vinted'].map((sourceName) => [sourceName, items.filter((item) => item.source === sourceName).length]))
    },
    items
  };
}

export async function readFreshListings(file = DEFAULT_FRESH_LISTINGS_PATH) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return { version: FRESH_LISTINGS_VERSION, meta: {}, items: [] };
    throw error;
  }
}

export async function publishFreshListings(additions, {
  file = DEFAULT_FRESH_LISTINGS_PATH,
  now = new Date().toISOString(),
  retentionDays,
  maxItems,
  localCatalog,
  localFx,
  previousPayload = null
} = {}) {
  const previous = previousPayload ?? await readFreshListings(file);
  const next = mergeFreshListings(previous, additions, { now, retentionDays, maxItems, localCatalog, localFx });
  await atomicWriteJson(file, next);
  return next;
}
