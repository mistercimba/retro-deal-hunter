import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildPricechartingPalSearchShards,
  SEARCH_INDEX_PREFIX,
  writePricechartingPalSearchIndex
} from './build-pricecharting-pal-search-index.mjs';

const games = [
  {
    platform: 'PS2',
    title: 'Sly 3',
    loose: 28.48,
    cib: 46.98,
    new: 89.99
  },
  {
    platform: 'GameCube',
    title: 'Resident Evil 4',
    loose: 12,
    cib: 20.5,
    new: null
  },
  ...Array.from({ length: 30 }, (_, index) => ({
    platform: 'PS2',
    title: `Fixture Game ${String(index + 1).padStart(2, '0')} ${'x'.repeat(60)}`,
    loose: index + 1,
    cib: index + 2,
    new: index + 3
  }))
];

const catalog = {
  version: 1,
  generatedAt: '2026-09-05T09:00:00Z',
  source: 'pricecharting-pal-local-snapshot',
  region: 'PAL',
  currency: 'USD',
  games
};

const shards = buildPricechartingPalSearchShards(catalog, { maxShardBytes: 1024 });
assert.ok(shards.length >= 3, 'small shard budget should split the fixture into multiple files');
assert.ok(shards.every((shard) => shard.filename.startsWith(SEARCH_INDEX_PREFIX)));
assert.ok(shards.every((shard) => shard.filename.endsWith('.txt')));
assert.ok(shards.some((shard) => shard.content.includes('PS2\tSly 3\t28.48\t46.98\t89.99')));
assert.ok(shards.some((shard) => shard.content.includes('GameCube\tResident Evil 4\t12.00\t20.50\t')));
assert.equal(shards.reduce((total, shard) => total + shard.rowCount, 0), games.length);
assert.ok(shards.every((shard) => Buffer.byteLength(shard.content, 'utf8') <= 1024));

assert.throws(
  () => buildPricechartingPalSearchShards({ ...catalog, region: 'NTSC' }),
  /Expected PAL catalog/,
  'non-PAL catalogs must fail closed'
);

{
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'pc-pal-search-'));
  const catalogPath = path.join(temp, 'catalog.json');
  const stalePath = path.join(temp, `${SEARCH_INDEX_PREFIX}stale-99.txt`);
  await fs.writeFile(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  await fs.writeFile(stalePath, 'stale\n', 'utf8');

  const result = await writePricechartingPalSearchIndex({
    catalogPath,
    outputDir: temp,
    maxShardBytes: 1024
  });

  assert.equal(result.gameCount, games.length);
  assert.equal(result.shardCount, shards.length);
  await assert.rejects(fs.access(stalePath), /ENOENT/, 'stale shards should be removed');
  for (const filename of result.files) {
    const content = await fs.readFile(path.join(temp, filename), 'utf8');
    assert.ok(content.startsWith('# PriceCharting PAL search index'));
  }

  await fs.rm(temp, { recursive: true, force: true });
}

console.log('PriceCharting PAL search index tests passed.');
