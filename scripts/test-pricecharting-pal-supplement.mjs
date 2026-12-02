import assert from 'node:assert/strict';

import { buildPricechartingLocalCatalogIndex, lookupPricechartingLocal } from './pricecharting-local-catalog.mjs';
import { mergePricechartingPalSupplement } from './pricecharting-pal-supplement.mjs';

const main = {
  version: 1,
  generatedAt: '2026-09-01T00:00:00.000Z',
  source: 'pricecharting-pal-local-snapshot',
  region: 'PAL',
  currency: 'USD',
  games: [
    {
      platform: 'PS2', region: 'PAL', title: 'Base Game', normalizedTitle: 'base game',
      aliases: ['Base'], pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/base-game',
      loose: 10, cib: null, new: null, scrapedAt: '2026-09-01T00:00:00.000Z'
    },
    {
      platform: 'PS2', region: 'PAL', title: 'Existing Price', normalizedTitle: 'existing price',
      aliases: [], pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/existing-price',
      loose: 20, cib: 25, new: 40, scrapedAt: '2026-09-01T00:00:00.000Z'
    }
  ]
};

const supplement = {
  version: 1,
  generatedAt: '2026-09-07T10:00:00.000Z',
  source: 'pricecharting-pal-supplement',
  region: 'PAL',
  currency: 'USD',
  games: [
    {
      platform: 'PS2', region: 'PAL', title: 'Base Game', aliases: ['Base Game PAL'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/base-game',
      loose: 99, cib: 15, new: null, fetchedAt: '2026-09-07T10:00:00.000Z',
      provenance: 'targeted-live-refresh'
    },
    {
      platform: 'GameCube', region: 'PAL', title: 'New Local Product', aliases: ['New Product'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-gamecube/new-local-product',
      loose: 30, cib: 45, new: 80, fetchedAt: '2026-09-07T10:00:00.000Z',
      provenance: 'targeted-live-refresh'
    }
  ]
};

const merged = mergePricechartingPalSupplement(main, supplement);
assert.equal(merged.games.length, 3);
assert.equal(merged.supplement.addedGameCount, 1);
assert.equal(merged.supplement.mergedMainGameCount, 1);
assert.equal(merged.supplement.addedAliasCount, 1);
assert.equal(merged.supplement.filledPriceCount, 1);

const base = merged.games.find((game) => game.title === 'Base Game');
assert.equal(base.loose, 10, 'supplement must never overwrite an existing validated main price');
assert.equal(base.cib, 15, 'supplement may fill a missing main price');
assert.equal(base.new, null);
assert.ok(base.aliases.includes('Base Game PAL'));
assert.equal(base.supplementProvenance, 'targeted-live-refresh');

const index = buildPricechartingLocalCatalogIndex(merged);
assert.equal(lookupPricechartingLocal({ platform: 'PS2', title: 'Base Game PAL' }, index)?.title, 'Base Game');
assert.equal(lookupPricechartingLocal({ platform: 'GameCube', title: 'New Product' }, index)?.title, 'New Local Product');
assert.equal(index.supplement?.addedGameCount, 1);

assert.throws(() => mergePricechartingPalSupplement(main, {
  ...supplement,
  games: [{
    platform: 'PS2', region: 'PAL', title: 'Base Game', aliases: [],
    pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/base-game-special-edition',
    loose: 10, cib: 20, new: 30, fetchedAt: '2026-09-07T10:00:00.000Z'
  }]
}), /title collision with different URL/, 'same title with a different product URL must fail closed');

assert.throws(() => mergePricechartingPalSupplement(main, {
  ...supplement,
  games: [{
    platform: 'GameCube', region: 'PAL', title: 'Another Game', aliases: ['New Product'],
    pricechartingUrl: 'https://www.pricecharting.com/game/pal-gamecube/another-game',
    loose: 10, cib: 20, new: 30, fetchedAt: '2026-09-07T10:00:00.000Z'
  }, {
    platform: 'GameCube', region: 'PAL', title: 'New Local Product', aliases: ['New Product'],
    pricechartingUrl: 'https://www.pricecharting.com/game/pal-gamecube/new-local-product',
    loose: 30, cib: 45, new: 80, fetchedAt: '2026-09-07T10:00:00.000Z'
  }]
}), /lookup collision/, 'supplement aliases must not collide with another supplement product');

assert.throws(() => mergePricechartingPalSupplement(main, {
  ...supplement,
  games: [{
    platform: 'PS2', region: 'PAL', title: 'Alias Collision', aliases: ['Existing Price'],
    pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/alias-collision',
    loose: 10, cib: 20, new: 30, fetchedAt: '2026-09-07T10:00:00.000Z'
  }]
}), /lookup collision/, 'supplement must not steal a main-catalog lookup key');

assert.throws(() => mergePricechartingPalSupplement(main, {
  ...supplement,
  games: [{
    platform: 'PS2', region: 'PAL', title: 'Wrong Region URL', aliases: [],
    pricechartingUrl: 'https://www.pricecharting.com/game/playstation-2/wrong-region-url',
    loose: 10, cib: 20, new: 30, fetchedAt: '2026-09-07T10:00:00.000Z'
  }]
}), /Wrong PAL supplement URL/);

console.log('PriceCharting PAL supplement merge safety tests passed.');
