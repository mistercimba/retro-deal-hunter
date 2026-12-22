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


function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

/** Runs after which the rotation and its depth cadence repeat exactly. */
export function queryRotationCycleLength(searches, requestBudget = 6) {
  const count = searches.length;
  if (count === 0) return VINTED_DEPTH_INTERVAL;
  const budget = positiveInt(requestBudget, 6, { min: 1, max: 500 });
  const perInterval = budget * VINTED_DEPTH_INTERVAL - (budget >= 6 ? VINTED_DEPTH_RESERVE_REQUESTS : 0);
  return VINTED_DEPTH_INTERVAL * (count / gcd(count, perInterval));
}

/**
 * Select this run's page-one searches before a network client exists.
 *
 * Every search has the same weight: runs walk the configured list in order and wrap
 * around, so no console or franchise is favoured (#42). Every fourth run searches one
 * query less and leaves that request for the collector's page 2+ pass.
 */
export function selectRotatingQueries(searches, requestBudget, rotationIndex) {
  const budget = positiveInt(requestBudget, 1, { min: 1, max: 500 });
  const index = Math.max(Math.trunc(Number(rotationIndex) || 0), 0);
  const reservesDepth = budget >= 6;
  const depthRun = reservesDepth && (index + 1) % VINTED_DEPTH_INTERVAL === 0;
  const pageOneBudget = depthRun ? budget - VINTED_DEPTH_RESERVE_REQUESTS : budget;
  const earlierDepthRuns = reservesDepth ? Math.floor(index / VINTED_DEPTH_INTERVAL) : 0;
  const start = index * budget - earlierDepthRuns * VINTED_DEPTH_RESERVE_REQUESTS;
  const selected = Array.from(
    { length: Math.min(pageOneBudget, searches.length) },
    (_, offset) => searches[(start + offset) % searches.length]
  );

  return {
    selected,
    skipped: searches.filter((search) => !selected.includes(search)),
    rotationIndex: index,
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
