import * as core from './olx-review-queue-core.mjs';
import {
  DEAL_RECALL_TIMING_RETENTION_MS,
  DEAL_RECALL_TIMING_VERSION,
  mergeFirstTiming,
  timingAt,
  validTimingIso
} from './deal-recall-timing.mjs';

export * from './olx-review-queue-core.mjs';

function timingMap(value) {
  const raw = value?.timings && typeof value.timings === 'object' ? value.timings : {};
  return { ...raw };
}

function withTimings(queue, timings) {
  return { ...queue, timings: { ...timings } };
}

function pruneTimings(queue, now = Date.now()) {
  const cutoff = Number(now) - DEAL_RECALL_TIMING_RETENTION_MS;
  if (!Number.isFinite(cutoff)) return queue;
  for (const [id, timing] of Object.entries(queue.timings ?? {})) {
    if (queue.entries?.[id]) continue;
    const selected = Date.parse(timing?.detailSelectedAt ?? '');
    if (Number.isFinite(selected) && selected < cutoff) delete queue.timings[id];
  }
  return queue;
}

export function normalizeOlxReviewQueue(value) {
  return withTimings(core.normalizeOlxReviewQueue(value), timingMap(value));
}

export function mergeOlxDiscoveries(queueValue, discoveries, discoveredAt = new Date().toISOString(), options = {}) {
  const timings = timingMap(queueValue);
  return withTimings(core.mergeOlxDiscoveries(queueValue, discoveries, discoveredAt, options), timings);
}

export function bootstrapOlxReviewQueue(queueValue, candidateOutput, migratedAt = new Date().toISOString()) {
  const timings = timingMap(queueValue);
  // A bootstrap from legacy candidate output cannot establish a trustworthy
  // first-detail-selection instant, so it deliberately remains uninstrumented.
  return withTimings(core.bootstrapOlxReviewQueue(queueValue, candidateOutput, migratedAt), timings);
}

export function selectOlxQueueEntries(queue, limit, now = Date.now(), options = {}) {
  const selected = core.selectOlxQueueEntries(queue, limit, now, options);
  const selectedAt = timingAt(now) ?? new Date().toISOString();
  for (const entry of selected) {
    if (!entry?.detailSelectedAt) entry.detailSelectedAt = selectedAt;
    if (entry?.detailDeferredRunsBeforeSelection == null) {
      entry.detailDeferredRunsBeforeSelection = Math.max(0, Number(entry?.deferredRuns) || 0);
    }
  }
  return selected;
}

export function finishOlxQueueRun(queue, options = {}) {
  queue.timings ||= {};
  for (const rawId of options.selectedIds ?? []) {
    const id = String(rawId);
    const entry = queue.entries?.[id];
    const firstDirectObservedAt = validTimingIso(entry?.firstDiscoveredAt);
    const detailSelectedAt = validTimingIso(entry?.detailSelectedAt);
    if (!firstDirectObservedAt || !detailSelectedAt) continue;
    queue.timings[id] = mergeFirstTiming(queue.timings[id], {
      firstDirectObservedAt,
      detailSelectedAt,
      detailDeferredRunsBeforeSelection: entry?.detailDeferredRunsBeforeSelection
    }) ?? {
      version: DEAL_RECALL_TIMING_VERSION,
      firstDirectObservedAt,
      detailSelectedAt,
      detailFetchedAt: null,
      firstReferenceFoundAt: null,
      firstDecisionAt: null,
      firstWatchOrBetterAt: null,
      firstStrongAt: null,
      firstBlastAt: null,
      detailDeferredRunsBeforeSelection: Math.max(0, Number(entry?.detailDeferredRunsBeforeSelection) || 0)
    };
  }
  const result = core.finishOlxQueueRun(queue, options);
  result.timings = queue.timings;
  return pruneTimings(result, options.now ?? Date.now());
}
