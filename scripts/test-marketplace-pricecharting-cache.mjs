import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

import {
  LEGACY_MARKETPLACE_PC_CACHE_KEY_VERSION,
  MARKETPLACE_PC_MATCHER_VERSION,
  collectMarketplacePricechartingCandidates,
  fillMarketplacePricechartingCache,
  marketplacePricechartingCacheKey,
  marketplacePricechartingCandidateForLookup
} from './marketplace-pricecharting-cache.mjs';

const cexMatch = {
  boxId: '123',
  boxName: 'Resident Evil 4',
  sellPrice: 20,
  cashPrice: 6,
  exchangePrice: 10
};
const lookup = {
  query: 'Resident Evil 4 GameCube',
  platform: 'GameCube',
  confidence: 'high',
  match: cexMatch
};
const listing = {
  source: 'olx',
  id: 'one',
  title: 'Resident Evil 4 GameCube',
  platform: 'GameCube',
  lookups: [lookup]
};

assert.equal(MARKETPLACE_PC_MATCHER_VERSION, 'pc3-local-first');
assert.equal(LEGACY_MARKETPLACE_PC_CACHE_KEY_VERSION, 'pc2');

const candidate = marketplacePricechartingCandidateForLookup(listing, lookup);
assert.equal(candidate.platform, 'GameCube');
assert.equal(candidate.boxName, 'Resident Evil 4');
assert.equal(candidate.identitySource, 'cex-high');
assert.equal(
  marketplacePricechartingCacheKey(candidate),
  'pc2|GameCube|123|resident evil 4',
  'the frozen fallback must keep reading the existing pc2 cache namespace'
);

const duplicateListing = { ...listing, source: 'vinted', id: 'two' };
assert.equal(
  collectMarketplacePricechartingCandidates([listing, duplicateListing]).length,
  1,
  'identical fallback identities should deduplicate without creating queue work'
);

const key = marketplacePricechartingCacheKey(candidate);
const cachePayload = {
  version: 2,
  fx: { rate: 0.9 },
  items: {
    [key]: {
      fetchedAt: '2026-08-24T00:00:00.000Z',
      result: {
        title: 'Resident Evil 4',
        url: 'https://www.pricecharting.com/game/pal-gamecube/resident-evil-4',
        matchConfidence: 'high',
        looseUsd: 20,
        cibUsd: 30,
        newUsd: 50
      },
      error: 'historical refresh error that must not create retry debt'
    }
  }
};

let networkCalls = 0;
const result = await fillMarketplacePricechartingCache({
  listings: [listing],
  cachePayload,
  budget: 999,
  requestDelayMs: 999,
  fetchImpl: async () => {
    networkCalls += 1;
    throw new Error('the retired hot path must never call the network');
  }
});

assert.equal(networkCalls, 0);
assert.equal(result.changed, false, 'legacy fallback is read-only');
assert.equal(result.meta.httpAttempts, 0);
assert.equal(result.meta.configuredBudget, 0);
assert.equal(result.meta.deferredByBudget, 0);
assert.equal(result.meta.httpAttemptsByQueueWork.new, 0);
assert.equal(result.meta.httpAttemptsByQueueWork.retry, 0);
assert.equal(result.meta.stopReason, 'network-refresh-retired');
assert.deepEqual(result.deferredKeys, []);
assert.deepEqual(result.attemptedKeys, []);
assert.equal(result.meta.legacyErrorsIgnored, 1);
assert.equal(cachePayload.items[key].error, null, 'obsolete remote errors are ignored in memory');
assert.equal(cachePayload.items[key].result.looseUsd, 20, 'the last known-good pc2 value remains available as fallback');

const source = await fs.readFile(new URL('./marketplace-pricecharting-cache.mjs', import.meta.url), 'utf8');
for (const retiredToken of ['parseProductPage', 'parseSearchLinks', 'search-products', 'AbortSignal.timeout', 'requestDelayMs', 'MAX_CANDIDATE_ATTEMPTS']) {
  assert.doesNotMatch(source, new RegExp(retiredToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    `retired hot-path network machinery must not return: ${retiredToken}`);
}

console.log('Marketplace PriceCharting read-only fallback tests passed.');
