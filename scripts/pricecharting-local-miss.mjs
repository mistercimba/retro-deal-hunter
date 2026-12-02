import { normalizeTitle, platformConfig, titleScore } from './pricecharting.mjs';
import {
  getDefaultPricechartingLocalCatalogIndex,
  lookupPricechartingLocalDetailed
} from './pricecharting-local-catalog.mjs';

export const PRICECHARTING_LOCAL_LOOKUP_REASONS = Object.freeze({
  MATCHED: 'MATCHED',
  NOT_IN_LOCAL_CATALOG: 'NOT_IN_LOCAL_CATALOG',
  LOCAL_MATCH_FAILED: 'LOCAL_MATCH_FAILED',
  PRICE_DATA_MISSING: 'PRICE_DATA_MISSING',
  UNSUPPORTED_PLATFORM_OR_REGION: 'UNSUPPORTED_PLATFORM_OR_REGION',
  AMBIGUOUS_LOCAL_MATCH: 'AMBIGUOUS_LOCAL_MATCH'
});

const finitePositive = (value) => value !== null && value !== undefined && value !== ''
  && Number.isFinite(Number(value)) && Number(value) > 0;

export function pricechartingLocalEntryHasUsablePrice(entry) {
  return Boolean(entry) && [entry.loose, entry.cib, entry.new].some(finitePositive);
}

function candidateScore(title, entry) {
  let score = titleScore(title, entry.title);
  for (const alias of entry.aliases ?? []) score = Math.max(score, titleScore(title, alias));
  return score;
}

export function nearbyPricechartingLocalCandidates(
  { platform, title } = {},
  catalogIndex = getDefaultPricechartingLocalCatalogIndex(),
  { limit = 3, minScore = 0.45 } = {}
) {
  if (!platformConfig(platform) || !normalizeTitle(title) || !catalogIndex) return [];
  return catalogIndex.entries
    .filter((entry) => entry.platform === platform)
    .map((entry) => ({ entry, score: candidateScore(title, entry) }))
    .filter(({ score }) => score >= minScore)
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title))
    .slice(0, Math.max(0, limit))
    .map(({ entry, score }) => Object.freeze({
      title: entry.title,
      platform: entry.platform,
      pricechartingUrl: entry.pricechartingUrl ?? null,
      score: Number(score.toFixed(3))
    }));
}

export function classifyPricechartingLocalLookup(
  { platform, title, region = 'PAL' } = {},
  catalogIndex = getDefaultPricechartingLocalCatalogIndex()
) {
  const resolvedPlatform = String(platform ?? '').trim();
  const normalizedTitle = normalizeTitle(title);
  const resolvedRegion = String(region ?? 'PAL').trim().toUpperCase();

  if (!resolvedPlatform || !platformConfig(resolvedPlatform) || !normalizedTitle
      || !['PAL', 'EU', 'EUR', 'EUROPE'].includes(resolvedRegion)) {
    return Object.freeze({
      status: 'miss',
      reason: PRICECHARTING_LOCAL_LOOKUP_REASONS.UNSUPPORTED_PLATFORM_OR_REGION,
      platform: resolvedPlatform || null,
      queryTitle: String(title ?? '').trim() || null,
      normalizedQueryTitle: normalizedTitle || null,
      match: null,
      suggestions: []
    });
  }

  const platformIndex = catalogIndex?.byPlatform?.get(resolvedPlatform);
  if (!platformIndex) {
    return Object.freeze({
      status: 'miss',
      reason: PRICECHARTING_LOCAL_LOOKUP_REASONS.NOT_IN_LOCAL_CATALOG,
      platform: resolvedPlatform,
      queryTitle: String(title).trim(),
      normalizedQueryTitle: normalizedTitle,
      match: null,
      suggestions: []
    });
  }

  if (platformIndex.has(normalizedTitle) && platformIndex.get(normalizedTitle) === null) {
    return Object.freeze({
      status: 'miss',
      reason: PRICECHARTING_LOCAL_LOOKUP_REASONS.AMBIGUOUS_LOCAL_MATCH,
      platform: resolvedPlatform,
      queryTitle: String(title).trim(),
      normalizedQueryTitle: normalizedTitle,
      match: null,
      suggestions: nearbyPricechartingLocalCandidates({ platform: resolvedPlatform, title }, catalogIndex)
    });
  }

  const detailed = lookupPricechartingLocalDetailed({ platform: resolvedPlatform, title }, catalogIndex);
  if (detailed) {
    if (!pricechartingLocalEntryHasUsablePrice(detailed.match)) {
      return Object.freeze({
        status: 'miss',
        reason: PRICECHARTING_LOCAL_LOOKUP_REASONS.PRICE_DATA_MISSING,
        platform: resolvedPlatform,
        queryTitle: String(title).trim(),
        normalizedQueryTitle: normalizedTitle,
        match: detailed.match,
        matchedBy: detailed.matchedBy,
        confidence: detailed.confidence,
        suggestions: []
      });
    }
    return Object.freeze({
      status: 'matched',
      reason: PRICECHARTING_LOCAL_LOOKUP_REASONS.MATCHED,
      platform: resolvedPlatform,
      queryTitle: String(title).trim(),
      normalizedQueryTitle: normalizedTitle,
      match: detailed.match,
      matchedBy: detailed.matchedBy,
      confidence: detailed.confidence,
      suggestions: []
    });
  }

  const suggestions = nearbyPricechartingLocalCandidates({ platform: resolvedPlatform, title }, catalogIndex);
  return Object.freeze({
    status: 'miss',
    reason: suggestions.length
      ? PRICECHARTING_LOCAL_LOOKUP_REASONS.LOCAL_MATCH_FAILED
      : PRICECHARTING_LOCAL_LOOKUP_REASONS.NOT_IN_LOCAL_CATALOG,
    platform: resolvedPlatform,
    queryTitle: String(title).trim(),
    normalizedQueryTitle: normalizedTitle,
    match: null,
    suggestions
  });
}
