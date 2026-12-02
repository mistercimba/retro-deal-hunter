export const DEAL_RECALL_TIMING_VERSION = 1;
export const DEAL_RECALL_TIMING_V1_DEPLOYED_AT = '2026-09-14T14:06:35.000Z';
export const DEAL_RECALL_TIMING_RETENTION_MS = 14 * 24 * 60 * 60 * 1000;

export function validTimingIso(value) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

export function timingAt(value = Date.now()) {
  if (typeof value === 'string') return validTimingIso(value);
  const numeric = Number(value);
  return Number.isFinite(numeric) ? new Date(numeric).toISOString() : null;
}

export function isDealTiming(value) {
  return value?.version === DEAL_RECALL_TIMING_VERSION
    && Boolean(validTimingIso(value.firstDirectObservedAt))
    && Boolean(validTimingIso(value.detailSelectedAt));
}

export function preserveFirst(existing, candidate) {
  return validTimingIso(existing) ?? validTimingIso(candidate);
}

export function normalizeDealTiming(value) {
  if (!value || typeof value !== 'object') return null;
  const normalized = {
    version: DEAL_RECALL_TIMING_VERSION,
    firstDirectObservedAt: validTimingIso(value.firstDirectObservedAt),
    detailSelectedAt: validTimingIso(value.detailSelectedAt),
    detailFetchedAt: validTimingIso(value.detailFetchedAt),
    firstReferenceFoundAt: validTimingIso(value.firstReferenceFoundAt),
    firstDecisionAt: validTimingIso(value.firstDecisionAt),
    firstWatchOrBetterAt: validTimingIso(value.firstWatchOrBetterAt),
    firstStrongAt: validTimingIso(value.firstStrongAt),
    firstBlastAt: validTimingIso(value.firstBlastAt),
    detailDeferredRunsBeforeSelection: Number.isInteger(Number(value.detailDeferredRunsBeforeSelection))
      ? Math.max(0, Number(value.detailDeferredRunsBeforeSelection))
      : null
  };
  return isDealTiming(normalized) ? normalized : null;
}

export function mergeFirstTiming(existing, additions = {}) {
  const current = normalizeDealTiming(existing) ?? {
    version: DEAL_RECALL_TIMING_VERSION,
    firstDirectObservedAt: null,
    detailSelectedAt: null,
    detailFetchedAt: null,
    firstReferenceFoundAt: null,
    firstDecisionAt: null,
    firstWatchOrBetterAt: null,
    firstStrongAt: null,
    firstBlastAt: null,
    detailDeferredRunsBeforeSelection: null
  };
  const merged = {
    ...current,
    version: DEAL_RECALL_TIMING_VERSION,
    firstDirectObservedAt: preserveFirst(current.firstDirectObservedAt, additions.firstDirectObservedAt),
    detailSelectedAt: preserveFirst(current.detailSelectedAt, additions.detailSelectedAt),
    detailFetchedAt: preserveFirst(current.detailFetchedAt, additions.detailFetchedAt),
    firstReferenceFoundAt: preserveFirst(current.firstReferenceFoundAt, additions.firstReferenceFoundAt),
    firstDecisionAt: preserveFirst(current.firstDecisionAt, additions.firstDecisionAt),
    firstWatchOrBetterAt: preserveFirst(current.firstWatchOrBetterAt, additions.firstWatchOrBetterAt),
    firstStrongAt: preserveFirst(current.firstStrongAt, additions.firstStrongAt),
    firstBlastAt: preserveFirst(current.firstBlastAt, additions.firstBlastAt),
    detailDeferredRunsBeforeSelection: current.detailDeferredRunsBeforeSelection ??
      (Number.isInteger(Number(additions.detailDeferredRunsBeforeSelection))
        ? Math.max(0, Number(additions.detailDeferredRunsBeforeSelection))
        : null)
  };
  return isDealTiming(merged) ? merged : null;
}

export function timingHoursBetween(start, end) {
  const a = Date.parse(start ?? '');
  const b = Date.parse(end ?? '');
  return Number.isFinite(a) && Number.isFinite(b) && b >= a
    ? Number(((b - a) / (60 * 60 * 1000)).toFixed(6))
    : null;
}
