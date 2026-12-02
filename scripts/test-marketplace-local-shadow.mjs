import assert from 'node:assert/strict';

import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import { buildMarketplaceValuation, pricechartingCacheKey } from './marketplace-valuation.mjs';

function localCatalog(games) {
  return buildPricechartingLocalCatalogIndex({
    version: 1,
    generatedAt: '2026-09-04T17:00:00Z',
    source: 'pricecharting-pal-local-snapshot',
    games
  });
}

const listing = {
  title: 'Ordinary PS2 game',
  description: 'Completo com caixa e manual',
  platform: 'PS2',
  price: 10,
  currency: 'EUR',
  isBundle: false
};
const cexMatch = {
  boxId: '1',
  boxName: 'Ordinary PS2 game',
  sellPrice: 35,
  cashPrice: 8,
  exchangePrice: 12
};
const lookups = [{
  query: listing.title,
  platform: 'PS2',
  confidence: 'high',
  match: cexMatch
}];
const pricechartingCache = {
  [pricechartingCacheKey('PS2', cexMatch)]: {
    result: {
      title: 'Ordinary PS2 game',
      url: 'https://www.pricecharting.com/game/pal-playstation-2/ordinary-ps2-game',
      matchConfidence: 'high',
      looseUsd: 20,
      cibUsd: 30,
      newUsd: 40
    }
  }
};
const exactCatalog = localCatalog([{
  platform: 'PS2',
  region: 'PAL',
  title: 'Ordinary PS2 game',
  aliases: [],
  pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/ordinary-ps2-game',
  loose: 21,
  cib: 31,
  new: 41
}]);

const exactShadow = buildMarketplaceValuation({
  listing,
  lookups,
  pricechartingCache,
  fxRate: 1,
  localPricechartingCatalog: exactCatalog
});
assert.equal(exactShadow.pricecharting.selectedReferenceEur, 31, 'local PriceCharting result is authoritative after PR 5');
assert.equal(exactShadow.conservativeReferenceEur, 31, 'conservative valuation should use the lower local-first PriceCharting value');
assert.equal(exactShadow.pricecharting.references[0].source, 'local-pal-catalog');
assert.equal(exactShadow.pricechartingLocalShadow.mode, 'local-first-comparison');
assert.equal(exactShadow.pricechartingLocalShadow.catalogSource, 'pricecharting-pal-local-snapshot');
assert.equal(exactShadow.pricechartingLocalShadow.targetCount, 1);
assert.equal(exactShadow.pricechartingLocalShadow.matchedCount, 1);
assert.equal(exactShadow.pricechartingLocalShadow.usableCount, 1);
assert.equal(exactShadow.pricechartingLocalShadow.fullMatchCoverage, true);
assert.equal(exactShadow.pricechartingLocalShadow.fullPriceCoverage, true);
assert.equal(exactShadow.pricechartingLocalShadow.selectedReferenceEur, 31);
assert.equal(exactShadow.pricechartingLocalShadow.currentSelectedReferenceEur, 30, 'comparison keeps the previous remote/cache value visible');
assert.equal(exactShadow.pricechartingLocalShadow.differencePct, 3.33);
assert.equal(exactShadow.pricechartingLocalShadow.references[0].matchConfidence, 'high');
assert.equal(exactShadow.pricechartingLocalShadow.references[0].matchedBy, 'title');
assert.equal(exactShadow.pricechartingLocalShadow.references[0].identitySource, 'cex-high');

const aliasCatalog = localCatalog([{
  platform: 'PS2',
  region: 'PAL',
  title: 'Suikoden V',
  aliases: ['Suikoden 5'],
  pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/suikoden-v',
  loose: 50,
  cib: 80,
  new: 150
}]);
const aliasShadow = buildMarketplaceValuation({
  listing: { ...listing, title: 'Suikoden 5' },
  lookups: [{ query: 'Suikoden 5', platform: 'PS2', confidence: 'none', match: null }],
  pricechartingCache: {},
  fxRate: 1,
  localPricechartingCatalog: aliasCatalog
});
assert.equal(aliasShadow.pricecharting.selectedReferenceEur, 80, 'explicit local alias can fill the live PriceCharting field for the known condition');
assert.equal(aliasShadow.pricecharting.references[0].source, 'local-pal-catalog');
assert.equal(aliasShadow.conservativeReferenceEur, null, 'PriceCharting-only data still does not become a conservative deal reference without CeX coverage');
assert.equal(aliasShadow.pricechartingLocalShadow.matchedCount, 1);
assert.equal(aliasShadow.pricechartingLocalShadow.selectedReferenceEur, 80);
assert.equal(aliasShadow.pricechartingLocalShadow.references[0].localTitle, 'Suikoden V');
assert.equal(aliasShadow.pricechartingLocalShadow.references[0].matchConfidence, 'medium');
assert.equal(aliasShadow.pricechartingLocalShadow.references[0].matchedBy, 'alias');
assert.equal(aliasShadow.pricechartingLocalShadow.references[0].identitySource, 'marketplace-query');

const platformCatalog = localCatalog([
  {
    platform: 'PS2', region: 'PAL', title: 'Resident Evil 4', aliases: [],
    pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/resident-evil-4',
    loose: 20, cib: 30, new: 40
  },
  {
    platform: 'GameCube', region: 'PAL', title: 'Resident Evil 4', aliases: [],
    pricechartingUrl: 'https://www.pricecharting.com/game/pal-gamecube/resident-evil-4',
    loose: 35, cib: 45, new: 60
  }
]);
const gamecubeShadow = buildMarketplaceValuation({
  listing: { ...listing, title: 'Resident Evil 4', platform: 'GameCube' },
  lookups: [{ query: 'Resident Evil 4', platform: 'GameCube', confidence: 'none', match: null }],
  pricechartingCache: {},
  fxRate: 1,
  localPricechartingCatalog: platformCatalog
});
assert.equal(gamecubeShadow.pricechartingLocalShadow.references[0].platform, 'GameCube');
assert.equal(gamecubeShadow.pricechartingLocalShadow.selectedReferenceEur, 45, 'local lookup must never borrow the same title from another platform');
assert.equal(gamecubeShadow.pricecharting.selectedReferenceEur, 45);

const missShadow = buildMarketplaceValuation({
  listing: { ...listing, title: 'Definitely Not In Catalog' },
  lookups: [{ query: 'Definitely Not In Catalog', platform: 'PS2', confidence: 'none', match: null }],
  pricechartingCache: {},
  fxRate: 1,
  localPricechartingCatalog: exactCatalog
});
assert.equal(missShadow.pricechartingLocalShadow.matchedCount, 0);
assert.equal(missShadow.pricechartingLocalShadow.usableCount, 0);
assert.equal(missShadow.pricechartingLocalShadow.fullMatchCoverage, false);
assert.equal(missShadow.pricechartingLocalShadow.selectedReferenceEur, null);
assert.equal(missShadow.pricechartingLocalShadow.references[0].matchFound, false);
assert.equal(missShadow.pricecharting.selectedReferenceEur, null);

console.log('Marketplace local PriceCharting shadow/comparison tests passed.');