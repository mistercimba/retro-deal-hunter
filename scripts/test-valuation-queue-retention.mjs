import assert from 'node:assert/strict';

import {
  FULL_SNAPSHOT_RETENTION_DAYS, SNAPSHOT_RETENTION_DAYS, MARKETPLACE_VALUATION_OBSERVATION_VERSION,
  isCompactSnapshot, mergeQueue, retainSnapshots
} from './marketplace-valuation-queue.mjs';
import { buildMarketplaceValuationReportView } from './marketplace-valuation-report-view.mjs';
import { VALUATION_REPORT_POLICY_VERSION } from './valuation-report-policy.mjs';

const NOW = '2026-12-29T12:00:00.000Z';
const daysAgo = (days) => new Date(Date.parse(NOW) - days * 24 * 60 * 60 * 1000).toISOString();
const timing = { version: 1, firstDirectObservedAt: '2026-09-01T00:00:00Z' };
const snapshot = (id, days, extra = {}) => ({
  state: 'fully-valued', finalizedAt: daysAgo(days),
  observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
  valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION,
  observationFingerprint: `fp-${id}`, dealTiming: timing,
  listing: { source: 'olx', id, title: id, price: 10, lookups: [{ query: id }], description: 'long' },
  valuation: { conservativeReferenceEur: 20 }, retry: { attempts: 1 }, ...extra
});
const queue = (snapshots, snapshotHistory = {}) => ({ version: 5, items: {}, snapshots, snapshotHistory });
const seen = (id, fingerprint = `fp-${id}`) => ({ key: `olx:${id}`, observationFingerprint: fingerprint, retry: {} });
const reportIds = (value) => buildMarketplaceValuationReportView({ valuationQueue: value }).map((listing) => listing.id);

const input = queue({
  'olx:recent': snapshot('recent', 2),
  'olx:limit': snapshot('limit', FULL_SNAPSHOT_RETENTION_DAYS),
  'olx:old': snapshot('old', FULL_SNAPSHOT_RETENTION_DAYS + 1),
  'olx:on-sale': snapshot('on-sale', 170),
  'olx:unknown': snapshot('unknown', 0, { state: 'deliberately-unknown' }),
  'olx:old-policy': snapshot('old-policy', 2, { valuationReportPolicyVersion: 'older' }),
  'olx:undated': snapshot('undated', 0, { finalizedAt: null }),
  'olx:gone': snapshot('gone', SNAPSHOT_RETENTION_DAYS + 1)
}, {
  'olx:recent': [snapshot('recent', SNAPSHOT_RETENTION_DAYS + 1), snapshot('recent', 40)],
  'olx:gone': [snapshot('gone', SNAPSHOT_RETENTION_DAYS + 1)]
});
const recentBefore = structuredClone(input.snapshots['olx:recent']);
const merged = mergeQueue(input, [seen('on-sale'), seen('unknown')], NOW);

assert.deepEqual(merged.snapshots['olx:recent'], recentBefore, 'a current valuation is kept untouched');
for (const id of ['limit', 'on-sale', 'undated']) {
  assert.equal(isCompactSnapshot(merged.snapshots[`olx:${id}`]), false, `${id} stays in full`);
}
for (const id of ['old', 'unknown', 'old-policy']) {
  const compact = merged.snapshots[`olx:${id}`];
  assert.equal(isCompactSnapshot(compact), true, `${id} is compacted`);
  assert.equal(compact.observationFingerprint, `fp-${id}`);
  assert.deepEqual(compact.dealTiming, timing, 'Deal Recall timing survives');
  assert.equal(compact.listing.lookups, undefined);
}
assert.equal(merged.snapshots['olx:gone'], undefined);
assert.equal(merged.snapshotHistory['olx:gone'], undefined);
assert.equal(merged.snapshotHistory['olx:recent'].length, 1);

assert.deepEqual(reportIds(merged).sort(), ['limit', 'on-sale', 'recent', 'undated'],
  'a compact record never reaches the report as an empty valuation');

// The same listing found again is still recognised, so it is not valued (or alerted) twice.
const later = mergeQueue(merged, [seen('old'), seen('unknown'), seen('recent')], NOW);
assert.deepEqual(later.items, {});
assert.equal(later.snapshots['olx:old'].lastSeenAt, NOW);

// A changed listing (new price, for example) is valued again, as before.
const changed = mergeQueue(later, [seen('old', 'fp-new')], NOW);
assert.ok(changed.items['olx:old']);
assert.equal(changed.snapshots['olx:old'], undefined);
assert.equal(changed.snapshotHistory['olx:old'].length, 1);

// Running again changes nothing.
const again = structuredClone(changed);
assert.deepEqual(retainSnapshots(again, NOW), structuredClone(changed));

console.log('Valuation queue retention tests passed.');
