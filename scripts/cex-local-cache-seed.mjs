import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteJson } from './atomic-write.mjs';
import { bundleLookupTargets, parseBundleDescription } from './bundle-parser.mjs';
import {
  CEX_MATCHER_POLICY_VERSION,
  componentExpectedProductKind,
  listingExpectedProductKind,
  normalize
} from './cex-match.mjs';
import { loadCexPtLocalCatalog } from './cex-local-catalog.mjs';
import {
  CEX_REFERENCE_FRESHNESS_STATES,
  DEFAULT_CEX_LOCAL_MAX_AGE_MINUTES,
  cexLocalCatalogFreshness,
  matchMarketplaceCexLocal
} from './cex-marketplace-local.mjs';

const DATA_DIR = path.resolve('data');
const DEFAULT_CACHE_PATH = path.join(DATA_DIR, 'cex-cache.json');
const DEFAULT_SEARCH_INDEX = 'prod_cex_pt';

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

function cacheKey(target, searchIndex) {
  return `${CEX_MATCHER_POLICY_VERSION}|${searchIndex}|${normalize(target.platform)}|${normalize(target.expectedProductKind)}|${normalize(target.query)}`;
}

function simpleListing(source, raw) {
  if (source === 'olx') {
    return {
      source,
      title: raw?.title ?? '',
      description: raw?.description ?? '',
      platform: raw?.platform ?? null,
      price: raw?.effectivePrice ?? raw?.price ?? null,
      isBundle: raw?.dealType === 'Bundle',
      sourceTriage: {
        dealType: raw?.dealType ?? null,
        confidence: raw?.confidence ?? raw?.matchConfidence ?? null,
        score: raw?.dealScore ?? null,
        verdict: raw?.verdict ?? null,
        reasons: raw?.reasons ?? [],
        warnings: raw?.warnings ?? []
      }
    };
  }

  const candidate = raw?.candidate ?? {};
  const detail = raw?.detail ?? {};
  return {
    source,
    title: detail?.title ?? candidate?.title ?? '',
    description: detail?.description ?? '',
    platform: candidate?.triage?.platform ?? candidate?.triage?.label ?? null,
    price: detail?.price ?? candidate?.price ?? null,
    isBundle: Boolean(candidate?.triage?.isBundle),
    sourceTriage: {
      category: candidate?.triage?.category ?? null,
      confidence: candidate?.triage?.confidence ?? null,
      score: candidate?.triage?.score ?? null,
      isBundle: Boolean(candidate?.triage?.isBundle),
      isConsoleLead: Boolean(candidate?.triage?.isConsoleLead),
      reasons: candidate?.triage?.reasons ?? [],
      warnings: candidate?.triage?.warnings ?? []
    }
  };
}

function lookupTargets(listing) {
  if (!listing?.title) return [];
  if (!listing.isBundle) {
    return [{
      query: listing.title,
      platform: listing.platform,
      expectedProductKind: listingExpectedProductKind(listing)
    }];
  }

  const bundleParse = parseBundleDescription({
    title: listing.title,
    description: listing.description,
    effectiveListingPrice: listing.price,
    marketplace: listing.source
  });
  return bundleLookupTargets(bundleParse, listing.platform).map((target) => ({
    ...target,
    expectedProductKind: componentExpectedProductKind(target.query, target.platform)
  }));
}

export function collectCexLocalSeedTargets({ vintedPayload = {}, olxPayload = {} } = {}) {
  const targets = new Map();
  for (const [source, payload] of [['olx', olxPayload], ['vinted', vintedPayload]]) {
    for (const raw of Array.isArray(payload?.items) ? payload.items : []) {
      const listing = simpleListing(source, raw);
      for (const target of lookupTargets(listing)) {
        if (!target?.query || !target?.platform) continue;
        const identity = `${normalize(target.platform)}|${normalize(target.expectedProductKind)}|${normalize(target.query)}`;
        if (!targets.has(identity)) targets.set(identity, target);
      }
    }
  }
  return [...targets.values()];
}

export function seedCexCacheFromLocalCatalog({
  cachePayload = { version: 3, items: {} },
  catalogIndex = null,
  targets = [],
  now = new Date(),
  maxAgeMinutes = DEFAULT_CEX_LOCAL_MAX_AGE_MINUTES,
  searchIndex = DEFAULT_SEARCH_INDEX
} = {}) {
  const items = cachePayload?.items && typeof cachePayload.items === 'object'
    ? { ...cachePayload.items }
    : {};
  const freshness = cexLocalCatalogFreshness(catalogIndex, { now, maxAgeMinutes });
  let purgedLocalEntries = 0;
  let localHits = 0;
  let localMisses = 0;
  let staleLocalMatches = 0;
  let staleLocalMisses = 0;
  let unavailableTargets = 0;
  let changed = false;

  for (const [key, entry] of Object.entries(items)) {
    if (entry?.source !== 'local-catalog') continue;
    if (!freshness.fresh || entry.catalogGeneratedAt !== catalogIndex?.generatedAt) {
      delete items[key];
      purgedLocalEntries += 1;
      changed = true;
    }
  }

  const fetchedAt = new Date(now).toISOString();
  for (const target of targets) {
    const local = matchMarketplaceCexLocal(target, catalogIndex, { now, maxAgeMinutes });
    if (local.status === 'hit') {
      const key = cacheKey(target, searchIndex);
      items[key] = {
        fetchedAt,
        query: target.query,
        platform: target.platform,
        source: 'local-catalog',
        freshnessState: CEX_REFERENCE_FRESHNESS_STATES.FRESH_LOCAL,
        catalogGeneratedAt: catalogIndex.generatedAt,
        catalogAgeMinutesAtSeed: local.freshness.ageMinutes,
        catalogMaxAgeMinutes: local.freshness.maxAgeMinutes,
        ...local.result,
        error: null,
        deferred: false
      };
      localHits += 1;
      changed = true;
      continue;
    }

    if (local.freshnessState === CEX_REFERENCE_FRESHNESS_STATES.STALE_LOCAL_MATCH) {
      staleLocalMatches += 1;
    } else if (local.status === 'stale') {
      staleLocalMisses += 1;
    } else if (local.status === 'miss') {
      localMisses += 1;
    } else {
      unavailableTargets += 1;
    }
  }

  return {
    cachePayload: { ...cachePayload, version: cachePayload?.version ?? 3, items },
    changed,
    meta: {
      catalogStatus: freshness.available ? (freshness.fresh ? 'fresh' : 'stale') : 'unavailable',
      catalogFreshnessState: freshness.available
        ? (freshness.fresh ? CEX_REFERENCE_FRESHNESS_STATES.FRESH_LOCAL : 'stale-local')
        : CEX_REFERENCE_FRESHNESS_STATES.UNAVAILABLE,
      catalogGeneratedAt: catalogIndex?.generatedAt ?? null,
      catalogAgeMinutes: freshness.ageMinutes,
      maxAgeMinutes: freshness.maxAgeMinutes,
      targetCount: targets.length,
      localHits,
      localMisses,
      staleLocalMatches,
      staleLocalMisses,
      unavailableTargets,
      purgedLocalEntries,
      liveFallbackCandidates: targets.length - localHits
    }
  };
}

export async function seedMarketplaceCexCacheFromReviewFiles({
  vintedReviewPath,
  olxReviewPath,
  cachePath = DEFAULT_CACHE_PATH,
  catalogPath,
  maxAgeMinutes = Number(process.env.CEX_LOCAL_MAX_AGE_MINUTES || DEFAULT_CEX_LOCAL_MAX_AGE_MINUTES),
  searchIndex = process.env.CEX_SEARCH_INDEX || DEFAULT_SEARCH_INDEX,
  now = new Date()
} = {}) {
  const [vintedPayload, olxPayload, cachePayload] = await Promise.all([
    readJson(vintedReviewPath, { items: [] }),
    readJson(olxReviewPath, { items: [] }),
    readJson(cachePath, { version: 3, items: {} })
  ]);

  let catalogIndex = null;
  try {
    catalogIndex = await loadCexPtLocalCatalog(catalogPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn(`CeX local catalog unavailable: ${error.message}`);
  }

  const targets = collectCexLocalSeedTargets({ vintedPayload, olxPayload });
  const seeded = seedCexCacheFromLocalCatalog({
    cachePayload,
    catalogIndex,
    targets,
    now,
    maxAgeMinutes,
    searchIndex
  });
  if (seeded.changed) await atomicWriteJson(cachePath, seeded.cachePayload);

  console.log(
    `CeX local-first preseed: ${seeded.meta.catalogStatus} catalog`
    + `${seeded.meta.catalogAgeMinutes == null ? '' : ` age ${seeded.meta.catalogAgeMinutes}m`}; `
    + `${seeded.meta.localHits}/${seeded.meta.targetCount} local hits, `
    + `${seeded.meta.staleLocalMatches} stale local match hints, `
    + `${seeded.meta.liveFallbackCandidates} live/cache fallback candidates, `
    + `${seeded.meta.purgedLocalEntries} stale local cache entries purged.`
  );
  return seeded.meta;
}
