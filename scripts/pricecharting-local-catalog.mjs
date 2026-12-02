import { readFileSync } from 'node:fs';

import { editionCompatible, normalizeTitle, platformConfig, titleScore } from './pricecharting.mjs';
import { mergePricechartingPalSupplement } from './pricecharting-pal-supplement.mjs';

export const DEFAULT_PRICECHARTING_LOCAL_CATALOG_URL =
  new URL('../data/reference/pricecharting-pal-catalog.json', import.meta.url);
export const DEFAULT_PRICECHARTING_LOCAL_SUPPLEMENT_URL =
  new URL('../data/reference/pricecharting-pal-supplement.json', import.meta.url);
export const PRICECHARTING_LOCAL_MATCHER_VERSION = 'pc-local-7';

const SAFE_EQUIVALENCE_STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'de', 'da', 'do', 'dos', 'das', 'para', 'e', 'o', 'os', 'as', 'um', 'uma'
]);
const MIN_SAFE_COMPACT_SIGNATURE_LENGTH = 6;
const SAFE_MULTI_CHARACTER_ROMAN_NUMERALS = new Map([
  ['ii', '2'], ['iii', '3'], ['iv', '4'], ['vi', '6'], ['vii', '7'], ['viii', '8'], ['ix', '9'],
  ['xi', '11'], ['xii', '12'], ['xiii', '13'], ['xiv', '14'], ['xv', '15'], ['xvi', '16'],
  ['xvii', '17'], ['xviii', '18'], ['xix', '19'], ['xx', '20']
]);
const SAFE_WRITTEN_NUMBER_TOKENS = new Map([
  ['two', '2']
]);
const SAFE_POKEMON_TERMINAL_VERSION_ALIASES = new Map([
  ['pokemon blue version', 'pokemon blue'],
  ['pokemon red version', 'pokemon red']
]);

function safeNumberToken(value) {
  return SAFE_MULTI_CHARACTER_ROMAN_NUMERALS.get(value)
    ?? SAFE_WRITTEN_NUMBER_TOKENS.get(value)
    ?? value;
}

function safeFranchisePrefixAlias(value) {
  const normalized = normalizeTitle(value);
  const pokemonVersionAlias = SAFE_POKEMON_TERMINAL_VERSION_ALIASES.get(normalized);
  if (pokemonVersionAlias) return pokemonVersionAlias;
  if (normalized === 'legend of zelda' || normalized === 'the legend of zelda') return 'zelda';
  if (normalized === 'disney frozen') return 'frozen';
  return normalized
    .replace(/^the legend of zelda /, 'zelda ')
    .replace(/^legend of zelda /, 'zelda ')
    .replace(/^disney frozen /, 'frozen ');
}

function safeTerminalPlatformAlias(value, platform) {
  const normalized = safeFranchisePrefixAlias(value);
  if (platform === 'DS' && normalized.endsWith(' ds')) {
    return normalized.slice(0, -3).trim();
  }
  return normalized;
}

function safeEquivalenceTokens(
  value,
  { preserveSingleCharacter = false, platform = null } = {}
) {
  return safeTerminalPlatformAlias(value, platform)
    .split(' ')
    .filter((token) => token
      && !SAFE_EQUIVALENCE_STOPWORDS.has(token)
      && (preserveSingleCharacter || token.length > 1))
    .map(safeNumberToken);
}

function safeTokenSignature(value, platform = null) {
  return safeEquivalenceTokens(value, { preserveSingleCharacter: true, platform }).join('|');
}

function safeCompactSignature(value) {
  const signature = safeEquivalenceTokens(value, { preserveSingleCharacter: true }).join('');
  return signature.length >= MIN_SAFE_COMPACT_SIGNATURE_LENGTH ? signature : '';
}

function normalizedKeys(entry) {
  return [...new Set([
    entry.normalizedTitle,
    ...entry.aliases.map((alias) => normalizeTitle(alias))
  ].filter(Boolean))];
}

function normalizeEntry(raw, index) {
  const platform = String(raw?.platform ?? '').trim();
  const title = String(raw?.title ?? '').trim();
  if (!platform || !platformConfig(platform)) {
    throw new Error(`Invalid local PriceCharting catalog platform at games[${index}]: ${platform || '(missing)'}`);
  }
  if (!title) throw new Error(`Missing local PriceCharting catalog title at games[${index}]`);

  const normalizedTitle = normalizeTitle(title);
  if (!normalizedTitle) throw new Error(`Empty normalized title at games[${index}]`);

  if (raw?.normalizedTitle && normalizeTitle(raw.normalizedTitle) !== normalizedTitle) {
    throw new Error(`normalizedTitle mismatch at games[${index}]: ${title}`);
  }

  const aliases = [...new Set(
    (Array.isArray(raw?.aliases) ? raw.aliases : [])
      .map((value) => String(value ?? '').trim())
      .filter(Boolean)
  )];

  return Object.freeze({
    ...raw,
    platform,
    title,
    normalizedTitle,
    aliases
  });
}

function addSignatureCandidate(index, signature, entry, label) {
  if (!signature) return false;
  if (!index.has(signature)) index.set(signature, []);
  const candidates = index.get(signature);
  if (!candidates.some((candidate) => candidate.entry === entry && candidate.label === label)) {
    candidates.push(Object.freeze({ entry, label }));
  }
  return true;
}

export function buildPricechartingLocalCatalogIndex(catalog = {}) {
  if (!Array.isArray(catalog?.games)) {
    throw new Error('Local PriceCharting catalog must contain a games array');
  }

  const byPlatform = new Map();
  const bySafeSignature = new Map();
  const bySafeCompactSignature = new Map();
  const entries = [];
  let lookupCount = 0;
  let ambiguousLookupCount = 0;
  let safeSignatureCount = 0;
  let safeCompactSignatureCount = 0;

  for (let index = 0; index < catalog.games.length; index += 1) {
    const entry = normalizeEntry(catalog.games[index], index);
    entries.push(entry);

    if (!byPlatform.has(entry.platform)) byPlatform.set(entry.platform, new Map());
    const platformIndex = byPlatform.get(entry.platform);

    for (const key of normalizedKeys(entry)) {
      if (!platformIndex.has(key)) {
        platformIndex.set(key, entry);
        lookupCount += 1;
      } else if (platformIndex.get(key) !== null) {
        // Never guess when two products claim the same title/alias on one platform.
        platformIndex.set(key, null);
        ambiguousLookupCount += 1;
      }
    }

    if (!bySafeSignature.has(entry.platform)) bySafeSignature.set(entry.platform, new Map());
    if (!bySafeCompactSignature.has(entry.platform)) bySafeCompactSignature.set(entry.platform, new Map());
    const signatureIndex = bySafeSignature.get(entry.platform);
    const compactSignatureIndex = bySafeCompactSignature.get(entry.platform);
    for (const label of [entry.title, ...entry.aliases]) {
      const signature = safeTokenSignature(label, entry.platform);
      const compactSignature = safeCompactSignature(label);
      const signatureWasNew = Boolean(signature && !signatureIndex.has(signature));
      const compactWasNew = Boolean(compactSignature && !compactSignatureIndex.has(compactSignature));
      addSignatureCandidate(signatureIndex, signature, entry, label);
      addSignatureCandidate(compactSignatureIndex, compactSignature, entry, label);
      if (signatureWasNew) safeSignatureCount += 1;
      if (compactWasNew) safeCompactSignatureCount += 1;
    }
  }

  const currency = String(catalog.currency ?? '').trim().toUpperCase() || null;
  return Object.freeze({
    version: catalog.version ?? 1,
    generatedAt: catalog.generatedAt ?? null,
    source: catalog.source ?? null,
    currency,
    gameCount: entries.length,
    lookupCount,
    ambiguousLookupCount,
    safeSignatureCount,
    safeCompactSignatureCount,
    supplement: catalog.supplement ? Object.freeze({ ...catalog.supplement }) : null,
    entries: Object.freeze(entries),
    byPlatform,
    bySafeSignature,
    bySafeCompactSignature
  });
}

function readJsonIfExists(url) {
  try { return JSON.parse(readFileSync(url, 'utf8')); }
  catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

export function loadPricechartingLocalCatalog(
  catalogUrl = DEFAULT_PRICECHARTING_LOCAL_CATALOG_URL,
  supplementUrl = DEFAULT_PRICECHARTING_LOCAL_SUPPLEMENT_URL
) {
  const mainCatalog = JSON.parse(readFileSync(catalogUrl, 'utf8'));
  const supplement = supplementUrl ? readJsonIfExists(supplementUrl) : null;
  return buildPricechartingLocalCatalogIndex(mergePricechartingPalSupplement(mainCatalog, supplement));
}

let defaultCatalogIndex = null;

export function getDefaultPricechartingLocalCatalogIndex() {
  if (!defaultCatalogIndex) defaultCatalogIndex = loadPricechartingLocalCatalog();
  return defaultCatalogIndex;
}

export function resetDefaultPricechartingLocalCatalogIndexForTests() {
  defaultCatalogIndex = null;
}

function uniqueCompatibleEntry(candidates, title) {
  const uniqueEntries = new Map();
  for (const candidate of candidates) {
    if (!editionCompatible(title, candidate.label) || !editionCompatible(title, candidate.entry.title)) continue;
    uniqueEntries.set(candidate.entry.pricechartingUrl ?? `${candidate.entry.platform}|${candidate.entry.normalizedTitle}`, candidate.entry);
  }
  if (uniqueEntries.size !== 1) return null;
  return [...uniqueEntries.values()][0];
}

function safeTokenEquivalentMatch(platform, title, catalogIndex) {
  const signature = safeTokenSignature(title, platform);
  if (!signature) return null;
  const candidates = catalogIndex?.bySafeSignature?.get(platform)?.get(signature) ?? [];
  const exactCandidates = candidates.filter((candidate) => titleScore(title, candidate.label) >= 0.999999);
  return uniqueCompatibleEntry(exactCandidates, title);
}

function safeTokenBoundaryEquivalentMatch(platform, title, catalogIndex) {
  const signature = safeCompactSignature(title);
  if (!signature) return null;
  const candidates = catalogIndex?.bySafeCompactSignature?.get(platform)?.get(signature) ?? [];
  return uniqueCompatibleEntry(candidates, title);
}

export function lookupPricechartingLocalDetailed(
  { platform, title } = {},
  catalogIndex = getDefaultPricechartingLocalCatalogIndex()
) {
  const resolvedPlatform = String(platform ?? '').trim();
  const normalizedTitle = normalizeTitle(title);
  if (!resolvedPlatform || !platformConfig(resolvedPlatform) || !normalizedTitle) return null;

  const direct = catalogIndex?.byPlatform?.get(resolvedPlatform)?.get(normalizedTitle);
  if (direct === null) return null;
  if (direct) {
    const exactTitle = direct.normalizedTitle === normalizedTitle;
    return Object.freeze({
      match: direct,
      confidence: exactTitle ? 'high' : 'medium',
      matchedBy: exactTitle ? 'title' : 'alias',
      normalizedQueryTitle: normalizedTitle
    });
  }

  const equivalent = safeTokenEquivalentMatch(resolvedPlatform, title, catalogIndex);
  if (equivalent) {
    return Object.freeze({
      match: equivalent,
      confidence: 'medium',
      matchedBy: 'token-equivalent',
      normalizedQueryTitle: normalizedTitle
    });
  }

  const boundaryEquivalent = safeTokenBoundaryEquivalentMatch(resolvedPlatform, title, catalogIndex);
  if (!boundaryEquivalent) return null;
  return Object.freeze({
    match: boundaryEquivalent,
    confidence: 'medium',
    matchedBy: 'token-boundary-equivalent',
    normalizedQueryTitle: normalizedTitle
  });
}

export function lookupPricechartingLocal(
  input = {},
  catalogIndex = getDefaultPricechartingLocalCatalogIndex()
) {
  return lookupPricechartingLocalDetailed(input, catalogIndex)?.match ?? null;
}
