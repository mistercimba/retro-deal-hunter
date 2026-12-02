import { normalizeTitle, platformConfig } from './pricecharting.mjs';

// The marketplace matcher is now local-first. Bumping this policy component
// invalidates persisted valuation observations produced by the former HTTP
// queue, while the read-only fallback deliberately keeps addressing the last
// compatible pc2 cache keys already stored in data/cex-value-cache.json.
export const MARKETPLACE_PC_MATCHER_VERSION = 'pc3-local-first';
export const LEGACY_MARKETPLACE_PC_CACHE_KEY_VERSION = 'pc2';

export function marketplacePricechartingCacheKey(candidate) {
  return `${LEGACY_MARKETPLACE_PC_CACHE_KEY_VERSION}|${candidate.platform}|${candidate.boxId}|${normalizeTitle(candidate.boxName)}`;
}

export function marketplacePricechartingCandidateForLookup(listing, lookup) {
  const platform = lookup?.platform ?? listing?.platform;
  if (!platformConfig(platform)) return null;

  // High-confidence CeX matches remain useful as a clean canonical identity.
  // Anything weaker uses marketplace text so a bad CeX match cannot poison the
  // local PAL lookup or the frozen legacy-cache fallback.
  const useCexIdentity = lookup?.confidence === 'high' && lookup?.match;
  const boxName = String(useCexIdentity
    ? lookup.match.boxName
    : lookup?.query ?? listing?.title ?? lookup?.match?.boxName ?? '').trim();
  if (!boxName) return null;

  const boxId = String(useCexIdentity
    ? lookup.match.boxId ?? ''
    : `query:${normalizeTitle(boxName)}`).trim();
  if (!boxId) return null;

  return {
    platform,
    boxId,
    boxName,
    identitySource: useCexIdentity ? 'cex-high' : 'marketplace-query'
  };
}

export function collectMarketplacePricechartingCandidates(listings = []) {
  const candidates = new Map();
  for (const listing of listings) {
    for (const lookup of listing?.lookups ?? []) {
      const candidate = marketplacePricechartingCandidateForLookup(listing, lookup);
      if (!candidate) continue;
      candidates.set(marketplacePricechartingCacheKey(candidate), candidate);
    }
  }
  return [...candidates.values()];
}

/**
 * Compatibility shim for the old hot-path cache filler.
 *
 * PR 6 intentionally makes this function network-incapable. It performs no
 * refresh, retry, scheduling, stale check or request budgeting. Existing pc2
 * results may still be consumed read-only by marketplace-valuation.mjs when a
 * local PAL match/price is unavailable. Historical fetch errors are ignored in
 * memory because they are no longer actionable once network refresh is retired.
 *
 * Keeping the export for one transition PR avoids coupling the queue removal to
 * a large enrich-cex.mjs rewrite. Callers receive zero attempts and zero debt.
 */
export async function fillMarketplacePricechartingCache({
  listings = [],
  cachePayload = { version: 2, fx: null, items: {} }
} = {}) {
  const items = cachePayload?.items && typeof cachePayload.items === 'object'
    ? cachePayload.items
    : {};
  const candidates = collectMarketplacePricechartingCandidates(listings);
  let legacyErrorsIgnored = 0;

  // Errors belonged to the retired remote refresh path. Clear them only in the
  // current process so outcome classification cannot create new retry debt.
  // The persisted fallback file remains untouched because changed=false.
  for (const candidate of candidates) {
    const entry = items[marketplacePricechartingCacheKey(candidate)];
    if (entry?.error) {
      entry.error = null;
      legacyErrorsIgnored += 1;
    }
  }

  return {
    cachePayload,
    changed: false,
    candidates,
    deferredKeys: [],
    attemptedKeys: [],
    meta: {
      matcherVersion: MARKETPLACE_PC_MATCHER_VERSION,
      mode: 'local-first-readonly-legacy-cache-fallback',
      configuredBudget: 0,
      httpAttempts: 0,
      candidateCount: candidates.length,
      localCatalogSkips: 0,
      cacheHits: 0,
      freshCacheHits: 0,
      staleValuesUsed: 0,
      staleRefreshAttempts: 0,
      canonicalDirectFastPathHits: 0,
      lowOpportunitySkips: 0,
      dealDetectionNecessary: 0,
      httpAttemptsSaved: candidates.length,
      cacheSkips: candidates.length,
      unsupportedSkips: 0,
      successfulFills: 0,
      completedNegatives: 0,
      completedErrors: 0,
      deferredByBudget: 0,
      legacyErrorsIgnored,
      stopReason: 'network-refresh-retired',
      httpAttemptsByQueueWork: { new: 0, retry: 0 }
    }
  };
}
