export const OLX_ALWAYS_ON_PRIORITY = 120;
// Query coverage is deliberately below the HTTP request ceiling so page-two depth remains available.
export const DEFAULT_OLX_SEARCH_QUERY_LIMIT = 38;
export const OLX_SEARCH_ROTATION_INTERVAL_MS = 6 * 60 * 60 * 1000;

function compareSearches(a, b) {
  return (Number(b.search.priority) || 0) - (Number(a.search.priority) || 0)
    || a.index - b.index
    || String(a.search.label || '').localeCompare(String(b.search.label || ''))
    || String(a.search.query || '').localeCompare(String(b.search.query || ''));
}
function positiveInteger(value, fallback) {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
export function olxSearchRotationSlot(now = Date.now(), intervalMs = OLX_SEARCH_ROTATION_INTERVAL_MS) {
  const timestamp = now instanceof Date ? now.getTime() : Number(now);
  const interval = Math.max(1, positiveInteger(intervalMs, OLX_SEARCH_ROTATION_INTERVAL_MS));
  if (!Number.isFinite(timestamp)) throw new Error('OLX search rotation requires a finite timestamp.');
  return Math.floor(timestamp / interval);
}
/** Select every strategic query, then rotate lower-priority discovery statelessly. */
export function selectOlxSearches(searches, {
  queryLimit = DEFAULT_OLX_SEARCH_QUERY_LIMIT,
  now = Date.now(),
  alwaysOnPriority = OLX_ALWAYS_ON_PRIORITY,
  rotationIntervalMs = OLX_SEARCH_ROTATION_INTERVAL_MS
} = {}) {
  const selectedQueryLimit = positiveInteger(queryLimit, DEFAULT_OLX_SEARCH_QUERY_LIMIT);
  const priorityFloor = Number(alwaysOnPriority);
  const valid = (Array.isArray(searches) ? searches : [])
    .filter((search) => String(search?.query || '').trim())
    .map((search, index) => ({ search, index }));
  const alwaysOn = valid.filter((item) => (Number(item.search.priority) || 0) >= priorityFloor).sort(compareSearches);
  if (alwaysOn.length > selectedQueryLimit)
    throw new Error(`OLX query-selection limit ${selectedQueryLimit} cannot preserve ${alwaysOn.length} always-on strategic searches.`);
  const secondary = valid.filter((item) => (Number(item.search.priority) || 0) < priorityFloor).sort(compareSearches);
  const secondaryCapacity = selectedQueryLimit - alwaysOn.length;
  const rotationSlot = olxSearchRotationSlot(now, rotationIntervalMs);
  const rotationCycles = secondary.length && secondaryCapacity ? Math.ceil(secondary.length / secondaryCapacity) : 0;
  const rotationOffset = secondary.length && secondaryCapacity ? (rotationSlot * secondaryCapacity) % secondary.length : 0;
  const rotating = [];
  for (let offset = 0; offset < Math.min(secondaryCapacity, secondary.length); offset += 1)
    rotating.push(secondary[(rotationOffset + offset) % secondary.length]);
  const selected = [...alwaysOn, ...rotating];
  return { searches: selected.map((item) => item.search), meta: {
    querySelectionLimit: selectedQueryLimit, selectedCount: selected.length, alwaysOnCount: alwaysOn.length, rotatingCount: rotating.length,
    secondaryEligibleCount: secondary.length, secondaryCapacity, alwaysOnPriority: priorityFloor,
    rotationSlot, rotationOffset, rotationCycles,
    rotationIntervalMs: Math.max(1, positiveInteger(rotationIntervalMs, OLX_SEARCH_ROTATION_INTERVAL_MS))
  }};
}
