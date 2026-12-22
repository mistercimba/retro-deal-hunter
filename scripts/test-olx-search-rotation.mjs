import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_OLX_SEARCH_QUERY_LIMIT, OLX_ALWAYS_ON_PRIORITY, OLX_SEARCH_ROTATION_INTERVAL_MS, selectOlxSearches } from './olx-search-rotation.mjs';

const config = JSON.parse(await readFile(new URL('../config/olx-searches.json', import.meta.url), 'utf8'));
const select = (slot) => selectOlxSearches(config.searches, { queryLimit: DEFAULT_OLX_SEARCH_QUERY_LIMIT, now: slot * OLX_SEARCH_ROTATION_INTERVAL_MS });
const first = select(0);
const second = select(1);
assert.equal(first.meta.alwaysOnPriority, OLX_ALWAYS_ON_PRIORITY);
assert.equal(first.meta.alwaysOnCount, 0, 'no search is always-on since Zelda, lots and consoles were retired (#42)');
assert.equal(first.meta.querySelectionLimit, 38, 'query coverage must leave HTTP capacity for pagination');
for (const result of [first, second]) assert.deepEqual(new Set(result.searches.map((search) => search.query)), new Set(config.searches.map((search) => search.query)),
  'every configured search fits in every Heavy');
for (const { label, query } of config.searches)
  assert.ok(!/zelda|\b(?:lote|consola)\b/i.test(`${label} ${query}`), `Retired OLX search is back: ${query}`);
assert.deepEqual(select(5), select(5), 'same slot/input must be deterministic');
const synthetic = [{ label: 'High', query: 'high', priority: 120 }, { label: 'Low', query: 'low-1', priority: 1 }, { label: 'Low', query: 'low-2', priority: 1 }, { label: 'Low', query: 'low-3', priority: 1 }];
assert.deepEqual(selectOlxSearches(synthetic, { queryLimit: 2, now: 0 }).searches.map((search) => search.query), ['high', 'low-1']);
assert.deepEqual(selectOlxSearches(synthetic, { queryLimit: 2, now: OLX_SEARCH_ROTATION_INTERVAL_MS }).searches.map((search) => search.query), ['high', 'low-2']);
assert.throws(() => selectOlxSearches([{ label: 'A', query: 'a', priority: 120 }], { queryLimit: 0 }), /cannot preserve/);
console.log('OLX deterministic search rotation tests passed.');
