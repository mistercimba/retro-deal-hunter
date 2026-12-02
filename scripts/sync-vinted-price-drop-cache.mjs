import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson } from './atomic-write.mjs';

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

export async function syncVintedPriceDropCache(options = {}) {
  const dataDir = options.dataDir ?? path.resolve('data');
  const dropsPath = path.join(dataDir, 'vinted-price-drops.json');
  const cachePath = path.join(dataDir, 'detail-cache.json');
  const dropsPayload = await readJson(dropsPath, { items: [] });
  const cache = await readJson(cachePath, null);

  if (!cache?.items || typeof cache.items !== 'object') {
    console.log('Vinted price-drop cache sync: no detail cache to update.');
    return { updatedCount: 0, cache };
  }

  const detectedAt = dropsPayload?.meta?.generatedAt ?? new Date().toISOString();
  let updatedCount = 0;
  for (const item of Array.isArray(dropsPayload.items) ? dropsPayload.items : []) {
    if (item?.marketplaceEvent?.type !== 'PRICE_DROP' || item?.id == null) continue;
    const key = String(item.id);
    const cached = cache.items[key];
    if (!cached) continue;

    cache.items[key] = {
      ...cached,
      price: item.marketplaceEvent.currentPrice,
      currency: item.currency ?? cached.currency ?? null,
      marketplacePriceSyncedAt: detectedAt
    };
    updatedCount += 1;
  }

  if (updatedCount > 0) {
    await (options.atomicWriteJson ?? atomicWriteJson)(cachePath, cache, options.writeOptions);
  }

  console.log(`Vinted price-drop cache sync: ${updatedCount} cached price(s) updated without extra detail requests.`);
  return { updatedCount, cache };
}

const entry = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (entry === import.meta.url) {
  syncVintedPriceDropCache().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
