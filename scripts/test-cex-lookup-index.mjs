import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildCexLookupIndex,
  cexLookupBucket,
  cexLookupPlatformSlug,
  findCexLookupMatches,
  writeCexLookupIndex
} from './cex-lookup-index.mjs';

const catalog = {
  version: 1,
  generatedAt: '2026-10-03T08:00:00.000Z',
  source: 'cex-pt-live-catalog',
  gameCount: 4,
  games: [
    {
      boxId: 'TOMBI',
      boxName: 'Tombi!',
      normalizedTitle: 'tombi',
      platform: 'PS1',
      sellPrice: 150,
      cashPrice: 60,
      exchangePrice: 90,
      online: false,
      stores: ['Ignored'],
      availability: ['Ignored'],
      cexUrl: 'https://pt.webuy.com/product-detail?id=TOMBI'
    },
    {
      boxId: 'TOMBI2',
      boxName: 'Tombi! 2, + Manual, Caixa',
      normalizedTitle: 'tombi 2 manual caixa',
      platform: 'PS1',
      sellPrice: 175,
      cashPrice: 70,
      exchangePrice: 100,
      online: true
    },
    {
      boxId: '123',
      boxName: '123 Game',
      normalizedTitle: '123 game',
      platform: 'PS1',
      sellPrice: 10,
      cashPrice: null,
      exchangePrice: null,
      online: true
    },
    {
      boxId: 'ZELDA',
      boxName: 'The Legend of Zelda',
      normalizedTitle: 'the legend of zelda',
      platform: 'NES',
      sellPrice: 45,
      cashPrice: 18,
      exchangePrice: 27,
      online: true
    }
  ]
};

assert.equal(cexLookupPlatformSlug('Game Boy Advance'), 'game-boy-advance');
assert.equal(cexLookupBucket('tombi'), 't');
assert.equal(cexLookupBucket('123 game'), '0-9');
assert.equal(cexLookupBucket(''), '_');

const built = buildCexLookupIndex(catalog);
assert.equal(built.manifest.productCount, 4);
assert.equal(built.manifest.platformCount, 2);
assert.equal(built.manifest.shardCount, 3);
assert.deepEqual([...built.shards.keys()], ['nes/t.json', 'ps1/0-9.json', 'ps1/t.json']);

const tombiShard = JSON.parse(built.shards.get('ps1/t.json'));
assert.equal(tombiShard.length, 2);
assert.deepEqual(Object.keys(tombiShard[0]), [
  'boxId', 'boxName', 'normalizedTitle', 'sellPrice', 'cashPrice',
  'exchangePrice', 'online', 'cexUrl'
]);
assert.equal('stores' in tombiShard[0], false);
assert.equal('availability' in tombiShard[0], false);
assert.equal(tombiShard[0].online, false);

const matches = findCexLookupMatches(tombiShard, 'Tombi');
assert.deepEqual(matches.map((item) => item.boxId), ['TOMBI', 'TOMBI2'],
  'exact normalized title must sort before longer variants');

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cex-lookup-'));
try {
  await fs.mkdir(path.join(dir, 'old'), { recursive: true });
  await fs.writeFile(path.join(dir, 'old', 'stale.json'), '[]\n', 'utf8');
  const manifest = await writeCexLookupIndex(catalog, dir);
  assert.equal(manifest.sourceCatalogGeneratedAt, catalog.generatedAt);
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'ps1', 't.json'), 'utf8')).length, 2);
  assert.equal(JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8')).productCount, 4);
  await assert.rejects(() => fs.access(path.join(dir, 'old', 'stale.json')));
} finally {
  await fs.rm(dir, { recursive: true, force: true });
}

assert.throws(() => buildCexLookupIndex({ version: 999, games: [] }), /Unsupported or invalid/);

console.log('CeX lightweight lookup index tests passed.');
