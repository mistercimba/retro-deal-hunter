import { pickMatch, PRODUCT_KINDS } from './cex-match.mjs';

export const DEFAULT_CEX_LOCAL_MAX_AGE_MINUTES = 240;
export const CEX_REFERENCE_FRESHNESS_STATES = Object.freeze({
  FRESH_LOCAL: 'fresh-local',
  FRESH_LOCAL_MISS: 'fresh-local-miss',
  STALE_LOCAL_MATCH: 'stale-local-match',
  STALE_LOCAL_MISS: 'stale-local-miss',
  LIVE_FALLBACK: 'live-fallback',
  LIVE_CACHE: 'live-cache',
  LIVE_CONFIRMED: 'live-confirmed',
  UNAVAILABLE: 'unavailable'
});

function nowMs(now) {
  const value = now instanceof Date ? now.getTime() : Date.parse(String(now ?? ''));
  return Number.isFinite(value) ? value : Date.now();
}

function localCatalogPlatform(platform, expectedProductKind) {
  if (expectedProductKind === PRODUCT_KINDS.GAME) {
    // CeX catalogs Game Boy Advance software under GBA regardless of whether a
    // marketplace listing names the SP hardware revision.
    if (platform === 'GBA SP') return 'GBA';
    // Zelda NES is a project-side priority/search bucket, not a distinct CeX
    // software platform. Its games live in the normal NES catalog.
    if (platform === 'Zelda NES') return 'NES';
  }
  return platform;
}

export function cexLocalCatalogFreshness(
  catalogIndex,
  { now = new Date(), maxAgeMinutes = DEFAULT_CEX_LOCAL_MAX_AGE_MINUTES } = {}
) {
  const generatedMs = Date.parse(String(catalogIndex?.generatedAt ?? ''));
  const maxAge = Math.max(Number(maxAgeMinutes), 0);
  if (!catalogIndex || !Number.isFinite(generatedMs)) {
    return { available: false, fresh: false, ageMinutes: null, maxAgeMinutes: maxAge };
  }
  const ageMinutes = Math.max(0, (nowMs(now) - generatedMs) / 60_000);
  return {
    available: true,
    fresh: ageMinutes <= maxAge,
    ageMinutes: Number(ageMinutes.toFixed(2)),
    maxAgeMinutes: maxAge
  };
}

function credibleResult(query, platform, expectedProductKind, boxes) {
  if (!query || !platform || !boxes.length) return { result: null, hit: false };
  const result = pickMatch(query, platform, boxes, expectedProductKind);
  const hit = ['high', 'medium'].includes(result?.confidence) && Boolean(result?.match);
  return { result, hit };
}

export function matchMarketplaceCexLocal(
  { query, platform, expectedProductKind = null } = {},
  catalogIndex,
  options = {}
) {
  const freshness = cexLocalCatalogFreshness(catalogIndex, options);
  if (!freshness.available) {
    return {
      status: 'unavailable',
      freshnessState: CEX_REFERENCE_FRESHNESS_STATES.UNAVAILABLE,
      freshness,
      result: null,
      staleResult: null,
      candidateCount: 0
    };
  }

  const catalogPlatform = localCatalogPlatform(platform, expectedProductKind);
  const boxes = (catalogIndex?.byPlatform?.get(catalogPlatform) ?? []).filter((box) => box?.online === true);
  const { result, hit } = credibleResult(query, platform, expectedProductKind, boxes);

  if (!freshness.fresh) {
    return {
      status: 'stale',
      freshnessState: hit
        ? CEX_REFERENCE_FRESHNESS_STATES.STALE_LOCAL_MATCH
        : CEX_REFERENCE_FRESHNESS_STATES.STALE_LOCAL_MISS,
      freshness,
      result: null,
      staleResult: hit ? result : null,
      candidateCount: boxes.length
    };
  }

  return {
    status: hit ? 'hit' : 'miss',
    freshnessState: hit
      ? CEX_REFERENCE_FRESHNESS_STATES.FRESH_LOCAL
      : CEX_REFERENCE_FRESHNESS_STATES.FRESH_LOCAL_MISS,
    freshness,
    result,
    staleResult: null,
    candidateCount: boxes.length
  };
}
