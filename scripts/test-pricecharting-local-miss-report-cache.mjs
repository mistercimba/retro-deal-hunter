import assert from 'node:assert/strict';

import {
  buildPricechartingLocalMissReportFingerprint,
  canReusePricechartingLocalMissReport,
  cexCatalogIdentityRows
} from './pricecharting-local-miss-report-cache.mjs';

const games = [
  { boxId: '2', platform: 'PS2', boxName: 'Game B', sellPrice: 10, cashPrice: 2, outOfStock: false },
  { boxId: '1', platform: 'GameCube', boxName: 'Game A', sellPrice: 20, cashPrice: 5, outOfStock: false }
];
const semanticallySameGames = [
  { boxId: '1', platform: 'GameCube', boxName: 'Game A', sellPrice: 99, cashPrice: 50, outOfStock: true },
  { boxId: '2', platform: 'PS2', boxName: 'Game B', sellPrice: 1, cashPrice: 0, outOfStock: true }
];
const pricechartingCatalogText = '{"version":1,"games":[{"platform":"PS2","title":"Game B"}]}';
const supplementText = '{"version":1,"games":[]}';
const matcherVersion = 'pc-local-7';
const cleanupVersion = 'cex-cleanup-2';

assert.deepEqual(
  cexCatalogIdentityRows(games),
  [
    ['1', 'GameCube', 'Game A'],
    ['2', 'PS2', 'Game B']
  ],
  'CeX identity rows must be deterministic and independent of source ordering'
);

const fingerprint = buildPricechartingLocalMissReportFingerprint({
  games,
  pricechartingCatalogText,
  pricechartingSupplementText: supplementText,
  matcherVersion,
  cleanupVersion
});
const sameFingerprint = buildPricechartingLocalMissReportFingerprint({
  games: semanticallySameGames,
  pricechartingCatalogText,
  pricechartingSupplementText: supplementText,
  matcherVersion,
  cleanupVersion
});
assert.equal(
  sameFingerprint,
  fingerprint,
  'price, cash, stock, and source ordering changes must not invalidate an identity-only local-match report'
);

for (const changedGames of [
  [{ ...games[0], boxId: '3' }, games[1]],
  [{ ...games[0], boxName: 'Game B Special Edition' }, games[1]],
  [{ ...games[0], platform: 'PS1' }, games[1]]
]) {
  assert.notEqual(
    buildPricechartingLocalMissReportFingerprint({
      games: changedGames,
      pricechartingCatalogText,
      pricechartingSupplementText: supplementText,
      matcherVersion,
      cleanupVersion
    }),
    fingerprint,
    'CeX identity changes must invalidate the local miss report'
  );
}

assert.notEqual(
  buildPricechartingLocalMissReportFingerprint({
    games,
    pricechartingCatalogText: `${pricechartingCatalogText}\n`,
    pricechartingSupplementText: supplementText,
    matcherVersion,
    cleanupVersion
  }),
  fingerprint,
  'any PriceCharting main-catalog change must invalidate the report'
);
assert.notEqual(
  buildPricechartingLocalMissReportFingerprint({
    games,
    pricechartingCatalogText,
    pricechartingSupplementText: '{"version":1,"games":[{"platform":"PS2","title":"Extra"}]}',
    matcherVersion,
    cleanupVersion
  }),
  fingerprint,
  'any PriceCharting supplement change must invalidate the report'
);
assert.notEqual(
  buildPricechartingLocalMissReportFingerprint({
    games,
    pricechartingCatalogText,
    pricechartingSupplementText: supplementText,
    matcherVersion: 'pc-local-8',
    cleanupVersion
  }),
  fingerprint,
  'local matcher policy changes must invalidate the measured miss report even when catalogs are unchanged'
);
assert.notEqual(
  buildPricechartingLocalMissReportFingerprint({
    games,
    pricechartingCatalogText,
    pricechartingSupplementText: supplementText,
    matcherVersion,
    cleanupVersion: 'cex-cleanup-3'
  }),
  fingerprint,
  'CeX title-cleanup policy changes must invalidate the measured miss report even when catalogs are unchanged'
);

assert.equal(
  canReusePricechartingLocalMissReport({ version: 2, meta: { inputFingerprint: fingerprint } }, fingerprint),
  true,
  'version 2 reports with the exact semantic fingerprint may be reused'
);
assert.equal(
  canReusePricechartingLocalMissReport({ version: 2, meta: { inputFingerprint: 'different' } }, fingerprint),
  false,
  'mismatched fingerprints must fail closed and recompute'
);
assert.equal(
  canReusePricechartingLocalMissReport({ version: 2, meta: {} }, fingerprint),
  false,
  'legacy reports without a fingerprint must recompute once'
);
assert.equal(
  canReusePricechartingLocalMissReport(null, fingerprint),
  false,
  'missing reports must recompute'
);

console.log('PriceCharting local miss report semantic cache tests passed.');
