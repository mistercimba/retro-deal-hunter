import assert from 'node:assert/strict';

import {
  allowedCexGameCategories,
  fetchAllCexCategoryPages,
  isCompleteCexCatalogRefresh
} from './cex-value-scout-pagination.mjs';

const PAGE_LIMIT = 1000;
const pageSize = 100;

function makeItems(count, { price = (index) => index + 1 } = {}) {
  return Array.from({ length: count }, (_, index) => ({
    boxId: String(index + 1),
    sellPrice: price(index),
    boxName: `Game ${index + 1}`
  }));
}

function inPartition(item, partition) {
  if (!partition) return true;
  const value = Number(item?.[partition.attribute]);
  if (!Number.isFinite(value)) return false;
  if (partition.lowerExclusive !== null && partition.lowerExclusive !== undefined && !(value > partition.lowerExclusive)) return false;
  if (partition.upperInclusive !== null && partition.upperInclusive !== undefined && !(value <= partition.upperInclusive)) return false;
  return true;
}

function cappedAlgolia(items, { mutate, injectOverlap, size = pageSize } = {}) {
  let requests = 0;
  return {
    get requests() { return requests; },
    queryPage: async (page, partition) => {
      requests += 1;
      let filtered = items.filter((item) => inPartition(item, partition));
      if (typeof mutate === 'function') filtered = mutate({ filtered, page, partition, requests }) ?? filtered;
      const nbHits = filtered.length;
      const accessible = filtered.slice(0, PAGE_LIMIT);
      const start = page * size;
      let hits = accessible.slice(start, start + size);
      if (typeof injectOverlap === 'function') hits = injectOverlap({ hits, page, partition, filtered, requests }) ?? hits;
      return {
        hits,
        nbHits,
        nbPages: Math.min(Math.ceil(nbHits / size), Math.ceil(PAGE_LIMIT / size))
      };
    }
  };
}

assert.deepEqual(allowedCexGameCategories([
  'Playstation2 Jogos',
  'Playstation2 Comandos',
  'GameCube Jogos',
  'Playstation2 Jogos'
]), ['Playstation2 Jogos', 'GameCube Jogos']);

let disallowedQueries = 0;
const disallowed = await fetchAllCexCategoryPages({
  categoryFriendlyName: 'Playstation2 Comandos', hitsPerPage: 100,
  queryPage: async () => { disallowedQueries += 1; return { hits: [] }; }
});
assert.equal(disallowed.skipped, true);
assert.equal(disallowedQueries, 0, 'A disallowed category must not make pagination/partition requests.');

for (const count of [500, 1000]) {
  const api = cappedAlgolia(makeItems(count));
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage
  });
  assert.equal(result.complete, true, `${count} results should complete without partitioning`);
  assert.equal(result.uniqueHits, count);
  assert.equal(result.partitionCount, 0);
  assert.equal(result.partitionStrategy, 'normal-pagination');
}

{
  const api = cappedAlgolia(makeItems(1457, { price: (index) => Math.floor(index / 20) + 1 }));
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage
  });
  assert.equal(result.rootNbHits, 1457);
  assert.equal(result.uniqueHits, 1457);
  assert.equal(result.complete, true);
  assert.ok(result.partitionCount >= 2);
  assert.ok(result.partitionRequests > 0);
  assert.match(result.partitionStrategy, /^numeric-range:sellPrice$/);
}

{
  const api = cappedAlgolia(makeItems(3600, { price: (index) => Math.floor(index / 10) + 1 }));
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage
  });
  assert.equal(result.complete, true);
  assert.equal(result.uniqueHits, 3600);
  assert.ok(result.maxPartitionDepth >= 2, 'a large category should recursively split a child partition');
}

{
  const items = makeItems(1457, { price: (index) => Math.floor(index / 20) + 1 });
  let duplicated = false;
  const api = cappedAlgolia(items, {
    injectOverlap: ({ hits, page, partition }) => {
      if (!duplicated && partition && page === 0 && hits.length) {
        duplicated = true;
        return [...hits, hits[0]];
      }
      return hits;
    }
  });
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage
  });
  assert.equal(result.complete, true, 'raw duplicate hits should not defeat identity-based completeness');
  assert.equal(result.uniqueHits, 1457);
  assert.ok(result.fetchedHits > result.uniqueHits);
  assert.ok(result.duplicateHits > 0);
}

{
  const api = cappedAlgolia(makeItems(1457, { price: () => 10 }));
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage
  });
  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, 'partition-zero-progress');
}

{
  const api = cappedAlgolia(makeItems(3600, { price: (index) => Math.floor(index / 10) + 1 }));
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage,
    maxPartitionDepth: 1
  });
  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, 'max-depth-exceeded');
}

{
  const api = cappedAlgolia(makeItems(1457, { price: (index) => Math.floor(index / 20) + 1 }));
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage,
    maxRequests: 2
  });
  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, 'max-requests-exceeded');
}

{
  const api = cappedAlgolia(makeItems(3600, { price: (index) => Math.floor(index / 10) + 1 }));
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage,
    maxPartitions: 2
  });
  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, 'max-partitions-exceeded');
}

{
  const api = cappedAlgolia(makeItems(1457, { price: (index) => Math.floor(index / 20) + 1 }), {
    mutate: ({ filtered, partition }) => partition?.lowerExclusive !== null && partition?.lowerExclusive !== undefined
      ? filtered.slice(0, Math.max(0, filtered.length - 1))
      : filtered
  });
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: pageSize, queryPage: api.queryPage
  });
  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, 'index-mutated-during-scan');
}

{
  // Production page size since the 16/12 rate limit: a full scan must stay at a few requests per category.
  const api = cappedAlgolia(makeItems(2158, { price: (index) => Math.floor(index / 20) + 1 }), { size: 1000 });
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: 1000, queryPage: api.queryPage
  });
  assert.equal(result.complete, true);
  assert.equal(result.uniqueHits, 2158);
  assert.ok(api.requests <= 7, `expected at most 7 requests, got ${api.requests}`);
}

{
  let calls = 0;
  const result = await fetchAllCexCategoryPages({
    categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: 1000,
    queryPage: async () => { calls += 1; throw Object.assign(new Error('CeX HTTP 429'), { code: 'rate-limited' }); }
  });
  assert.equal(result.complete, false);
  assert.equal(result.incompleteReason, 'rate-limited');
  assert.equal(calls, 1);
}

const goodApi = cappedAlgolia(makeItems(30));
const good = await fetchAllCexCategoryPages({
  categoryFriendlyName: 'Playstation2 Jogos', hitsPerPage: 100, queryPage: goodApi.queryPage
});
assert.equal(isCompleteCexCatalogRefresh([good], []), true);
assert.equal(isCompleteCexCatalogRefresh([good], [{ error: 'network' }]), false,
  'An incomplete/error refresh must not be eligible to replace the previous catalog.');

console.log('CeX Value Scout partitioned pagination/completeness tests passed.');
await import('./test-cex-marketplace-reality-markdown.mjs');
