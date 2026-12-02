import {
  fetchVintedCatalogDirect,
  fetchVintedItemDirect,
  openVintedDirectSession
} from './vinted-direct-browser.mjs';
import { normalizeVintedSearchItem } from './vinted-search-item.mjs';

const query = String(process.env.VINTED_DIRECT_PROBE_QUERY || 'zelda gamecube').trim();
const catalogIds = String(process.env.VINTED_DIRECT_PROBE_CATALOG_IDS || '3002')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const session = await openVintedDirectSession();
try {
  const catalog = await fetchVintedCatalogDirect({
    session,
    query,
    page: 1,
    catalogIds,
    order: 'newest_first',
    settleMs: Number(process.env.VINTED_DIRECT_PROBE_SETTLE_MS || 2000)
  });

  if (!catalog.items.length) throw new Error('Direct Vinted catalog probe returned no parseable items.');
  const normalized = catalog.items
    .slice(0, 10)
    .map((item, index) => normalizeVintedSearchItem(item, 'Direct production-like POC', index))
    .filter(Boolean);
  if (normalized.length === 0) throw new Error('Direct Vinted catalog rows did not fit the existing search normalizer.');

  const firstRaw = catalog.items[0];
  const first = normalized[0];
  if (!first.id || !first.url || !first.title || !first.price) {
    throw new Error('Direct Vinted catalog probe did not expose the minimum normalized listing contract.');
  }

  const detail = await fetchVintedItemDirect({
    session,
    url: first.url,
    settleMs: Number(process.env.VINTED_DIRECT_PROBE_SETTLE_MS || 2000)
  });
  if (!detail.item?.title) throw new Error('Direct Vinted detail probe did not expose a title.');

  console.log(JSON.stringify({
    ok: true,
    source: catalog.source,
    query,
    catalogIds,
    catalogUrl: catalog.url,
    catalog: {
      status: catalog.status,
      parsedItems: catalog.items.length,
      itemLinks: catalog.validation.itemLinkCount,
      htmlBytes: catalog.validation.bytes,
      normalizedSampleCount: normalized.length,
      sample: normalized.slice(0, 5).map((item) => ({
        id: item.id,
        title: item.title,
        price: item.price,
        currency: item.currency,
        condition: item.condition,
        url: item.url
      })),
      firstRawCondition: firstRaw.condition_title ?? null
    },
    detail: {
      status: detail.status,
      title: detail.item.title,
      hasDescription: Boolean(detail.item.description),
      photoCount: Array.isArray(detail.item.photos) ? detail.item.photos.length : 0,
      canonicalUrl: detail.item.url
    },
    scrappaCreditsUsed: 0
  }, null, 2));
} finally {
  await session.close();
}
