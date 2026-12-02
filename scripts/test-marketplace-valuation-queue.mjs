import assert from 'node:assert/strict';
import './test-valuation-queue-policy-finalization.mjs';

import {
  MARKETPLACE_VALUATION_QUEUE_VERSION,
  compactHistoricalSnapshot,
  RETRY_VALUATION_STATES,
  fairCexLookupWork,
  mergeQueue,
  normalizeMarketplaceValuationQueue,
  outcomeFor,
  queuedListing,
  queueLane,
  recordCapacityDeferrals,
  recordOutcome,
  retryIsEligible,
  selectEligibleQueueWork
} from './marketplace-valuation-queue.mjs';

assert.equal(MARKETPLACE_VALUATION_QUEUE_VERSION, 5);

const fullSnapshot = {
  state: 'fully-valued', finalizedAt: '2026-09-04T18:00:00Z',
  observationVersion: 'valuation-observation-v2', valuationReportPolicyVersion: 'policy-v1',
  observationFingerprint: 'fp', dealTiming: { version: 1, firstDirectObservedAt: '2026-09-01T00:00:00Z' },
  listing: { source: 'olx', id: 'history-olx', url: 'https://example.test/history-olx', title: 'History Game', platform: 'PS2', price: 10, currency: 'EUR', description: 'large description', listingEvidence: { html: 'large' }, sourceTriage: { category: 'game', dealType: 'single', identifiedTarget: 'History Game', extra: 'drop' }, isBundle: false, dealScore: { class: '👀 Watch', score: 55 }, queueKey: 'olx:history-olx' },
  valuation: { huge: 'drop' }, retry: { attempts: 2 }
};
const tombstone = compactHistoricalSnapshot(fullSnapshot);
assert.equal(tombstone.historicalSnapshotVersion, 1);
assert.equal(tombstone.listing.source, 'olx');
assert.equal(tombstone.listing.title, 'History Game');
assert.equal(tombstone.dealTiming.firstDirectObservedAt, fullSnapshot.dealTiming.firstDirectObservedAt);
assert.equal(tombstone.valuation, undefined);
assert.equal(tombstone.listing.description, undefined);
assert.deepEqual(compactHistoricalSnapshot(tombstone), tombstone, 'tombstone compaction is idempotent');

assert.equal(RETRY_VALUATION_STATES.has('pricecharting-budget-deferral'), false,
  'PriceCharting is no longer a retry state');


const legacyHistoryQueue = normalizeMarketplaceValuationQueue({ version: 5, items: {}, snapshots: {}, snapshotHistory: { 'olx:history-olx': [fullSnapshot], 'vinted:history-vinted': [{ ...fullSnapshot, listing: { ...fullSnapshot.listing, source: 'vinted', id: 'history-vinted' } }] } });
assert.equal(legacyHistoryQueue.snapshotHistory['olx:history-olx'][0].historicalSnapshotVersion, 1);
assert.equal(legacyHistoryQueue.snapshotHistory['vinted:history-vinted'][0].listing.source, 'vinted');
assert.deepEqual(legacyHistoryQueue.snapshotHistory['olx:history-olx'][0], tombstone);
const normalizedAgain = normalizeMarketplaceValuationQueue(legacyHistoryQueue);
assert.deepEqual(normalizedAgain.snapshotHistory, legacyHistoryQueue.snapshotHistory, 'historical migration is idempotent');

const legacyPc = {
  key: 'olx:legacy-pc',
  source: 'olx',
  listingId: 'legacy-pc',
  title: 'Legacy Game',
  platform: 'PS2',
  askingPrice: 10,
  firstQueuedAt: '2026-08-01T00:00:00Z',
  observationFingerprint: 'legacy-fingerprint',
  bundleTargets: [{ query: 'Legacy Game', platform: 'PS2', quantity: 1, expectedProductKind: 'game' }],
  retry: {
    state: 'pricecharting-budget-deferral',
    attempts: 3,
    reasonAttempts: { 'pricecharting-budget-deferral': 3 },
    lastAttemptAt: '2026-08-20T00:00:00Z',
    nextEligibleRetryAt: '2026-09-10T00:00:00Z',
    previousCexExactCount: 1,
    previousPricechartingUsableCount: 0
  }
};
const migrated = normalizeMarketplaceValuationQueue({
  version: 4,
  items: { [legacyPc.key]: legacyPc },
  snapshots: {}
});
assert.equal(migrated.version, 5);
assert.equal(migrated.items[legacyPc.key].retry.state, 'pending',
  'legacy PriceCharting debt becomes generic pending work');
assert.equal(migrated.items[legacyPc.key].retry.attempts, 0,
  'canonical target repair clears stale attempts while retiring PriceCharting debt');
assert.equal(migrated.items[legacyPc.key].retry.nextEligibleRetryAt, null, 'retired PC cooldown cannot keep work blocked');
assert.equal(migrated.items[legacyPc.key].retry.previousPricechartingUsableCount, undefined);
assert.equal(migrated.items[legacyPc.key].retry.reasonAttempts['pricecharting-budget-deferral'], undefined);
assert.equal(migrated.normalizationMetrics.retiredPricechartingDeferrals, 1);
assert.equal(migrated.normalizationMetrics.nonBundleTargetRepairs, 1);
assert.equal(queueLane(migrated.items[legacyPc.key]), 'never-attempted');

const schedulerNow = '2026-09-04T18:00:00Z';
const item = (key, state = 'pending', attempts = 0, priority = 1, firstQueuedAt = '2026-08-01T00:00:00Z') => ({
  key,
  source: 'olx',
  targetPriority: priority,
  askingPrice: 10,
  firstQueuedAt,
  bundleTargets: [{ query: key, platform: 'PS2', quantity: 1, expectedProductKind: 'game' }],
  retry: {
    state,
    attempts,
    lastAttemptAt: attempts ? firstQueuedAt : null,
    nextEligibleRetryAt: null
  }
});

const fresh = item('fresh', 'pending', 0, 100, schedulerNow);
const oldNever = Array.from({ length: 20 }, (_, index) => item(`old-${index}`));
const cexDebt = Array.from({ length: 10 }, (_, index) => item(`cex-${index}`, 'cex-budget-deferral', 1));
const transient = Array.from({ length: 5 }, (_, index) => item(`transient-${index}`, 'transient-http-error', 1));
const partial = Array.from({ length: 5 }, (_, index) => item(`partial-${index}`, 'partial-bundle-coverage', 1));
const selection = selectEligibleQueueWork(
  [fresh, ...oldNever, ...cexDebt, ...transient, ...partial],
  20,
  schedulerNow,
  new Set(['fresh'])
);
assert.ok(selection.items.includes(fresh), 'current-run work is protected');
assert.equal(selection.metrics.currentRunPrioritySelected, 1);
assert.ok(selection.metrics.olderNeverAttemptedSelected > 0);
assert.ok(selection.items.some((entry) => entry.retry.state === 'cex-budget-deferral'));
assert.ok(selection.items.some((entry) => entry.retry.state === 'transient-http-error'));
assert.ok(selection.items.some((entry) => entry.retry.state === 'partial-bundle-coverage'));
assert.equal(selection.metrics.pricechartingRetryEligible, 0);
assert.equal(selection.metrics.pricechartingRetrySelected, 0);
assert.equal(selection.metrics.pricechartingRetryReservedCapacity, 0);
assert.equal(selection.metrics.byRetryState['pricecharting-budget-deferral'], undefined);

const capacityQueue = {
  items: {
    selected: item('selected'),
    deferred: { ...item('deferred'), capacityDeferralCountBeforeFirstAttempt: 2 },
    attempted: item('attempted', 'cex-budget-deferral', 1)
  }
};
recordCapacityDeferrals(capacityQueue, Object.values(capacityQueue.items), [capacityQueue.items.selected]);
assert.equal(capacityQueue.items.deferred.capacityDeferralCountBeforeFirstAttempt, 3);
assert.equal(capacityQueue.items.selected.capacityDeferralCountBeforeFirstAttempt ?? 0, 0);
assert.equal(capacityQueue.items.attempted.capacityDeferralCountBeforeFirstAttempt ?? 0, 0);

const future = item('future');
future.retry.nextEligibleRetryAt = '2026-09-05T00:00:00Z';
assert.equal(retryIsEligible(future, schedulerNow), false);
assert.equal(retryIsEligible(future, '2026-09-05T00:00:00Z'), true);

const bundleFullCexNoPc = {
  isBundle: true,
  lookups: [{ match: {} }, { match: {} }],
  valuation: {
    conservativeReferenceEur: 40,
    coverage: { targetCount: 2, cexExactCount: 2, pricechartingUsableCount: 0 }
  }
};
assert.equal(outcomeFor(bundleFullCexNoPc), 'fully-valued',
  'missing PriceCharting coverage cannot keep a fully covered CeX bundle in retry');

const bundlePartialCex = {
  isBundle: true,
  lookups: [{ match: {} }, { match: null }],
  valuation: {
    conservativeReferenceEur: null,
    coverage: { targetCount: 2, cexExactCount: 1, pricechartingUsableCount: 2 }
  }
};
assert.equal(outcomeFor(bundlePartialCex), 'partial-bundle-coverage',
  'genuinely partial CeX bundles still retry');
assert.equal(outcomeFor({
  isBundle: false,
  lookups: [{ deferred: true }],
  valuation: { coverage: { targetCount: 1, cexExactCount: 0 } }
}), 'cex-budget-deferral');
assert.equal(outcomeFor({
  isBundle: false,
  lookups: [{ error: 'HTTP 503' }],
  valuation: { coverage: { targetCount: 1, cexExactCount: 0 } }
}), 'transient-http-error');

const partialItem = {
  key: 'partial-progress',
  source: 'vinted',
  retry: {
    state: 'partial-bundle-coverage',
    attempts: 1,
    reasonAttempts: { 'partial-bundle-coverage': 1 },
    previousCexExactCount: 1,
    previousPricechartingUsableCount: 99,
    coverageVectorEstablished: true,
    partialNoProgressAttempts: 1
  }
};
const partialQueue = { items: { [partialItem.key]: partialItem }, snapshots: {} };
recordOutcome(partialQueue, partialItem, {
  valuation: { coverage: { cexExactCount: 2, pricechartingUsableCount: 0 } }
}, 'partial-bundle-coverage', '2026-09-04T18:00:00Z');
assert.equal(partialQueue.items[partialItem.key].retry.partialNoProgressAttempts, 0,
  'CeX progress resets partial retry debt regardless of PriceCharting movement');
assert.equal(partialQueue.items[partialItem.key].retry.previousCexExactCount, 2);
assert.equal(partialQueue.items[partialItem.key].retry.previousPricechartingUsableCount, undefined);

const stalledItem = {
  key: 'partial-stalled',
  source: 'vinted',
  retry: {
    state: 'partial-bundle-coverage',
    attempts: 1,
    reasonAttempts: { 'partial-bundle-coverage': 1 },
    previousCexExactCount: 1,
    coverageVectorEstablished: true,
    partialNoProgressAttempts: 0
  }
};
const stalledQueue = { items: { [stalledItem.key]: stalledItem }, snapshots: {} };
for (let attempt = 0; attempt < 3; attempt += 1) {
  const current = stalledQueue.items[stalledItem.key];
  recordOutcome(stalledQueue, current, {
    valuation: { coverage: { cexExactCount: 1, pricechartingUsableCount: 99 } }
  }, 'partial-bundle-coverage', `2026-09-0${attempt + 1}T00:00:00Z`);
}
assert.equal(stalledQueue.items[stalledItem.key], undefined);
assert.equal(stalledQueue.snapshots[stalledItem.key].state, 'deliberately-unknown');
assert.equal(stalledQueue.snapshots[stalledItem.key].listing.terminalReason, 'partial-bundle-coverage-no-progress');

const transientItem = { key: 'transient', source: 'olx', retry: { state: 'pending', attempts: 0, reasonAttempts: {} } };
const transientQueue = { items: { transient: transientItem }, snapshots: {} };
for (let attempt = 0; attempt < 4; attempt += 1) {
  recordOutcome(transientQueue, transientQueue.items.transient, { cexHttpAttempts: 1 },
    'transient-http-error', `2026-09-0${attempt + 1}T00:00:00Z`);
}
assert.equal(transientQueue.items.transient.retry.state, 'transient-exhausted');
assert.equal(transientQueue.items.transient.retry.reasonAttempts['transient-http-error'], 4);
assert.ok(transientQueue.items.transient.retry.nextEligibleRetryAt);

const cexWork = fairCexLookupWork([
  { ...fresh, isBundle: true, bundleTargets: [{ query: 'fresh-1', platform: 'PS2' }, { query: 'fresh-2', platform: 'PS2' }] },
  { ...cexDebt[0], isBundle: true, bundleTargets: [{ query: 'retry', platform: 'PS2' }] }
], new Set(['fresh']));
assert.equal(cexWork[0].item.key, 'fresh');
assert.equal(cexWork[1].item.key, 'fresh', 'current-run first evaluation dispatches before retry lanes');
assert.equal(cexWork[2].item.key, cexDebt[0].key);

const policyListing = {
  source: 'olx',
  id: 'policy-change',
  url: 'https://example.test/policy-change',
  title: 'Same Game',
  description: 'Same description',
  platform: 'PS2',
  price: 10,
  currency: 'EUR',
  isBundle: false,
  sourceTriage: {}
};
const raw = { fetchedAt: '2026-09-04T00:00:00Z' };
const targets = [{ query: 'Same Game', platform: 'PS2' }];
const feedback = { listings: {} };
const policyA = queuedListing('olx', raw, policyListing, targets, feedback, schedulerNow, 'policy-A');
const policyQueue = mergeQueue({}, [policyA], schedulerNow);
recordOutcome(policyQueue, policyA, {
  ...policyListing,
  valuation: { conservativeReferenceEur: 20 }
}, 'fully-valued', '2026-09-04T18:01:00Z');
const policyB = queuedListing('olx', raw, policyListing, targets, feedback, schedulerNow, 'policy-B');
const reopened = mergeQueue(policyQueue, [policyB], '2026-09-04T19:00:00Z');
assert.equal(reopened.snapshots['olx:policy-change'], undefined);
assert.equal(reopened.items['olx:policy-change'].valuationReportPolicyVersion, 'policy-B');
assert.equal(reopened.items['olx:policy-change'].retry.attempts, 0);
assert.equal(reopened.snapshotHistory['olx:policy-change'].length, 1);
assert.equal(reopened.snapshotHistory['olx:policy-change'][0].historicalSnapshotVersion, 1);
assert.equal(reopened.snapshotHistory['olx:policy-change'][0].listing.source, 'olx');

const serializable = JSON.stringify(reopened);
assert.doesNotMatch(serializable, /currentRunPriorityKeys/);
assert.doesNotMatch(serializable, /pricecharting-budget-deferral/,
  'new normalized queue state cannot persist retired PriceCharting debt');

console.log('Marketplace valuation queue local-first scheduler tests passed.');
