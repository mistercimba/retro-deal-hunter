import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { syncVintedPriceDropCache } from './sync-vinted-price-drop-cache.mjs';

const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vinted-drop-cache-'));
await fs.writeFile(path.join(dataDir, 'vinted-price-drops.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T17:00:00Z' },
  items: [{
    id: 'v1',
    title: 'Dino Crisis PS1',
    price: '25',
    currency: 'EUR',
    marketplaceEvent: {
      type: 'PRICE_DROP',
      previousPrice: 80,
      currentPrice: 25,
      dropAmount: 55,
      dropPercent: 68.8
    }
  }]
}));
await fs.writeFile(path.join(dataDir, 'detail-cache.json'), JSON.stringify({
  version: 1,
  items: {
    v1: { id: 'v1', title: 'Dino Crisis PS1', price: '80', currency: 'EUR', description: 'Cached detail' },
    v2: { id: 'v2', title: 'Other', price: '40', currency: 'EUR' }
  }
}));

const result = await syncVintedPriceDropCache({ dataDir });
assert.equal(result.updatedCount, 1);
assert.equal(result.cache.items.v1.price, 25);
assert.equal(typeof result.cache.items.v1.price, 'number');
assert.equal(result.cache.items.v1.currency, 'EUR');
assert.equal(result.cache.items.v1.description, 'Cached detail');
assert.equal(result.cache.items.v1.marketplacePriceSyncedAt, '2026-08-21T17:00:00Z');
assert.equal(result.cache.items.v2.price, '40');

const persisted = JSON.parse(await fs.readFile(path.join(dataDir, 'detail-cache.json'), 'utf8'));
assert.equal(persisted.items.v1.price, 25);
assert.equal(typeof persisted.items.v1.price, 'number');

await fs.rm(dataDir, { recursive: true, force: true });
console.log('Vinted price-drop cache sync regression tests passed.');
