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
assert.equal(breadthSelection.selectionIndex, 84);
assert.equal(nextBreadthSelection.selectionIndex, 85, 'Main query rotation must advance on every run.');
assert.equal(depthSelection.selectionIndex, 87, 'Depth runs must not freeze the main rotation cursor.');
assert.ok(breadthSelection.selected.some((entry) => entry.query === 'zelda nes'), 'Zelda NES must always be selected.');
assert.ok(depthSelection.selected.some((entry) => entry.query === 'zelda nes'), 'Zelda NES must always be selected on depth runs.');
assert.ok(
  depthSelection.selected.filter((entry) => Number(entry.maxPages) > 1).length >= 2,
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
assert.ok(completeCycle >= 14 && completeCycle % 4 === 0, 'Production cycle must cover collection rotation and the four-run depth cadence.');
let depthRuns = 0;
let breadthRuns = 0;
const runsByQuery = new Map(configuredSearches.map((entry) => [entry.query, []]));
for (let rotationIndex = 0; rotationIndex < completeCycle; rotationIndex += 1) {
  const selection = selectRotatingQueries(configuredSearches, 6, rotationIndex);
  assert.ok(selection.selected.some((entry) => entry.query === 'zelda nes'));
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

// These are user-facing freshness guarantees. At the ~12-hour production cadence,
// a gap of 2 runs is ~24h, 4 is ~48h, 7 is ~3.5 days, and 14 is ~7 days.
assert.equal(maxCyclicGap('zelda nes'), 1, 'Zelda NES must be searched every production run.');
for (const query of ['ps1', 'ps2']) {
  assert.ok(maxCyclicGap(query) <= 2, `${query} base search must recur within two runs.`);
}
for (const query of ['zelda gamecube', 'zelda game boy', 'zelda gbc', 'zelda gba']) {
  assert.ok(maxCyclicGap(query) <= 4, `${query} must recur within four runs.`);
}
for (const query of ['gamecube', 'console gamecube', 'lote gamecube', 'lot gamecube']) {
  assert.ok(maxCyclicGap(query) <= 4, `${query} must recur within four runs.`);
}
for (const query of ['console ps2', 'lote ps1', 'lot ps1', 'lote ps2', 'lot ps2']) {
  assert.ok(maxCyclicGap(query) <= 7, `${query} must recur within seven runs.`);
}

const boundedPriorityQueries = new Set([
  'zelda nes', 'ps1', 'ps2',
  'zelda gamecube', 'zelda game boy', 'zelda gbc', 'zelda gba',
  'gamecube', 'console gamecube', 'lote gamecube', 'lot gamecube',
  'console ps2', 'lote ps1', 'lot ps1', 'lote ps2', 'lot ps2'
]);
for (const entry of configuredSearches.filter((entry) => !boundedPriorityQueries.has(entry.query))) {
  assert.ok(maxCyclicGap(entry.query) <= 14, `${entry.query} collection search must recur within fourteen runs.`);
}

const configuredQueries = config.queries.map((entry) => entry.query);
for (const requiredQuery of ['ps1', 'ps2', 'lote gamecube', 'lot gamecube', 'lote ps1', 'lot ps1', 'lote ps2', 'lot ps2']) {
  assert.ok(configuredQueries.includes(requiredQuery), `Missing targeted Vinted query: ${requiredQuery}`);
}
assert.ok(!configuredQueries.includes('lot jeux retro'));
assert.ok(!configuredQueries.includes('lote jogos'));

for (const entry of config.queries.filter((entry) => entry.name !== 'Magic Collection')) {
  assert.ok(
    Array.isArray(entry.catalogIds) && entry.catalogIds.length > 0,
    `Retro query must carry a Vinted catalog filter: ${entry.name} (${entry.query})`
  );
}

console.log('Vinted search pagination and revisit-latency policy regression tests passed.');
