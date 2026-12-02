import assert from 'node:assert/strict';

import {
  buildCexPtLocalCatalog,
  createCexPtLocalCatalogIndex,
  diffCexPtLocalCatalog
} from './cex-local-catalog.mjs';

const baseItems = [
  {
    boxId: 'B2',
    boxName: 'Zelda Game',
    platform: 'Switch',
    categoryName: 'Switch Jogos',
    sellPrice: 30,
    cashPrice: 12,
    exchangePrice: 18,
    online: true,
    availability: ['Disponível online'],
    stores: ['Lisboa']
  },
  {
    boxId: 'A1',
    boxName: 'Alpha Game',
    platform: 'PS2',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 10,
    cashPrice: 4,
    exchangePrice: 6,
    online: true,
    availability: ['Disponível online'],
    stores: []
  },
  {
    boxId: 'OFF',
    boxName: 'Offline Game',
    platform: 'PS2',
    sellPrice: 99,
    online: false
  }
];

const first = buildCexPtLocalCatalog({
  generatedAt: '2026-09-07T10:00:00.000Z',
  searchIndex: 'prod_cex_pt',
  categorySource: 'live-facet',
  pagesFetched: 3,
  categoryStats: [
    { platform: 'Switch', categoryFriendlyName: 'Switch Jogos', nbHits: 1 },
    { platform: 'PS2', categoryFriendlyName: 'Playstation2 Jogos', nbHits: 1 }
  ],
  items: baseItems
});

assert.equal(first.gameCount, 3, 'web-visible out-of-stock products must remain available as price references');
assert.deepEqual(first.games.map((game) => `${game.platform}|${game.boxId}`), ['PS2|A1', 'PS2|OFF', 'Switch|B2'],
  'catalog output should be deterministically sorted');
assert.equal(first.games.find((game) => game.boxId === 'OFF')?.online, false,
  'out-of-stock references must remain explicitly marked offline');
assert.equal(first.games[0].normalizedTitle, 'alpha game');
assert.equal(first.changes.addedOnlineCount, 2);
assert.equal(first.changes.removedOnlineCount, 0);
assert.equal(first.changes.changedProductCount, 3);

const second = buildCexPtLocalCatalog({
  generatedAt: '2026-09-07T11:00:00.000Z',
  searchIndex: 'prod_cex_pt',
  categorySource: 'live-facet',
  pagesFetched: 3,
  items: [
    {
      ...baseItems[0],
      sellPrice: 25,
      cashPrice: 14,
      exchangePrice: 20,
      stores: ['Porto']
    },
    {
      boxId: 'C3',
      boxName: 'New Game',
      platform: 'GameCube',
      sellPrice: 20,
      cashPrice: 8,
      exchangePrice: 12,
      online: true,
      availability: ['Disponível online'],
      stores: []
    }
  ]
}, { previousCatalog: first });

assert.deepEqual(second.changes, {
  previousGeneratedAt: '2026-09-07T10:00:00.000Z',
  addedOnlineCount: 1,
  removedOnlineCount: 1,
  sellPriceChangedCount: 1,
  cashPriceChangedCount: 1,
  voucherPriceChangedCount: 1,
  availabilityChangedCount: 1,
  changedProductCount: 4,
  addedOnlineKeys: ['GameCube|C3'],
  removedOnlineKeys: ['PS2|A1'],
  sellPriceChangedKeys: ['Switch|B2'],
  cashPriceChangedKeys: ['Switch|B2'],
  voucherPriceChangedKeys: ['Switch|B2'],
  availabilityChangedKeys: ['Switch|B2']
});

assert.deepEqual(diffCexPtLocalCatalog(first, second), second.changes);

const index = createCexPtLocalCatalogIndex(second);
assert.equal(index.gameCount, 2);
assert.equal(index.byBoxId.get('B2').sellPrice, 25);
assert.equal(index.byPlatform.get('Switch').length, 1);
assert.equal(index.byPlatform.get('GameCube').length, 1);

assert.throws(() => buildCexPtLocalCatalog({
  generatedAt: '2026-09-07T12:00:00.000Z',
  searchIndex: 'prod_cex_pt',
  items: [baseItems[0], { ...baseItems[0] }]
}), /Duplicate CeX local catalog product/);

assert.throws(() => buildCexPtLocalCatalog({
  generatedAt: '2026-09-07T12:00:00.000Z',
  searchIndex: 'prod_cex_pt',
  items: [{ ...baseItems[0], sellPrice: 0 }]
}), /Invalid CeX sell price/);

assert.throws(() => buildCexPtLocalCatalog({
  generatedAt: 'not-a-date',
  searchIndex: 'prod_cex_pt',
  items: []
}), /generatedAt/);

console.log('CeX Portugal local catalog and change-telemetry tests passed.');
await import('./test-cex-marketplace-local.mjs');
await import('./test-cex-local-cache-seed.mjs');
