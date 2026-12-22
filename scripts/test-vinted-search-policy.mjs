import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  effectivePageSize,
  normalizeCatalogIds,
  normalizedMaxPages,
  normalizedPaginationPriority,
  queryRotationCycleLength,
  selectRotatingQueries,
  shouldContinuePagination,
  validateRequestBudget
} from './vinted-search-policy.mjs';

assert.deepEqual(normalizeCatalogIds([3002, '3025', 3002, 'bad']), ['3002', '3025']);
assert.deepEqual(normalizeCatalogIds('3002,3025,3002'), ['3002', '3025']);


assert.equal(normalizedMaxPages(20, 1), 5);
assert.equal(normalizedMaxPages(0, 2), 1);
assert.equal(normalizedPaginationPriority('85'), 85);
assert.equal(normalizedPaginationPriority('bad'), 0);
assert.equal(effectivePageSize(100), 96);
assert.equal(effectivePageSize(96), 96);
assert.equal(effectivePageSize(50), 50);

assert.equal(validateRequestBudget(30, 6), 6);

assert.equal(
  shouldContinuePagination({ page: 1, maxPages: 3, itemCount: 96, perPage: 100, seenCount: 0, stopAfterSeen: 5 }),
  true
);
assert.equal(
  shouldContinuePagination({ page: 1, maxPages: 3, itemCount: 96, perPage: 100, seenCount: 5, stopAfterSeen: 5 }),
  false
);
assert.equal(
  shouldContinuePagination({ page: 1, maxPages: 3, itemCount: 95, perPage: 100, seenCount: 0, stopAfterSeen: 5 }),
  false
);
assert.equal(
  shouldContinuePagination({ page: 1, maxPages: 3, itemCount: 50, perPage: 50, seenCount: 0, stopAfterSeen: 5 }),
  true
);
assert.equal(
  shouldContinuePagination({ page: 1, maxPages: 3, itemCount: 72, perPage: 100, seenCount: 0, stopAfterSeen: 5 }),
  false
);
assert.equal(
  shouldContinuePagination({ page: 3, maxPages: 3, itemCount: 96, perPage: 100, seenCount: 0, stopAfterSeen: 5 }),
  false
);

const config = JSON.parse(await fs.readFile(new URL('../config/searches.json', import.meta.url), 'utf8'));
assert.equal(config.requestBudget, 6, 'Production Vinted search budget must remain six network attempts.');

const configuredSearches = config.queries.map((entry, index) => ({ ...entry, index }));
const breadthSelection = selectRotatingQueries(configuredSearches, 6, 84);
const nextBreadthSelection = selectRotatingQueries(configuredSearches, 6, 85);
const depthSelection = selectRotatingQueries(configuredSearches, 6, 87);
assert.deepEqual(breadthSelection, selectRotatingQueries(configuredSearches, 6, 84), 'Rotation must be deterministic.');
assert.deepEqual(depthSelection, selectRotatingQueries(configuredSearches, 6, 87), 'Depth rotation must be deterministic.');
assert.equal(breadthSelection.mode, 'breadth');
assert.equal(breadthSelection.pageOneBudget, 6);
assert.equal(breadthSelection.paginationReserveRequests, 0);
assert.equal(breadthSelection.selected.length, 6);
assert.equal(nextBreadthSelection.mode, 'breadth', 'Three of every four production runs should favor breadth.');
assert.equal(depthSelection.mode, 'depth');
assert.equal(depthSelection.pageOneBudget, 5);
assert.equal(depthSelection.paginationReserveRequests, 1, 'Depth runs must reserve only one of the six Search attempts for page 2+.');
assert.equal(depthSelection.selected.length, 5);
assert.ok(
  depthSelection.selected.filter((entry) => Number(entry.maxPages ?? config.defaultMaxPages) > 1).length >= 2,
  'Depth runs must retain multiple targets that can actually consume page 2+ requests.'
);

// Budgets below the production six-call plan keep all available requests on page one;
// pagination reservation must never unexpectedly shrink custom/smaller local runs.
const smallBudgetSelection = selectRotatingQueries(configuredSearches, 4, 87);
assert.equal(smallBudgetSelection.mode, 'breadth');
assert.equal(smallBudgetSelection.paginationReserveRequests, 0);
assert.equal(smallBudgetSelection.selected.length, 4);

const seenAcrossCycle = new Set();
const completeCycle = queryRotationCycleLength(configuredSearches);
assert.equal(completeCycle % 4, 0, 'Production cycle must respect the four-run depth cadence.');
let depthRuns = 0;
let breadthRuns = 0;
const runsByQuery = new Map(configuredSearches.map((entry) => [entry.query, []]));
for (let rotationIndex = 0; rotationIndex < completeCycle; rotationIndex += 1) {
  const selection = selectRotatingQueries(configuredSearches, 6, rotationIndex);
  if (selection.mode === 'depth') {
    depthRuns += 1;
    assert.equal(selection.paginationReserveRequests, 1);
  } else {
    breadthRuns += 1;
    assert.equal(selection.paginationReserveRequests, 0);
  }
  for (const entry of selection.selected) {
    seenAcrossCycle.add(entry.index);
    runsByQuery.get(entry.query)?.push(rotationIndex);
  }
}
assert.equal(depthRuns * 3, breadthRuns, 'Exactly one in four production runs should reserve a request for depth.');
assert.equal(seenAcrossCycle.size, configuredSearches.length, 'Every configured query must receive a turn despite pagination reservation.');

function maxCyclicGap(query) {
  const runs = runsByQuery.get(query) ?? [];
  assert.ok(runs.length > 0, `Query never selected in a full rotation cycle: ${query}`);
  const gaps = [];
  for (let index = 1; index < runs.length; index += 1) gaps.push(runs[index] - runs[index - 1]);
  gaps.push(runs[0] + completeCycle - runs.at(-1));
  return Math.max(...gaps);
}

// Owner decision (#42): no favourite console or franchise, so every search gets the same turn.
for (const { query } of configuredSearches) {
  assert.ok(maxCyclicGap(query) <= 3, `${query} must recur within three runs.`);
}
const turns = [...runsByQuery.values()].map((runs) => runs.length);
assert.equal(Math.min(...turns), Math.max(...turns), 'Every search must get the same number of turns in a full cycle.');
for (const { name, query } of config.queries) {
  assert.ok(!/zelda|\b(?:lot|lote|consola|console)\b/i.test(`${name} ${query}`), `Retired Vinted search is back: ${query}`);
}

for (const entry of config.queries) {
  assert.ok(
    Array.isArray(entry.catalogIds) && entry.catalogIds.length > 0,
    `Retro query must carry a Vinted catalog filter: ${entry.name} (${entry.query})`
  );
}

console.log('Vinted search pagination and revisit-latency policy regression tests passed.');
