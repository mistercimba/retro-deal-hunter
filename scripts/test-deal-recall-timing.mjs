import assert from 'node:assert/strict';

import {
  finishOlxQueueRun,
  mergeOlxDiscoveries,
  selectOlxQueueEntries
} from './olx-review-queue.mjs';
import {
  mergeQueue,
  queuedListing,
  recordOutcome,
  selectEligibleQueueWork
} from './marketplace-valuation-queue.mjs';
import { buildDealRecallAudit, buildDealRecallAuditMarkdown } from './deal-recall-audit.mjs';
import { mergeFirstTiming } from './deal-recall-timing.mjs';

const t0 = '2026-09-14T15:00:00.000Z';
const t1 = '2026-09-14T15:05:00.000Z';
const t2 = '2026-09-14T15:06:00.000Z';
const t3 = '2026-09-14T15:08:00.000Z';
const t4 = '2026-09-14T17:10:00.000Z';
const id = 'IDTIMING1';
const url = `https://www.olx.pt/d/anuncio/gamecube-bundle-${id}.html`;

let detailQueue = mergeOlxDiscoveries(null, [{
  id, url, title: 'GameCube bundle 8 jogos', price: 50,
  matches: [{ label: 'GameCube', query: 'gamecube jogos', priority: 100 }]
}], t0);
const [selected] = selectOlxQueueEntries(detailQueue, 1, Date.parse(t1));
assert.equal(selected.firstDiscoveredAt, t0);
assert.equal(selected.detailSelectedAt, t1);
assert.equal(selected.detailDeferredRunsBeforeSelection, 0);

// Re-selecting cannot move the first-selection timestamp forward.
selectOlxQueueEntries(detailQueue, 1, Date.parse('2026-09-14T10:07:00.000Z'));
assert.equal(detailQueue.entries[id].detailSelectedAt, t1);
finishOlxQueueRun(detailQueue, { selectedIds: [id], successfulIds: [id], now: Date.parse(t2) });
assert.equal(detailQueue.entries[id], undefined);
assert.equal(detailQueue.timings[id].firstDirectObservedAt, t0);
assert.equal(detailQueue.timings[id].detailSelectedAt, t1);

const initialTiming = mergeFirstTiming(detailQueue.timings[id], { detailFetchedAt: t2 });
const listing = {
  id, url, title: 'GameCube bundle 8 jogos', description: 'bundle', platform: 'GameCube',
  price: 50, currency: 'EUR', isBundle: true, sourceTriage: { dealType: 'Bundle' }
};
const raw = {
  fetchedAt: t2,
  dealTiming: initialTiming,
  dealType: 'Bundle',
  identifiedTarget: 'GameCube',
  identifiedTargetPriority: 100,
  listingEvidence: null
};
const targets = [
  { query: 'Game A', platform: 'GameCube' },
  { query: 'Game B', platform: 'GameCube' }
];
const feedback = { listings: {} };
const queued = queuedListing('olx', raw, listing, targets, feedback, t2);
let valuationQueue = mergeQueue({}, [queued], t2);
let current = valuationQueue.items[`olx:${id}`];

recordOutcome(valuationQueue, current, {
  ...listing,
  valuation: {
    conservativeReferenceEur: 150,
    coverage: { targetCount: 2, cexExactCount: 1, pricechartingUsableCount: 0 }
  },
  dealScore: { class: 'Pass', score: 20, reasons: [], warnings: [], signals: {} }
}, 'partial-bundle-coverage', t3);
current = valuationQueue.items[`olx:${id}`];
assert.equal(current.dealTiming.firstReferenceFoundAt, t3);
assert.equal(current.dealTiming.firstDecisionAt, null,
  'a retryable partial valuation is not a final decision');

const auditEligibleReference = current;
const finalListing = {
  ...listing,
  queueKey: `olx:${id}`,
  lookups: [{ match: {} }, { match: {} }],
  valuation: {
    conservativeReferenceEur: 200,
    cex: { sellTotal: 200 },
    pricecharting: { selectedReferenceEur: null },
    coverage: { targetCount: 2, cexExactCount: 2, pricechartingUsableCount: 0, cexAllHighConfidence: true }
  },
  dealScore: { class: '👀 Watch', score: 45, reasons: [], warnings: [], signals: {} },
  cexHttpAttempts: 1
};
recordOutcome(valuationQueue, current, finalListing, 'fully-valued', t4);
assert.equal(valuationQueue.items[`olx:${id}`], undefined);
assert.equal(valuationQueue.snapshots[`olx:${id}`].dealTiming.firstReferenceFoundAt, t3,
  'first reference timestamp never moves forward');
assert.equal(valuationQueue.snapshots[`olx:${id}`].dealTiming.firstDecisionAt, t4);
assert.equal(valuationQueue.snapshots[`olx:${id}`].dealTiming.firstWatchOrBetterAt, t4);
assert.equal(auditEligibleReference.dealTiming.firstDecisionAt, t4,
  'pre-dispatch audit references see the monotonic final decision timestamp');

const audit = buildDealRecallAudit({
  items: [auditEligibleReference],
  selectedItems: [auditEligibleReference],
  listings: [finalListing],
  runOutcomes: new Map([[`olx:${id}`, 'fully-valued']]),
  now: t4,
  runContext: { queueSelection: { eligibleCount: 1, selectedCount: 1, deferredByQueueCapacity: 0 } }
});
assert.equal(audit.scheduleIntervalHours, 2);
assert.equal(audit.timingSample.instrumentedTimelines, 1);
assert.equal(audit.timingSample.completeT0T4Timelines, 1);
assert.equal(audit.timingStrata['GameCube'].completeTimelines, 1);
assert.equal(audit.timingStrata['High Priority'].sameRunDetailSelectionRate, 1);
assert.equal(audit.latencyDistributionsHours.t0_to_t1_detail_selection.p90, 0.083333);
assert.equal(audit.latencyDistributionsHours.t0_to_t4_time_to_deal.p90, 2.166667);
assert.equal(audit.strategicSameRunViolations.length, 0);

// A later Heavy with no current eligible rows must still see completed timing
// history through the already-persisted valuation snapshots.
const nextRunAt = '2026-09-14T19:00:00.000Z';
const nextRunQueue = mergeQueue(valuationQueue, [], nextRunAt);
const nextRunSelection = selectEligibleQueueWork(
  Object.values(nextRunQueue.items), 40, nextRunAt, nextRunQueue.currentRunPriorityKeys
);
assert.equal(nextRunSelection.eligibleItems.length, 0);
const historyAudit = buildDealRecallAudit({ items: nextRunSelection.eligibleItems, now: nextRunAt });
assert.equal(historyAudit.records.length, 0, 'persisted timing history must not become current queue backlog');
assert.equal(historyAudit.timingSample.currentInstrumentedTimelines, 0);
assert.equal(historyAudit.timingSample.persistedSnapshotRowsConsidered, 1);
assert.equal(historyAudit.timingSample.instrumentedTimelines, 1);
assert.equal(historyAudit.timingSample.completeT0T4Timelines, 1);
assert.equal(historyAudit.timingStrata['GameCube'].completeTimelines, 1);

// Current + persisted copies of the same lifecycle are deduplicated for the
// aggregate timing sample rather than counted twice.
const dedupAudit = buildDealRecallAudit({
  items: [auditEligibleReference],
  historicalSnapshots: [{ key: `olx:${id}`, snapshot: valuationQueue.snapshots[`olx:${id}`] }],
  now: t4
});
assert.equal(dedupAudit.timingSample.currentInstrumentedTimelines, 1);
assert.equal(dedupAudit.timingSample.persistedSnapshotRowsConsidered, 1);
assert.equal(dedupAudit.timingSample.instrumentedTimelines, 1);

// Snapshot/history rows for one listing lifecycle must coalesce by listing key + T0.
// Reprocessing may persist later copies with different downstream timestamps, but
// those copies do not create a second lifecycle and cannot rewrite first events.
const duplicateLifecycleId = 'IDTIMING-DUP';
const duplicateLifecycleKey = `olx:${duplicateLifecycleId}`;
const duplicateLifecycleT0 = '2026-09-16T05:00:00.000Z';
const duplicateLifecycleT1 = '2026-09-16T05:05:00.000Z';
const duplicateListing = {
  ...listing,
  id: duplicateLifecycleId,
  listingId: duplicateLifecycleId,
  queueKey: duplicateLifecycleKey,
  source: 'olx',
  title: 'Duplicate lifecycle GameCube',
  isBundle: false,
  sourceTriage: { identifiedTarget: 'GameCube', dealType: 'Game' },
  dealScore: { class: 'Pass' }
};
const duplicateSnapshot = (timing) => ({
  key: duplicateLifecycleKey,
  snapshot: { listing: duplicateListing, dealTiming: mergeFirstTiming(null, timing) }
});
const duplicateHistoryAudit = buildDealRecallAudit({
  historicalSnapshots: [
    duplicateSnapshot({
      firstDirectObservedAt: duplicateLifecycleT0,
      detailSelectedAt: duplicateLifecycleT1,
      detailFetchedAt: '2026-09-17T05:06:00.000Z',
      firstReferenceFoundAt: '2026-09-17T05:08:00.000Z',
      firstDecisionAt: '2026-09-17T05:10:00.000Z',
      firstWatchOrBetterAt: '2026-09-17T05:10:00.000Z',
      firstStrongAt: '2026-09-17T05:11:00.000Z',
      firstBlastAt: '2026-09-17T05:12:00.000Z',
      detailDeferredRunsBeforeSelection: 5
    }),
    duplicateSnapshot({
      firstDirectObservedAt: duplicateLifecycleT0,
      detailSelectedAt: duplicateLifecycleT1,
      detailFetchedAt: '2026-09-16T05:06:00.000Z',
      firstReferenceFoundAt: '2026-09-16T05:08:00.000Z',
      firstDecisionAt: '2026-09-16T05:10:00.000Z',
      firstWatchOrBetterAt: '2026-09-16T05:10:00.000Z',
      firstStrongAt: '2026-09-16T05:11:00.000Z',
      firstBlastAt: '2026-09-16T05:12:00.000Z',
      detailDeferredRunsBeforeSelection: 1
    })
  ],
  now: '2026-09-17T06:00:00.000Z'
});
assert.equal(duplicateHistoryAudit.timingSample.instrumentedTimelines, 1);
assert.equal(duplicateHistoryAudit.timingSample.completeT0T4Timelines, 1);
assert.equal(duplicateHistoryAudit.latencyDistributionsHours.t0_to_t4_time_to_deal.count, 1);
assert.equal(duplicateHistoryAudit.timingHistoryRecords.length, 1);
const [coalescedLifecycle] = duplicateHistoryAudit.timingHistoryRecords;
assert.equal(coalescedLifecycle.detailSelectedAt, duplicateLifecycleT1);
assert.equal(coalescedLifecycle.detailFetchedAt, '2026-09-16T05:06:00.000Z');
assert.equal(coalescedLifecycle.firstReferenceFoundAt, '2026-09-16T05:08:00.000Z');
assert.equal(coalescedLifecycle.firstDecisionAt, '2026-09-16T05:10:00.000Z');
assert.equal(coalescedLifecycle.firstWatchOrBetterAt, '2026-09-16T05:10:00.000Z');
assert.equal(coalescedLifecycle.firstStrongAt, '2026-09-16T05:11:00.000Z');
assert.equal(coalescedLifecycle.firstBlastAt, '2026-09-16T05:12:00.000Z');
assert.equal(coalescedLifecycle.detailDeferredRunsBeforeSelection, 1);
assert.equal(coalescedLifecycle.timingComplete, true);

// An incomplete duplicate lifecycle still coalesces to one endpoint-bearing row.
// Missing T3 keeps the lifecycle incomplete even when T2/T4 differ across snapshots.
const incompleteLifecycleId = 'IDTIMING-INCOMPLETE';
const incompleteLifecycleKey = `olx:${incompleteLifecycleId}`;
const incompleteListing = {
  ...duplicateListing,
  id: incompleteLifecycleId,
  listingId: incompleteLifecycleId,
  queueKey: incompleteLifecycleKey,
  title: 'Incomplete duplicate lifecycle'
};
const incompleteSnapshot = (timing) => ({
  key: incompleteLifecycleKey,
  snapshot: { listing: incompleteListing, dealTiming: mergeFirstTiming(null, timing) }
});
const incompleteDuplicateAudit = buildDealRecallAudit({
  historicalSnapshots: [
    incompleteSnapshot({
      firstDirectObservedAt: '2026-09-18T15:00:00.000Z',
      detailSelectedAt: '2026-09-18T15:05:00.000Z',
      detailFetchedAt: '2026-09-20T05:06:00.000Z',
      firstDecisionAt: '2026-09-20T05:10:00.000Z',
      detailDeferredRunsBeforeSelection: 0
    }),
    incompleteSnapshot({
      firstDirectObservedAt: '2026-09-18T15:00:00.000Z',
      detailSelectedAt: '2026-09-18T15:05:00.000Z',
      detailFetchedAt: '2026-09-18T15:06:00.000Z',
      firstDecisionAt: '2026-09-18T15:10:00.000Z',
      detailDeferredRunsBeforeSelection: 0
    })
  ],
  now: '2026-09-20T06:00:00.000Z'
});
assert.equal(incompleteDuplicateAudit.timingSample.instrumentedTimelines, 1);
assert.equal(incompleteDuplicateAudit.timingSample.completeT0T4Timelines, 0);
assert.equal(incompleteDuplicateAudit.latencyDistributionsHours.t0_to_t4_time_to_deal.count, 1);
assert.equal(incompleteDuplicateAudit.timingHistoryRecords.length, 1);
assert.equal(incompleteDuplicateAudit.timingHistoryRecords[0].detailFetchedAt, '2026-09-18T15:06:00.000Z');
assert.equal(incompleteDuplicateAudit.timingHistoryRecords[0].firstReferenceFoundAt, null);
assert.equal(incompleteDuplicateAudit.timingHistoryRecords[0].firstDecisionAt, '2026-09-18T15:10:00.000Z');
assert.equal(incompleteDuplicateAudit.timingHistoryRecords[0].timingComplete, false);

// Same listing key with a different trustworthy T0 is a different lifecycle.
const distinctT0Audit = buildDealRecallAudit({
  historicalSnapshots: [
    duplicateSnapshot({
      firstDirectObservedAt: duplicateLifecycleT0,
      detailSelectedAt: duplicateLifecycleT1,
      detailFetchedAt: '2026-09-16T05:06:00.000Z',
      firstReferenceFoundAt: '2026-09-16T05:08:00.000Z',
      firstDecisionAt: '2026-09-16T05:10:00.000Z',
      detailDeferredRunsBeforeSelection: 1
    }),
    duplicateSnapshot({
      firstDirectObservedAt: '2026-09-17T05:00:00.000Z',
      detailSelectedAt: '2026-09-17T05:05:00.000Z',
      detailFetchedAt: '2026-09-17T05:06:00.000Z',
      firstReferenceFoundAt: '2026-09-17T05:08:00.000Z',
      firstDecisionAt: '2026-09-17T05:10:00.000Z',
      detailDeferredRunsBeforeSelection: 0
    })
  ],
  now: '2026-09-17T06:00:00.000Z'
});
assert.equal(distinctT0Audit.timingSample.instrumentedTimelines, 2);
assert.equal(distinctT0Audit.timingSample.completeT0T4Timelines, 2);

const delayed = {
  ...auditEligibleReference,
  key: 'olx:IDDELAYED',
  listingId: 'IDDELAYED',
  title: 'Zelda NES grail',
  platform: 'NES',
  identifiedTarget: 'Zelda NES',
  dealTiming: mergeFirstTiming(null, {
    firstDirectObservedAt: t0,
    detailSelectedAt: '2026-09-14T17:05:00.000Z',
    detailFetchedAt: '2026-09-14T17:06:00.000Z',
    firstReferenceFoundAt: '2026-09-14T17:08:00.000Z',
    firstDecisionAt: '2026-09-14T17:10:00.000Z',
    firstWatchOrBetterAt: '2026-09-14T17:10:00.000Z',
    detailDeferredRunsBeforeSelection: 1
  })
};
const delayedAudit = buildDealRecallAudit({ items: [delayed], selectedItems: [delayed], now: t4 });
assert.equal(delayedAudit.strategicSameRunViolations.length, 1);
assert.equal(delayedAudit.strategicSameRunViolations[0].runsMissed, 1);
const markdown = buildDealRecallAuditMarkdown(delayedAudit);
assert.ok(markdown.indexOf('Strategic same-run SLO violations') < markdown.indexOf('Run metrics'),
  'strategic violations must appear before aggregate run metrics');
assert.match(markdown, /delayed candidate is not a false negative/i);

const preDeployKnown = {
  ...auditEligibleReference,
  key: 'olx:predeploy-known',
  listingId: 'predeploy-known',
  title: 'Pre-deploy known timing GameCube',
  dealTiming: mergeFirstTiming(null, {
    firstDirectObservedAt: '2026-09-13T10:00:00.000Z',
    detailSelectedAt: '2026-09-14T15:05:00.000Z',
    detailFetchedAt: '2026-09-14T15:06:00.000Z',
    firstReferenceFoundAt: '2026-09-14T15:08:00.000Z',
    firstDecisionAt: '2026-09-14T15:10:00.000Z',
    detailDeferredRunsBeforeSelection: 12
  })
};
const mixedEpochAudit = buildDealRecallAudit({ items: [auditEligibleReference, preDeployKnown], now: t4 });
assert.equal(mixedEpochAudit.timingSample.knownTimingTimelines, 2);
assert.equal(mixedEpochAudit.timingSample.excludedPreDeployTimelines, 1);
assert.equal(mixedEpochAudit.timingSample.instrumentedTimelines, 1);
assert.equal(mixedEpochAudit.timingSample.completeT0T4Timelines, 1);
assert.equal(mixedEpochAudit.latencyDistributionsHours.t0_to_t1_detail_selection.count, 1);
assert.equal(mixedEpochAudit.latencyDistributionsHours.t0_to_t1_detail_selection.p90, 0.083333);
assert.equal(mixedEpochAudit.strategicSameRunViolations.some((row) => row.key === 'olx:predeploy-known'), false);

const legacy = {
  ...auditEligibleReference,
  key: 'olx:legacy', listingId: 'legacy', title: 'Legacy GameCube', dealTiming: undefined
};
const legacyAudit = buildDealRecallAudit({ items: [legacy], now: t4 });
assert.equal(legacyAudit.timingSample.instrumentedTimelines, 0,
  'legacy lifecycles without a trustworthy T0/T1 chain stay left-censored');
assert.equal(legacyAudit.latencyDistributionsHours.discovery_to_first_reference_found.count, null,
  'legacy-only samples preserve the existing unknown reference-latency semantics');

console.log('Deal recall monotonic timing tests passed.');
