import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { platformForCexGameCategory } from './cex-value-scout-filter.mjs';

// Existing persisted CeX response attests the real category. No live refresh.
const fixture = JSON.parse(await readFile(new URL('../test/fixtures/olx-wario-land-4-metadata-year.json', import.meta.url), 'utf8'));
const product = fixture.catalogProduct;
assert.equal(product.categoryName, 'GBA Jogos');
assert.equal(platformForCexGameCategory(product.categoryName), 'GBA');

// Load the actual catalog collector without the production script's top-level
// reads/writes. Imports stay real; only HTTP responses are simulated.
const source = await readFile(new URL('./cex-value-scout.mjs', import.meta.url), 'utf8');
const boundary = source.indexOf('\nconst previous = await readJson(OUT_JSON');
assert.ok(boundary > 0, 'production side-effect boundary must be explicit');
const collectorSource = source.slice(0, boundary).replace(/from '(\.\/[^']+)'/g, (_, relative) => `from '${new URL(relative, import.meta.url).href}'`);
const { cexCatalog } = await import(`data:text/javascript;base64,${Buffer.from(`${collectorSource}\nexport { cexCatalog };`).toString('base64')}`);
const originalFetch = globalThis.fetch;
try {
  for (const discovery of ['live-facet', 'fallback']) {
    const categories = [];
    let facetRequests = 0;
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'https://search.webuy.io/1/indexes/*/queries');
      const request = JSON.parse(options.body).requests[0];
      const params = new URLSearchParams(request.params);
      assert.equal(params.get('filters'), 'boxVisibilityOnWeb=1', 'reference visibility/stock policy is unchanged');
      let result;
      if (params.get('hitsPerPage') === '0') {
        facetRequests += 1;
        result = { facets: { categoryFriendlyName: discovery === 'live-facet'
          ? { 'GBA Jogos': 1, 'GameBoy Advance Jogos': 1, 'Game Boy Advance Jogos': 1, 'GBA Consolas': 1 } : {} } };
      } else {
        const category = JSON.parse(params.get('facetFilters'))[0][0].replace('categoryFriendlyName:', '');
        categories.push(category);
        assert.equal(params.get('page'), '0');
        const hits = platformForCexGameCategory(category) === 'GBA'
          ? [{ ...product, categoryFriendlyName: category, availability: [] }] : [];
        result = { hits, nbHits: hits.length, nbPages: hits.length ? 1 : 0 };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ results: [result] }) };
    };
    const catalog = await cexCatalog();
    assert.equal(catalog.categories.source, discovery);
    assert.equal(facetRequests, 1);
    assert.ok(categories.includes('GBA Jogos'), 'real alias is scanned in facet and fallback discovery');
    assert.ok(!categories.includes('GBA Consolas'), 'hardware stays excluded');
    assert.equal(catalog.complete, true);
    assert.deepEqual(catalog.errors, []);
    assert.equal(catalog.items.length, 1, 'same product reached through multiple GBA aliases is published once');
    assert.equal(catalog.items[0].boxId, product.boxId);
    assert.equal(catalog.items[0].platform, 'GBA');
    assert.equal(catalog.items[0].sellPrice, product.sellPrice);
    assert.equal(catalog.onlineItems.length, 0, 'out-of-stock references do not become scout opportunities');
  }
} finally {
  globalThis.fetch = originalFetch;
}
console.log('CeX real GBA category, facet/fallback collection and product deduplication tests passed.');
