import fs from 'node:fs/promises';
import path from 'node:path';

const DATA = path.resolve('data');
const CATALOG_PATH = path.join(DATA, 'reference', 'cex-pt-catalog.json');
const STORE_DIR = path.join(DATA, 'cex-stores');
const INDEX_PATH = path.join(DATA, 'cex-store-index.json');
const UNIQUE_PATH = path.join(DATA, 'cex-single-store-stock.json');

const slug = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const compact = (game) => ({
  boxId: game.boxId,
  boxName: game.boxName,
  platform: game.platform,
  categoryName: game.categoryName ?? null,
  sellPrice: game.sellPrice,
  cashPrice: game.cashPrice ?? null,
  exchangePrice: game.exchangePrice ?? null,
  cexUrl: game.cexUrl
});

export function buildCexStoreStock(catalog) {
  if (!catalog || !Array.isArray(catalog.games) || !Number.isFinite(Date.parse(catalog.generatedAt))) {
    throw new Error('Invalid CeX local catalog.');
  }

  const byStore = new Map();
  const singleStore = [];

  for (const game of catalog.games) {
    if (game.online !== true || !Array.isArray(game.stores) || game.stores.length === 0) continue;
    const stores = [...new Set(game.stores.map((x) => String(x).trim()).filter(Boolean))].sort();
    const item = compact(game);
    if (stores.length === 1) singleStore.push({ ...item, store: stores[0] });
    for (const store of stores) {
      if (!byStore.has(store)) byStore.set(store, []);
      byStore.get(store).push(item);
    }
  }

  const sortItems = (items) => items.sort((a, b) => a.platform.localeCompare(b.platform)
    || a.boxName.localeCompare(b.boxName) || a.boxId.localeCompare(b.boxId));
  for (const items of byStore.values()) sortItems(items);
  sortItems(singleStore);

  const stores = [...byStore.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([store, items]) => ({
    store,
    slug: slug(store),
    onlineProductCount: items.length,
    file: `data/cex-stores/${slug(store)}.json`
  }));

  return {
    index: {
      version: 1,
      generatedAt: catalog.generatedAt,
      source: catalog.source ?? null,
      storeCount: stores.length,
      onlineProductsWithStore: new Set([...byStore.values()].flat().map((x) => `${x.platform}|${x.boxId}`)).size,
      singleStoreProductCount: singleStore.length,
      stores
    },
    singleStore: {
      version: 1,
      generatedAt: catalog.generatedAt,
      semantics: 'online products observed in exactly one CeX Portugal store; not a physical unit-count guarantee',
      itemCount: singleStore.length,
      items: singleStore
    },
    byStore
  };
}

export async function writeCexStoreStock(catalog, root = DATA) {
  const built = buildCexStoreStock(catalog);
  const dir = path.join(root, 'cex-stores');
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });

  await Promise.all([...built.byStore.entries()].map(async ([store, items]) => {
    const payload = {
      version: 1,
      generatedAt: catalog.generatedAt,
      store,
      itemCount: items.length,
      items
    };
    await fs.writeFile(path.join(dir, `${slug(store)}.json`), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  }));

  await fs.writeFile(path.join(root, 'cex-store-index.json'), `${JSON.stringify(built.index, null, 2)}\n`, 'utf8');
  await fs.writeFile(path.join(root, 'cex-single-store-stock.json'), `${JSON.stringify(built.singleStore, null, 2)}\n`, 'utf8');
  return built;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const catalog = JSON.parse(await fs.readFile(CATALOG_PATH, 'utf8'));
  const built = await writeCexStoreStock(catalog);
  console.log(`CeX store stock: ${built.index.storeCount} stores, ${built.index.singleStoreProductCount} single-store products.`);
}
