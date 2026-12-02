import * as core from './marketplace-valuation-queue-core.mjs';
import { mergeFirstTiming, normalizeDealTiming, validTimingIso } from './deal-recall-timing.mjs';

export * from './marketplace-valuation-queue-core.mjs';

const WATCH_OR_BETTER = new Set(['👀 Watch', '🔥 Strong Deal', '🔥 GRANDA BLAST']);

function timingHistoryFromQueue(queue) {
  return [
    ...Object.entries(queue?.snapshots ?? {}).map(([key, snapshot]) => ({ key, snapshot })),
    ...Object.entries(queue?.snapshotHistory ?? {}).flatMap(([key, snapshots]) =>
      (Array.isArray(snapshots) ? snapshots : []).map((snapshot) => ({ key, snapshot })))
  ].filter((entry) => normalizeDealTiming(entry.snapshot?.dealTiming));
}

export function queuedListing(
  source,
  raw,
  listing,
  targets,
  feedback,
  now = new Date().toISOString(),
  valuationReportPolicyVersion
) {
  const queued = core.queuedListing(
    source, raw, listing, targets, feedback, now, valuationReportPolicyVersion
  );
  const dealTiming = source === 'olx' ? normalizeDealTiming(raw?.dealTiming) : null;
  return dealTiming ? { ...queued, dealTiming } : queued;
}

export function mergeQueue(queue, discoveries, now = new Date().toISOString()) {
  const legacyKeys = new Set([
    ...Object.entries(queue?.items ?? {}).filter(([, item]) => !normalizeDealTiming(item?.dealTiming)).map(([key]) => key),
    ...Object.entries(queue?.snapshots ?? {}).filter(([, snapshot]) => !normalizeDealTiming(snapshot?.dealTiming)).map(([key]) => key)
  ]);
  const merged = core.mergeQueue(queue, discoveries, now);
  // Do not upgrade a pre-instrumentation lifecycle into a complete timing row
  // merely because the same listing is re-observed after deployment.
  for (const key of legacyKeys) {
    if (merged.items?.[key]) delete merged.items[key].dealTiming;
  }

  // The selector already receives currentRunPriorityKeys. Carry persisted timing
  // history on that in-memory Set only, so the audit can accumulate terminal
  // timelines without changing persisted queue schema or business selection.
  Object.defineProperty(merged.currentRunPriorityKeys, 'dealTimingHistory', {
    value: timingHistoryFromQueue(merged), enumerable: false, configurable: true
  });
  return merged;
}

export function selectEligibleQueueWork(
  items,
  capacity,
  now = new Date().toISOString(),
  currentRunPriorityKeys = new Set()
) {
  const selection = core.selectEligibleQueueWork(items, capacity, now, currentRunPriorityKeys);
  Object.defineProperty(selection.eligibleItems, 'dealTimingHistory', {
    value: currentRunPriorityKeys?.dealTimingHistory ?? [], enumerable: false, configurable: true
  });
  return selection;
}

export function recordOutcome(queue, item, listing, state, now = new Date().toISOString()) {
  const current = normalizeDealTiming(item?.dealTiming);
  let dealTiming = current;
  if (current) {
    const stamp = validTimingIso(now) ?? new Date().toISOString();
    const dealClass = listing?.dealScore?.class ?? null;
    const finalDecision = core.TERMINAL_VALUATION_STATES.has(state) && Boolean(dealClass);
    dealTiming = mergeFirstTiming(current, {
      firstReferenceFoundAt: listing?.valuation?.conservativeReferenceEur != null ? stamp : null,
      firstDecisionAt: finalDecision ? stamp : null,
      firstWatchOrBetterAt: finalDecision && WATCH_OR_BETTER.has(dealClass) ? stamp : null,
      firstStrongAt: finalDecision && dealClass === '🔥 Strong Deal' ? stamp : null,
      firstBlastAt: finalDecision && dealClass === '🔥 GRANDA BLAST' ? stamp : null
    });
    if (dealTiming) item.dealTiming = dealTiming;
  }

  core.recordOutcome(queue, item, listing, state, now);

  if (!dealTiming) return;
  if (queue.items?.[item.key]) queue.items[item.key].dealTiming = dealTiming;
  if (queue.snapshots?.[item.key]) queue.snapshots[item.key].dealTiming = dealTiming;
}
