const VINTED_EFFECTIVE_MAX_PAGE_SIZE = 96;
const VINTED_DEPTH_RESERVE_REQUESTS = 1;
const VINTED_DEPTH_INTERVAL = 4;

function positiveInt(value, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const number = Number(value);
  if (!Number.isInteger(number)) return fallback;
  return Math.min(Math.max(number, min), max);
}

export function normalizeCatalogIds(value) {
  const raw = Array.isArray(value) ? value : value == null ? [] : String(value).split(',');
  return [...new Set(
    raw
      .map((item) => String(item).trim())
      .filter((item) => /^\d+$/.test(item))
  )];
}


export function normalizedMaxPages(value, fallback = 1) {
  return positiveInt(value, positiveInt(fallback, 1, { min: 1, max: 5 }), { min: 1, max: 5 });
}

export function normalizedPaginationPriority(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

export function effectivePageSize(perPage) {
  const requested = positiveInt(perPage, 100, { min: 1, max: 100 });
  return Math.min(requested, VINTED_EFFECTIVE_MAX_PAGE_SIZE);
}

export function validateRequestBudget(queryCount, requestBudget) {
  const count = positiveInt(queryCount, 0, { min: 0 });
  const budget = positiveInt(requestBudget, count, { min: 1, max: 500 });
  return budget;
}


const ROTATION_QUOTAS = {
  priority: 1,
  gamecube: 1,
  coreDeals: 1,
  secondaryDeals: 1,
  collection: 1
};

function rotationTier(search) {
  const query = String(search?.query ?? '').trim().toLowerCase();
  const text = `${search?.name ?? ''} ${query}`.toLowerCase();
  if (/zelda\s+nes/.test(text)) return 'always';
  if (text.includes('zelda')) return 'priority';
  if (text.includes('gamecube')) return 'gamecube';
  if (/^ps[12]$/.test(query)) return 'coreDeals';
  if (/\bps[12]\b|\b(lot|lote)\b/.test(text)) return 'secondaryDeals';
  return 'collection';
}

function rotate(pool, count, rotationIndex) {
  if (pool.length === 0 || count === 0) return [];
  const start = (rotationIndex * count) % pool.length;
  return Array.from({ length: Math.min(count, pool.length) }, (_, offset) => pool[(start + offset) % pool.length]);
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

function lcm(a, b) {
  return a === 0 || b === 0 ? Math.max(a, b) : (a / gcd(a, b)) * b;
}

function breadthSelectionIndex(index) {
  // Depth runs do not consume the secondary-deal cursor. This prevents a query
  // from silently losing its turn just because that run reserved one request for page 2+.
  return index - Math.floor((index + 1) / VINTED_DEPTH_INTERVAL);
}

export function queryRotationCycleLength(searches) {
  const sizes = { priority: 0, gamecube: 0, coreDeals: 0, secondaryDeals: 0, collection: 0 };
  for (const search of searches) {
    const tier = rotationTier(search);
    if (tier in sizes) sizes[tier] += 1;
  }

  let cycle = VINTED_DEPTH_INTERVAL;
  for (const tier of ['priority', 'gamecube', 'coreDeals', 'collection']) {
    const size = sizes[tier];
    if (size === 0) continue;
    const quota = Math.min(ROTATION_QUOTAS[tier], size);
    cycle = lcm(cycle, size / gcd(size, quota));
  }

  const secondarySize = sizes.secondaryDeals;
  if (secondarySize > 0) {
    const breadthRunsPerInterval = VINTED_DEPTH_INTERVAL - 1;
    const quota = Math.min(ROTATION_QUOTAS.secondaryDeals, secondarySize);
    const intervals = secondarySize / gcd(secondarySize, breadthRunsPerInterval * quota);
    cycle = lcm(cycle, VINTED_DEPTH_INTERVAL * intervals);
  }

  return cycle;
}

/**
 * Select page-one searches before a network client exists, preserving deterministic
 * fairness while keeping fresh-listing latency low under the six-call free-tier budget.
 *
 * Production uses five stable page-one lanes on every run:
 * Zelda NES, another Zelda, GameCube, PS1/PS2, and the wider collection. Breadth runs
 * add a sixth PS1/PS2 deal/bundle query. Every fourth run reserves that sixth request
 * for the collector's existing priority-ordered page 2+ pass instead.
 *
 * Crucially, the main rotation advances on every run rather than pairing breadth/depth
 * runs at one position. That bounds PS1/PS2 base-query latency to two runs while still
 * retaining occasional depth with no increase to the six-request budget.
 */
export function selectRotatingQueries(searches, requestBudget, rotationIndex) {
  const budget = positiveInt(requestBudget, 1, { min: 1, max: 500 });
  const index = Math.max(Math.trunc(Number(rotationIndex) || 0), 0);
  const depthRun = budget >= 6 && (index + 1) % VINTED_DEPTH_INTERVAL === 0;
  const selectionIndex = index;
  const dealSelectionIndex = breadthSelectionIndex(index);
  const pageOneBudget = depthRun
    ? Math.max(1, budget - Math.min(VINTED_DEPTH_RESERVE_REQUESTS, budget - 1))
    : budget;
  const pools = {
    always: [], priority: [], gamecube: [], coreDeals: [], secondaryDeals: [], collection: []
  };
  for (const search of searches) pools[rotationTier(search)].push(search);

  const selected = pools.always.slice(0, 1);
  for (const tier of ['priority', 'gamecube', 'coreDeals', 'collection']) {
    selected.push(...rotate(pools[tier], ROTATION_QUOTAS[tier], selectionIndex));
  }
  if (!depthRun) {
    selected.push(...rotate(
      pools.secondaryDeals,
      ROTATION_QUOTAS.secondaryDeals,
      dealSelectionIndex
    ));
  }

  // Unusual/custom configurations can leave quota slots empty. Fill them fairly
  // without ever selecting more page-one requests than the active breadth/depth plan.
  const selectedSet = new Set(selected);
  const remainder = searches.filter((search) => !selectedSet.has(search));
  selected.push(...rotate(remainder, Math.max(pageOneBudget - selected.length, 0), selectionIndex));
  const finalSelected = selected.slice(0, pageOneBudget);

  return {
    selected: finalSelected,
    skipped: searches.filter((search) => !finalSelected.includes(search)),
    rotationIndex: index,
    selectionIndex,
    breadthSelectionIndex: dealSelectionIndex,
    mode: depthRun ? 'depth' : 'breadth',
    pageOneBudget,
    paginationReserveRequests: budget - pageOneBudget
  };
}

export function shouldContinuePagination({
  page,
  maxPages,
  itemCount,
  perPage,
  seenCount,
  stopAfterSeen
}) {
  const currentPage = positiveInt(page, 1);
  const pageLimit = normalizedMaxPages(maxPages, 1);
  const pageSize = effectivePageSize(perPage);
  const items = Math.max(Number(itemCount) || 0, 0);
  const seen = Math.max(Number(seenCount) || 0, 0);
  const seenStop = positiveInt(stopAfterSeen, 5, { min: 1, max: 100 });

  if (currentPage >= pageLimit) return false;
  if (items < pageSize) return false;
  if (seen >= seenStop) return false;
  return true;
}
