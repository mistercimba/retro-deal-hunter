import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildCexStoreStock, writeCexStoreStock } from './report-cex-store-stock.mjs';

const catalog = {
  generatedAt: '2026-10-02T21:27:41.221Z',
  source: 'cex-pt-live-catalog',
  games: [
    { boxId:'A', boxName:'Alpha', platform:'PS2', categoryName:'Playstation2 Jogos', sellPrice:10, cashPrice:2, exchangePrice:4, online:true, stores:['Centro Vasco Da Gama'], cexUrl:'https://pt.webuy.com/product-detail?id=A' },
    { boxId:'B', boxName:'Beta', platform:'GameCube', sellPrice:20, online:true, stores:['Centro Vasco Da Gama','Ubbo'], cexUrl:'https://pt.webuy.com/product-detail?id=B' },
    { boxId:'C', boxName:'Offline', platform:'PS1', sellPrice:5, online:false, stores:['Centro Vasco Da Gama'], cexUrl:'https://pt.webuy.com/product-detail?id=C' },
    { boxId:'D', boxName:'No Store', platform:'DS', sellPrice:6, online:true, stores:[], cexUrl:'https://pt.webuy.com/product-detail?id=D' }
  ]
};

const built = buildCexStoreStock(catalog);
assert.equal(built.index.storeCount, 2);
assert.equal(built.index.singleStoreProductCount, 1);
assert.equal(built.singleStore.items[0].boxId, 'A');
assert.equal(built.byStore.get('Centro Vasco Da Gama').length, 2);
assert.equal(built.byStore.get('Centro Vasco Da Gama').some((x) => x.boxId === 'C'), false);
assert.equal(built.index.stores.find((x) => x.store === 'Centro Vasco Da Gama').slug, 'centro-vasco-da-gama');

const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'cex-store-stock-'));
await writeCexStoreStock(catalog, tmp);
const vasco = JSON.parse(await fs.readFile(path.join(tmp, 'cex-stores', 'centro-vasco-da-gama.json'), 'utf8'));
const unique = JSON.parse(await fs.readFile(path.join(tmp, 'cex-single-store-stock.json'), 'utf8'));
assert.equal(vasco.itemCount, 2);
assert.equal(unique.itemCount, 1);
assert.match(unique.semantics, /not a physical unit-count guarantee/);
await fs.rm(tmp, { recursive:true, force:true });

assert.throws(() => buildCexStoreStock({ generatedAt:'bad', games:[] }), /Invalid CeX local catalog/);
console.log('CeX store-stock index tests passed.');
