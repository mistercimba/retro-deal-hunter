function normalizeId(value) {
  if (value === null || value === undefined) return null;
  const id = String(value).trim();
  return id || null;
}

export function normalizeVintedSeenIds(value) {
  const raw = Array.isArray(value)
    ? value
    : Array.isArray(value?.ids)
      ? value.ids
      : [];
  return [...new Set(raw.map(normalizeId).filter(Boolean))];
}

export function mergeVintedSeenIds(previous, current, suppressed = []) {
  const merged = new Set([
    ...normalizeVintedSeenIds(previous),
    ...normalizeVintedSeenIds(current)
  ]);
  for (const id of normalizeVintedSeenIds(suppressed)) merged.delete(id);
  return [...merged];
}

export function isVintedListingNew(seen, id) {
  const normalized = normalizeId(id);
  if (!normalized) return false;
  return !new Set(normalizeVintedSeenIds(seen)).has(normalized);
}
