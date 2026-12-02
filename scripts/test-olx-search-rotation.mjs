import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DEFAULT_OLX_SEARCH_QUERY_LIMIT, OLX_ALWAYS_ON_PRIORITY, OLX_SEARCH_ROTATION_INTERVAL_MS, selectOlxSearches } from './olx-search-rotation.mjs';

const config = JSON.parse(await readFile(new URL('../config/olx-searches.json', import.meta.url), 'utf8'));
const select = (slot) => selectOlxSearches(config.searches, { queryLimit: DEFAULT_OLX_SEARCH_QUERY_LIMIT, now: slot * OLX_SEARCH_ROTATION_INTERVAL_MS });
const first = select(0);
const second = select(1);
assert.equal(first.meta.alwaysOnPriority, OLX_ALWAYS_ON_PRIORITY);
assert.equal(first.meta.alwaysOnCount, 19, 'current strategic config must remain always-on (Magic searches removed 02/12)');
assert.equal(first.meta.secondaryEligibleCount, 40, 'current lower-priority discovery must stay in the rotating pool');
assert.equal(first.meta.querySelectionLimit, 38, 'query coverage must leave HTTP capacity for pagination');
assert.equal(first.meta.selectedCount, 38, 'selection must respect the query-selection limit');
assert.equal(first.meta.rotatingCount, 19, 'remaining query capacity must be rotating secondary discovery');
for (const result of [first, second]) assert.equal(result.searches.filter((search) => search.priority >= OLX_ALWAYS_ON_PRIORITY).length, 19,
  'every strategic search must run every Heavy');
assert.notDeepEqual(first.searches.map((search) => search.query), second.searches.map((search) => search.query),
  'secondary discovery must rotate rather than always selecting the same first N queries');
const third = select(2);
const selectedSecondary = new Set([first, second, third].flatMap((result) => result.searches.filter((search) => search.priority < OLX_ALWAYS_ON_PRIORITY).map((search) => search.query)));
assert.deepEqual(selectedSecondary, new Set(config.searches.filter((search) => search.priority < OLX_ALWAYS_ON_PRIORITY).map((search) => search.query)),
  'all current secondary searches must receive first-page coverage within three Heavy cycles');
assert.equal(first.meta.rotationCycles, 3, 'the current 40-secondary pool must have a finite three-cycle coverage bound');
assert.deepEqual(select(5), select(5), 'same slot/input must be deterministic');
const synthetic = [{ label: 'High', query: 'high', priority: 120 }, { label: 'Low', query: 'low-1', priority: 1 }, { label: 'Low', query: 'low-2', priority: 1 }, { label: 'Low', query: 'low-3', priority: 1 }];
assert.deepEqual(selectOlxSearches(synthetic, { queryLimit: 2, now: 0 }).searches.map((search) => search.query), ['high', 'low-1']);
assert.deepEqual(selectOlxSearches(synthetic, { queryLimit: 2, now: OLX_SEARCH_ROTATION_INTERVAL_MS }).searches.map((search) => search.query), ['high', 'low-2']);
assert.throws(() => selectOlxSearches([{ label: 'A', query: 'a', priority: 120 }], { queryLimit: 0 }), /cannot preserve/);
console.log('OLX deterministic search rotation tests passed.');
