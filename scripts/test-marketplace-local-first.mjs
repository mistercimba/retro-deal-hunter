import assert from 'node:assert/strict';

import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  fillMarketplacePricechartingCache,
  marketplacePricechartingCacheKey,
  marketplacePricechartingCandidateForLookup
} from './marketplace-pricecharting-cache.mjs';
import { buildMarketplaceValuation } from './marketplace-valuation.mjs';

const localCatalog = buildPricechartingLocalCatalogIndex({
  version: 1,
  source: 'test-local-snapshot',
  generatedAt: '2026-09-04T00:00:00Z',
  games: [
    {
      platform: 'PS2',
      region: 'PAL',
      title: 'Suikoden V',
      normalizedTitle: 'suikoden v',
      aliases: ['Suikoden 5'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/suikoden-v',
      loose: 50,
      cib: 80,
      new: 120
    },
    {
      platform: 'PS2',
      region: 'PAL',
      title: 'Sparse Game',
      normalizedTitle: 'sparse game',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/sparse-game',
      loose: 25,
      cib: null,
      new: null
    }
  ]
});

const highLookup = {
  query: 'Suikoden V',
  platform: 'PS2',
  confidence: 'high',
  match: {
    boxId: 'suikoden-v',
    boxName: 'Suikoden V',
    sellPrice: 100,
    cashPrice: 30,
    exchangePrice: 40
  }
};
const suikodenListing = {
  title: 'Suikoden V',
  description: 'Completo com caixa e manual',
  platform: 'PS2',
  price: 5,
  currency: 'EUR',
  isBundle: false
};
const remoteCandidate = marketplacePricechartingCandidateForLookup(suikodenListing, highLookup);
const remoteKey = marketplacePricechartingCacheKey(remoteCandidate);
const remoteCache = {
  [remoteKey]: {
    result: {
      title: 'Suikoden V',
      url: 'https://www.pricecharting.com/game/pal-playstation-2/suikoden-v',
      matchConfidence: 'high',
      looseUsd: 40,
      cibUsd: 60,
      newUsd: 90
    }
  }
};

const localFirst = buildMarketplaceValuation({
  listing: suikodenListing,
  lookups: [highLookup],
  pricechartingCache: remoteCache,
  fxRate: 1,
  localPricechartingCatalog: localCatalog
});
assert.equal(localFirst.pricecharting.mode, 'local-first');
assert.equal(localFirst.pricecharting.selectedReferenceEur, 80, 'usable local CIB price must beat a different remote cache value');
assert.equal(localFirst.pricecharting.localReferenceCount, 1);
assert.equal(localFirst.pricecharting.remoteFallbackCount, 0);
assert.equal(localFirst.pricecharting.references[0].source, 'local-pal-catalog');
assert.equal(localFirst.pricecharting.references[0].matchConfidence, 'high');
assert.equal(localFirst.conservativeReferenceEur, 80, 'Deal Score input should now see the lower local-first PriceCharting reference');
assert.equal(localFirst.pricechartingLocalShadow.currentSelectedReferenceEur, 60, 'comparison still records the frozen remote result');
assert.equal(localFirst.pricechartingLocalShadow.selectedReferenceEur, 80);

const aliasListing = { ...suikodenListing, title: 'Suikoden 5' };
const aliasLookup = { query: 'Suikoden 5', platform: 'PS2', confidence: 'none', match: null };
const aliasValuation = buildMarketplaceValuation({
  listing: aliasListing,
  lookups: [aliasLookup],
  pricechartingCache: {},
  fxRate: 1,
  localPricechartingCatalog: localCatalog
});
assert.equal(aliasValuation.pricecharting.selectedReferenceEur, 80);
assert.equal(aliasValuation.pricecharting.references[0].source, 'local-pal-catalog');
assert.equal(aliasValuation.pricecharting.references[0].matchConfidence, 'medium');
assert.equal(aliasValuation.pricecharting.references[0].matchedBy, 'alias');

const sparseListing = {
  title: 'Sparse Game',
  description: 'Completo com caixa e manual',
  platform: 'PS2',
  price: 10,
  currency: 'EUR',
  isBundle: false
};
const sparseLookup = { query: 'Sparse Game', platform: 'PS2', confidence: 'none', match: null };
const sparseCandidate = marketplacePricechartingCandidateForLookup(sparseListing, sparseLookup);
const sparseKey = marketplacePricechartingCacheKey(sparseCandidate);
const sparseFallback = buildMarketplaceValuation({
  listing: sparseListing,
  lookups: [sparseLookup],
  pricechartingCache: {
    [sparseKey]: {
      result: {
        title: 'Sparse Game',
        url: 'https://www.pricecharting.com/game/pal-playstation-2/sparse-game',
        matchConfidence: 'high',
        looseUsd: 20,
        cibUsd: 30,
        newUsd: 50
      }
    }
  },
  fxRate: 1,
  localPricechartingCatalog: localCatalog
});
assert.equal(sparseFallback.inferredCondition, 'CIB');
assert.equal(sparseFallback.pricecharting.selectedReferenceEur, 30, 'missing local CIB may use the frozen legacy cache');
assert.equal(sparseFallback.pricecharting.localReferenceCount, 0);
assert.equal(sparseFallback.pricecharting.remoteFallbackCount, 1);
assert.equal(sparseFallback.pricecharting.references[0].source, 'remote-cache');

let fetchCalls = 0;
const retiredComplete = await fillMarketplacePricechartingCache({
  listings: [{ ...suikodenListing, lookups: [highLookup] }],
  cachePayload: { version: 2, fx: { rate: 1 }, items: {} },
  budget: 4,
  localPricechartingCatalog: localCatalog,
  fetchImpl: async () => {
    fetchCalls += 1;
    throw new Error('retired hot path must never hit the network');
  }
});
assert.equal(fetchCalls, 0);
assert.equal(retiredComplete.meta.httpAttempts, 0);
assert.equal(retiredComplete.meta.httpAttemptsSaved, 1);
assert.equal(retiredComplete.meta.deferredByBudget, 0);
assert.deepEqual(retiredComplete.deferredKeys, []);
assert.equal(retiredComplete.candidates.length, 1, 'candidate enumeration is diagnostic only; there is no remote queue');

const retiredIncomplete = await fillMarketplacePricechartingCache({
  listings: [{ ...sparseListing, lookups: [sparseLookup] }],
  cachePayload: { version: 2, fx: { rate: 1 }, items: {} },
  budget: 0,
  localPricechartingCatalog: localCatalog
});
assert.equal(retiredIncomplete.meta.httpAttempts, 0);
assert.equal(retiredIncomplete.meta.deferredByBudget, 0, 'missing local prices must never create PriceCharting budget debt');
assert.deepEqual(retiredIncomplete.deferredKeys, []);
assert.equal(retiredIncomplete.candidates.length, 1);

console.log('marketplace PriceCharting local-first tests passed');