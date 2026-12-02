import assert from 'node:assert/strict';
import { slimCex, slug, splitCatalogs } from './split-reference-catalogs.mjs';

const pc = { version: 1, source: 'pricecharting-pal-local-snapshot', region: 'PAL', currency: 'USD', generatedAt: '2026-12-01T00:00:00Z', validation: { big: true },
  games: [{ platform: 'NES', title: 'Zelda', loose: 10 }, { platform: 'Game Boy', title: 'Tetris', loose: 5 }, { platform: 'NES', title: 'Metroid', loose: 12 }] };
const cex = { version: 1, source: 'cex-pt-live-catalog', generatedAt: '2026-12-01T00:00:00Z', categoryStats: [1, 2, 3],
  games: [{ boxId: '5050740024489', boxName: 'Game A', platform: 'DS', productKind: 'game', sellPrice: 10, cashPrice: 4, extra: 'drop me', variantSignals: { packaging: 'boxed', edition: { flags: { platinum: false }, isStandard: true } } },
    { boxId: 'SNES123', boxName: 'Game B', platform: 'SNES', productKind: 'game' }] };

const files = splitCatalogs(pc, cex);
assert.equal(slug('Game Boy'), 'game-boy');
assert.deepEqual([...files.keys()].sort(), ['cex-barcodes.json', 'cex/ds.json', 'cex/snes.json', 'manifest.json', 'pricecharting/game-boy.json', 'pricecharting/nes.json']);
const nes = JSON.parse(files.get('pricecharting/nes.json'));
assert.deepEqual(nes.games.map((g) => g.title), ['Zelda', 'Metroid'], 'catalog order kept per console');
assert.equal(nes.source, 'pricecharting-pal-local-snapshot'); assert.equal(nes.validation, undefined, 'only the header the app validates');
const ds = JSON.parse(files.get('cex/ds.json'));
assert.equal(ds.games[0].extra, undefined, 'CeX rows keep only the fields the app reads');
assert.deepEqual(slimCex(cex.games[0]).variantSignals, { packaging: 'boxed', edition: { flags: { platinum: false }, isStandard: true } });
const barcodes = JSON.parse(files.get('cex-barcodes.json')).barcodes;
assert.deepEqual(barcodes, { '5050740024489': [['Game A', 'DS', 'game']] }, 'only numeric retail barcodes are indexed');
const manifest = JSON.parse(files.get('manifest.json'));
assert.equal(manifest.pricecharting.platforms.NES.count, 2);
assert.equal(manifest.pricecharting.platforms.NES.path, 'pricecharting/nes.json');
assert.match(manifest.cex.platforms.DS.sha256, /^[0-9a-f]{64}$/);
assert.deepEqual(splitCatalogs(pc, cex), files, 'deterministic');
assert.deepEqual([...splitCatalogs(null, null).keys()], ['manifest.json'], 'missing inputs never invent files');
console.log('Split reference catalog tests passed.');
