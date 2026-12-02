import { normalizeTitle } from './pricecharting.mjs';

export const MARKETPLACE_REALITY_POLICY_VERSION = 'market-reality-v2';
export const MARKETPLACE_REALITY_MIN_COMPARABLES = 1;

const PLATFORM_NOISE = new Map([
  ['PS1', ['playstation 1', 'playstation1', 'ps1', 'sony playstation']],
  ['PS2', ['playstation 2', 'playstation2', 'ps2', 'sony playstation 2']],
  ['GameCube', ['nintendo gamecube', 'gamecube', 'game cube']],
  ['Wii', ['nintendo wii', 'wii']],
  ['Wii U', ['nintendo wii u', 'wii u']],
  ['Switch', ['nintendo switch', 'switch']],
  ['NES', ['nintendo entertainment system', 'nintendo nes', 'nes']],
  ['SNES', ['super nintendo entertainment system', 'super nintendo', 'snes']],
  ['N64', ['nintendo 64', 'n64']],
  ['Game Boy', ['nintendo game boy', 'game boy', 'gameboy']],
  ['GBC', ['nintendo game boy color', 'game boy color', 'gameboy color', 'gbc']],
  ['GBA', ['nintendo game boy advance', 'game boy advance', 'gameboy advance', 'gba']],
  ['DS', ['nintendo ds', 'ds']],
  ['3DS', ['nintendo 3ds', '3ds']]
]);

const EDITION_MARKERS = [
  ['platinum', /\bplatinum\b/],
  ['players-choice', /\bplayers? choice\b/],
  ['greatest-hits', /\bgreatest hits\b/],
  ['classics', /\bclassics?\b/],
  ['essentials', /\bessentials?\b/],
  ['nintendo-selects', /\bnintendo selects?\b/],
  ['limited', /\blimited(?: edition)?\b/],
  ['collector', /\bcollectors?(?: edition)?\b/],
  ['steelbook', /\bsteel ?book\b/]
];

const ACCESSORY_OR_EMPTY = /\b(?:manual only|so manual|só manual|apenas manual|caixa vazia|empty case|sem jogo|without game|comando|controller|cabo|cable|adaptador|adapter|memory card)\b/;
const LOOSE = /\b(?:loose|disc only|disk only|cd only|so disco|só disco|apenas disco|sem caixa|without case|sin caja|solo juego|juego solo)\b/;
const NO_MANUAL = /\b(?:sem manual|without manual|sin manual)\b/;
const COMPLETE = /\b(?:cib|completo|completa|complete|caixa e manual|box and manual|manual caixa|manual box|manual caja|with manual|com manual|con manual)\b/;
const SEALED = /\b(?:sealed|selado|precintado|novo selado|new sealed)\b/;
const IDENTITY_CONDITION_NOISE = /\b(?:sem manual|without manual|sin manual|com manual|with manual|con manual|manual|sem caixa|without case|sin caja|com caixa|with case|con caja|caixa|box|boxed|cib|completo|completa|complete|loose|disc only|disk only|cd only|so disco|só disco|apenas disco|solo juego|juego solo)\b/g;
const ROMAN_NUMERALS = new Map([['ii', '2'], ['iii', '3'], ['iv', '4'], ['v', '5'], ['vi', '6'], ['vii', '7'], ['viii', '8'], ['ix', '9']]);

function finitePrice(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizedText(value) {
  return normalizeTitle(String(value ?? ''));
}

function removePhrase(text, phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return text.replace(new RegExp(`\\b${escaped}\\b`, 'g'), ' ');
}

export function marketplaceIdentityKey(title, platform) {
  let text = normalizedText(title);
  const aliases = [...(PLATFORM_NOISE.get(platform) ?? [])].sort((a, b) => b.length - a.length);
  for (const alias of aliases) text = removePhrase(text, normalizedText(alias));
  text = text
    .replace(IDENTITY_CONDITION_NOISE, ' ')
    .replace(/\b(?:jogo|game|videogame|video game|para|for|original|pal)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .map((token) => ROMAN_NUMERALS.get(token) ?? token)
    .join(' ');
  if (text === 'siren 2') return 'forbidden siren 2';
  if (text === 'siren') return 'forbidden siren';
  return text;
}

function editionMarkers(value) {
  const text = normalizedText(value);
  return EDITION_MARKERS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

function majorRegion(value) {
  const text = normalizedText(value);
  if (/\b(?:ntsc j|ntsc jp|japan|japanese|japones)\b/.test(text)) return 'NTSC-J';
  if (/\b(?:ntsc u|ntsc us|usa|north america)\b/.test(text)) return 'NTSC-U';
  if (/\bpal\b/.test(text)) return 'PAL';
  return null;
}

function completeness(value) {
  const text = normalizedText(value);
  if (SEALED.test(text)) return 'sealed';
  if (ACCESSORY_OR_EMPTY.test(text)) return 'not-game';
  if (LOOSE.test(text)) return 'loose';
  if (NO_MANUAL.test(text)) return 'boxed-no-manual';
  if (COMPLETE.test(text)) return 'complete';
  return 'unknown';
}

function completenessRank(state) {
  return { loose: 0, 'boxed-no-manual': 1, complete: 2 }[state] ?? null;
}

function listingText(listing) {
  return [listing?.title, listing?.description, listing?.condition, listing?.completeness, listing?.edition, listing?.region]
    .filter(Boolean)
    .join(' ');
}

function listingPlatform(listing) {
  return listing?.platform ?? listing?.triage?.platform ?? listing?.sourceTriage?.platform ?? null;
}

function listingBundle(listing) {
  return Boolean(listing?.isBundle ?? listing?.triage?.isBundle ?? listing?.sourceTriage?.isBundle);
}

function listingConsoleLead(listing) {
  return Boolean(listing?.isConsoleLead ?? listing?.triage?.isConsoleLead ?? listing?.sourceTriage?.isConsoleLead);
}

export function normalizeMarketplaceListing(raw, source = null) {
  if (!raw || typeof raw !== 'object') return null;
  const listing = raw.listing && typeof raw.listing === 'object' ? raw.listing : raw;
  const price = finitePrice(listing.askingPrice ?? listing.price ?? listing.lastEffectivePrice ?? listing.lastPrice);
  if (!price) return null;
  const title = String(listing.title ?? '').trim();
  if (!title) return null;
  return {
    source: source ?? listing.source ?? raw.source ?? null,
    id: String(listing.id ?? listing.listingId ?? raw.listingId ?? raw.id ?? '').trim() || null,
    title,
    description: listing.description ?? listing.offeredDescription ?? raw.offeredDescription ?? null,
    price,
    currency: listing.currency ?? raw.currency ?? 'EUR',
    platform: listingPlatform(listing),
    isBundle: listingBundle(listing),
    isConsoleLead: listingConsoleLead(listing),
    condition: listing.condition ?? null,
    completeness: listing.completeness ?? null,
    edition: listing.edition ?? null,
    region: listing.region ?? null,
    url: listing.url ?? raw.url ?? null
  };
}

export function collectCurrentMarketplaceListings({ vinted = null, olx = null } = {}) {
  const collected = [];
  for (const [source, snapshot] of [['vinted', vinted], ['olx', olx]]) {
    const items = Array.isArray(snapshot?.items) ? snapshot.items : [];
    for (const item of items) {
      const normalized = normalizeMarketplaceListing(item, source);
      if (normalized) collected.push(normalized);
    }
  }
  const deduped = new Map();
  for (const item of collected) {
    const key = item.id ? `${item.source}:${item.id}` : `${item.source}:${item.platform}:${item.title}:${item.price}`;
    deduped.set(key, item);
  }
  return [...deduped.values()];
}

function arraysEqual(left, right) {
  if (left.length !== right.length) return false;
  return left.every((value, index) => value === right[index]);
}

export function isSafeMarketplaceComparable(target, listing) {
  if (!target || !listing) return false;
  if (String(listing.currency ?? 'EUR').toUpperCase() !== 'EUR') return false;
  if (listingBundle(listing) || listingConsoleLead(listing)) return false;
  if (!target.platform || listingPlatform(listing) !== target.platform) return false;

  const targetKey = marketplaceIdentityKey(target.boxName ?? target.title, target.platform);
  const listingKey = marketplaceIdentityKey(listing.title, target.platform);
  if (!targetKey || targetKey !== listingKey) return false;

  const targetEditions = editionMarkers([target.boxName, target.edition].filter(Boolean).join(' ')).sort();
  const listingEditions = editionMarkers(listingText(listing)).sort();
  if (!arraysEqual(targetEditions, listingEditions)) return false;

  const targetRegion = target.region ?? 'PAL';
  const observedRegion = majorRegion(listingText(listing));
  if (observedRegion && observedRegion !== targetRegion) return false;

  const state = completeness(listingText(listing));
  if (state === 'not-game' || state === 'sealed') return false;
  const targetState = completeness([target.boxName, target.completeness].filter(Boolean).join(' '));
  const targetRank = completenessRank(targetState)
    ?? (target.referenceCondition === 'CIB' ? 1 : null);
  const listingRank = completenessRank(state);
  if (targetRank !== null && listingRank !== null && listingRank < targetRank) return false;

  return finitePrice(listing.price ?? listing.askingPrice) !== null;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function percentile25(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil(sorted.length * 0.25) - 1);
  return sorted[index];
}

function rounded(value) {
  return Number.isFinite(value) ? Number(value.toFixed(2)) : null;
}

export function marketplaceRealitySignal(target, listings) {
  const safe = (Array.isArray(listings) ? listings : [])
    .filter((listing) => isSafeMarketplaceComparable(target, listing));
  const prices = safe
    .map((listing) => finitePrice(listing.price ?? listing.askingPrice))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const floor = prices[0] ?? null;
  const marketMedian = median(prices);
  const p25 = percentile25(prices);
  const cexPrice = finitePrice(target?.sellPrice);
  const reference = finitePrice(target?.referenceEur);
  const referenceVsMarket = reference && marketMedian ? reference / marketMedian : null;
  const cheaper = cexPrice
    ? safe.filter((listing) => finitePrice(listing.price ?? listing.askingPrice) < cexPrice)
    : [];
  const coverageInsufficient = prices.length < MARKETPLACE_REALITY_MIN_COMPARABLES;
  const undercut = cheaper.length > 0;
  const blocked = coverageInsufficient || undercut;

  let confidence = 'observed';
  let reason = 'current-comparable-supply-does-not-undercut-cex';
  if (coverageInsufficient) {
    confidence = 'none';
    reason = 'no-safe-current-comparables';
  } else if (undercut) {
    confidence = 'undercut';
    reason = 'cheaper-current-marketplace-alternative-exists';
  }

  return {
    activeComparableCount: prices.length,
    marketplaceFloor: rounded(floor),
    marketplaceMedian: rounded(marketMedian),
    marketplaceP25: rounded(p25),
    priceChartingVsMarketRatio: rounded(referenceVsMarket),
    marketReferenceConfidence: confidence,
    marketReferenceReason: reason,
    marketplaceCoverageStatus: coverageInsufficient ? 'insufficient' : undercut ? 'undercut' : 'verified',
    cheaperComparableCount: cheaper.length,
    blockAutomatedPromotion: blocked,
    marketplaceActionable: !blocked,
    comparableListingIds: safe.map((listing) => listing.id).filter(Boolean).slice(0, 12),
    cheaperComparableListings: cheaper.slice(0, 12).map((listing) => ({
      source: listing.source,
      id: listing.id,
      title: listing.title,
      price: listing.price,
      currency: listing.currency ?? 'EUR',
      url: listing.url ?? null
    }))
  };
}

export function applyMarketplaceRealityCheck(target, listings) {
  const signal = marketplaceRealitySignal(target, listings);
  const risk = Array.isArray(target?.risk) ? [...target.risk] : [];
  if (signal.marketplaceCoverageStatus === 'insufficient') {
    risk.push('sem comparáveis atuais Vinted/OLX validados; promoção CeX suprimida');
  } else if (signal.marketplaceCoverageStatus === 'undercut') {
    risk.push('existe alternativa Vinted/OLX comparável mais barata do que a CeX');
  }
  return {
    ...target,
    ...signal,
    risk: [...new Set(risk)]
  };
}
