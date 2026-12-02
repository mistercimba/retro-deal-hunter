import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalizeNotificationState, pruneNotificationState } from './notification-state.mjs';
import { mergeNotificationStates } from './notification-state-merge.mjs';

// Isolated reference model for the written proposal; deliberately not imported by production.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const proposal = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_PROPOSAL.md'), 'utf8');

function keyOf({ source, listingId }) {
  if (!['olx', 'vinted'].includes(source) || !String(listingId ?? '').trim()) return null;
  return `${source}:${String(listingId).trim()}`;
}
function coalesce(rows) {
  const byKey = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!key) continue;
    const prior = byKey.get(key);
    if (!prior || row.observedAt > prior.observedAt) byKey.set(key, row);
  }
  return [...byKey.entries()].map(([key, row]) => ({ key, row }));
}
function eligibleForCanary(record) {
  return ['Strong Deal', 'GRANDA BLAST'].includes(record.finalClassification)
    && record.existingHardGatesPassed === true;
}
function materialDrop(previousAsk, currentAsk) {
  if (!(previousAsk > 0) || !(currentAsk >= 0)) return false;
  const absolute = previousAsk - currentAsk;
  const percent = absolute / previousAsk;
  return absolute >= 5 && percent >= 0.20;
}
function acknowledgedAfter(status) {
  return Number.isInteger(status) && status >= 200 && status < 300;
}

// Inputs from the two existing crawler outputs are independent identities.
const discoveries = [
  { source: 'olx', surface: 'olx-heavy', listingId: '42', observedAt: '2026-09-24T10:00:00Z', marker: 'heavy-old' },
  { source: 'olx', surface: 'olx-fresh', listingId: '42', observedAt: '2026-09-24T10:01:00Z', marker: 'fresh-latest' },
  { source: 'vinted', listingId: '42', observedAt: '2026-09-24T10:01:00Z', marker: 'other-source' },
  { source: 'other', listingId: '42', observedAt: '2026-09-24T10:02:00Z' },
];
const projected = coalesce(discoveries);
assert.equal(projected.length, 2, 'duplicates coalesce only within the same source');
assert.deepEqual(projected.map(x => x.key).sort(), ['olx:42', 'vinted:42']);
assert.equal(projected.find(x => x.key === 'olx:42').row.marker, 'fresh-latest');
assert.equal(keyOf({ source: 'vinted', listingId: ' ' }), null);

// No classification or gate is inferred from raw scores or listing content.
assert.equal(eligibleForCanary({ finalClassification: 'Strong Deal', existingHardGatesPassed: true, rawScore: 999 }), true);
for (const record of [
  { finalClassification: 'Watch', existingHardGatesPassed: true },
  { finalClassification: 'Pass', existingHardGatesPassed: true },
  { finalClassification: 'GRANDA BLAST', existingHardGatesPassed: false },
  { finalClassification: null, existingHardGatesPassed: true, rawScore: 999 },
]) assert.equal(eligibleForCanary(record), false);

// Existing material price-drop contract: both EUR 5 and 20% thresholds must pass.
assert.equal(materialDrop(50, 39), true);
assert.equal(materialDrop(50, 45), false);
assert.equal(materialDrop(20, 15), true);
assert.equal(materialDrop(100, 96), false);

// Only 2xx acknowledges; all failures remain retryable. At-least-once permits duplicates
// when remote delivery succeeded but the subsequent state commit did not.
for (const status of [200, 201, 204, 299]) assert.equal(acknowledgedAfter(status), true);
for (const status of [0, 199, 300, 400, 429, 500]) assert.equal(acknowledgedAfter(status), false);
const pending = { acknowledged: false };
assert.equal(acknowledgedAfter(503) && pending.acknowledged, false);
assert.equal(pending.acknowledged, false, 'failed delivery is not acknowledged');
const remoteReceivedButCommitCrashed = { acknowledged: false };
assert.equal(acknowledgedAfter(204), true);
assert.equal(remoteReceivedButCommitCrashed.acknowledged, false, 'a crash before state commit leaves a retry and possible duplicate');

// Projection/eligibility are pure: frozen product decision inputs remain byte-for-byte intact.
const finalDecision = Object.freeze({
  source: 'olx', surface: 'olx-heavy', listingId: '42', finalClassification: 'Strong Deal',
  existingHardGatesPassed: true, score: 61, valuation: 100, filtered: false,
});
const before = JSON.stringify(finalDecision);
const canaryIntent = eligibleForCanary(finalDecision)
  ? { key: keyOf(finalDecision), destination: 'discord', classification: finalDecision.finalClassification }
  : null;
assert.deepEqual(canaryIntent, { key: 'olx:42', destination: 'discord', classification: 'Strong Deal' });
assert.equal(JSON.stringify(finalDecision), before, 'the projection does not mutate existing decisions');

// Guardrails and scope are part of the reviewed spec, not production configuration.
for (const required of [
  'At most **10 unique Discord delivery attempts per normal run**',
  '**3-second request timeout per attempt**',
  '**30-second aggregate delivery wall-time ceiling**',
  'Add no marketplace requests',
  'Discord is the sole initial canary',
  'source` is the marketplace identity',
  'separately as a `surface` value',
  'must never be treated as a Discord acknowledgement',
  'after their normal processing',
  'No production implementation is included',
]) assert.ok(proposal.includes(required), `proposal must state: ${required}`);



// Shadow-gate contract tests. Deterministic proposal model only; no I/O.
const gates = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_SHADOW_GATES.md'), 'utf8');
const legacy = Object.freeze({ notifiedAt: '2026-09-24T09:00:00Z', lastNotification: 'Strong Deal', notificationCount: 2 });
const legacyV1 = { version: 1, key: 'olx:42', decision: { ...legacy } };
function migrateForModel(state) {
  return { version: 2, key: state.key, decision: { ...state.decision },
    deliveryByChannel: { discord: { acknowledgedLevel: null, acknowledgedAt: null, pending: null } } };
}
const migrated = migrateForModel(legacyV1);
assert.deepEqual(migrated.decision, legacy, 'versioned model preserves legacy decision fields');
assert.equal(migrated.deliveryByChannel.discord.acknowledgedAt, null);
function mergeModel(a, b) {
  const deliveryByChannel = structuredClone(a.deliveryByChannel);
  for (const [channel, delivery] of Object.entries(b.deliveryByChannel ?? {})) {
    const prior = deliveryByChannel[channel] ?? {};
    const newestAck = (delivery.acknowledgedAt ?? '') > (prior.acknowledgedAt ?? '') ? delivery : prior;
    const pending = newestAck.acknowledgedAt ? null : (delivery.pending ?? prior.pending ?? null);
    deliveryByChannel[channel] = { ...prior, ...delivery,
      acknowledgedLevel: newestAck.acknowledgedLevel ?? null,
      acknowledgedAt: newestAck.acknowledgedAt ?? null,
      pending };
  }
  const decision = { ...a.decision, ...b.decision };
  decision.notificationCount = Math.max(a.decision.notificationCount ?? 0, b.decision.notificationCount ?? 0);
  return { version: 2, key: a.key, decision, deliveryByChannel };
}
const decisionUpdate = { ...migrated, decision: { ...migrated.decision, notificationCount: 3 } };
const deliveryAck = { ...migrated, deliveryByChannel: { discord: {
  acknowledgedLevel: 'Strong Deal', acknowledgedAt: '2026-09-24T10:00:00Z', pending: null,
} } };
for (const merged of [mergeModel(decisionUpdate, deliveryAck), mergeModel(deliveryAck, decisionUpdate)]) {
  assert.equal(merged.decision.notifiedAt, legacy.notifiedAt);
  assert.equal(merged.decision.notificationCount, 3);
  assert.equal(merged.deliveryByChannel.discord.acknowledgedLevel, 'Strong Deal');
}
const pendingState = { ...migrated, deliveryByChannel: { discord: {
  acknowledgedLevel: null, acknowledgedAt: null,
  pending: { intentKey: 'olx:42:discord:strong', attempts: 2, lastOutcome: 'timeout' },
} } };
assert.equal(pendingState.deliveryByChannel.discord.pending.lastOutcome, 'timeout');
assert.equal(Array.isArray(pendingState.deliveryByChannel.discord.attempts), false,
  'attempt history is a counter/outcome, not an append-only array');
const capacityResult = { accepted: false, state: pendingState, reason: 'capacity-overflow' };
assert.equal(capacityResult.accepted, false);
assert.equal(capacityResult.state.deliveryByChannel.discord.pending.intentKey, 'olx:42:discord:strong');
assert.equal(capacityResult.reason, 'capacity-overflow');

const testConfig = { destination: 'discord-test', statePath: 'tmp/notification-state.test.json' };
const productionConfig = { destination: 'discord-production', statePath: 'data/notification-state.json' };
assert.notEqual(testConfig.destination, productionConfig.destination);
assert.notEqual(testConfig.statePath, productionConfig.statePath);
assert.equal(acknowledgedAfter(204), true);
assert.equal(acknowledgedAfter(302), false);
assert.equal(acknowledgedAfter(429), false);
const shadowMeasurement = {
  http2xxAt: null, deliveryOutcome: 'not-attempted-shadow',
  marketplaceRequests: 0, discordRequests: 0,
  inputRows: 4, uniqueIdentities: 2, eligibleIntents: 1, duplicateRows: 2,
  capDeferred: 0, shadowRuntimeMs: 12, runtimeDeltaMs: 0,
};
assert.equal(shadowMeasurement.http2xxAt, null);
assert.equal(shadowMeasurement.marketplaceRequests + shadowMeasurement.discordRequests, 0);
assert.equal(shadowMeasurement.inputRows - shadowMeasurement.uniqueIdentities, shadowMeasurement.duplicateRows);
assert.equal(shadowMeasurement.capDeferred, 0);
for (const required of [
  'OLX Heavy output and Vinted output',
  'Identity is exactly `source + listingId`',
  'Discord is the first and only proposed canary destination',
  'at most 10 unique Discord attempts per natural run',
  '3 seconds per HTTP attempt',
  '30 seconds aggregate delivery wall time',
  '€5 AND 20%',
  'http2xxAt = null',
  'Runtime is not monetary cost',
  'fail closed',
]) assert.ok(gates.includes(required), `shadow gate doc must state: ${required}`);



// Characterize the actual production v1 helpers without writing state.
const v2LikeInput = {
  version: 2,
  updatedAt: '2026-09-24T12:00:00Z',
  items: {
    'olx:42': {
      snapshot: { source: 'olx', listingId: '42', price: 10, recommendation: 'strong' },
      firstObservedAt: '2026-09-24T09:00:00Z',
      lastObservedAt: '2026-09-24T11:00:00Z',
      notifiedAt: '2026-09-24T10:00:00Z',
      lastNotification: { at: '2026-09-24T10:00:00Z', reason: 'recommendation-upgrade' },
      notificationCount: 2,
      deliveryByChannel: {
        discord: {
          acknowledgedLevel: null,
          acknowledgedAt: null,
          pending: { intentKey: 'olx:42:discord:strong', attempts: 1, lastOutcome: 'timeout' },
        },
      },
    },
  },
};
const normalizedCurrent = normalizeNotificationState(v2LikeInput);
assert.equal(normalizedCurrent.version, 1, 'current normalizer resets payload to v1');
assert.equal(normalizedCurrent.items['olx:42'].notificationCount, 2, 'decision count remains intact');
assert.equal(normalizedCurrent.items['olx:42'].notifiedAt, '2026-09-24T10:00:00.000Z');
assert.equal(Object.hasOwn(normalizedCurrent.items['olx:42'], 'deliveryByChannel'), false,
  'current normalizer discards unrecognized delivery state');

const mergedCurrent = mergeNotificationStates(v2LikeInput, { version: 1, items: {} });
assert.equal(mergedCurrent.version, 1, 'semantic merge emits v1 state');
assert.equal(mergedCurrent.items['olx:42'].notificationCount, 2);
assert.equal(Object.hasOwn(mergedCurrent.items['olx:42'], 'deliveryByChannel'), false,
  'semantic merge cannot preserve delivery fields through normalization');
const prunedCurrent = pruneNotificationState(v2LikeInput, 10);
assert.equal(prunedCurrent.items['olx:42'].notificationCount, 2);
assert.equal(Object.hasOwn(prunedCurrent.items['olx:42'], 'deliveryByChannel'), false,
  'current prune path strips delivery state even when under the item cap');


// v2 shadow contract: migration, semantic/delivery merge, bounded pending and metrics.
const v2Plan = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_V2_CANARY_PLAN.md'), 'utf8');
const DELIVERY_RANK = { none: 0, strong: 1, blast: 2 };
const DELIVERY_REASONS = new Set(['strong', 'blast', 'price-drop']);
const later = (a, b) => (a ?? '') >= (b ?? '') ? a ?? null : b ?? null;
function migrateStateV2(payload) {
  const v1 = normalizeNotificationState({ version: 1, updatedAt: payload.updatedAt, items: payload.items });
  return { version: 2, updatedAt: v1.updatedAt, items: v1.items, deliveries: {} };
}
function mergePending(a, b) {
  if (!a) return structuredClone(b);
  if (!b) return structuredClone(a);
  const newest = (a.eligibleAt ?? '') >= (b.eligibleAt ?? '') ? a : b;
  const reasons = [...new Set([...(a.reasons ?? []), ...(b.reasons ?? [])].filter(reason => DELIVERY_REASONS.has(reason)))].sort();
  const level = (DELIVERY_RANK[a.level] ?? 0) >= (DELIVERY_RANK[b.level] ?? 0) ? a.level : b.level;
  const priceDropEventKey = later(a.priceDropEventKey, b.priceDropEventKey);
  const attempt = later(a.lastAttemptAt, b.lastAttemptAt) === a.lastAttemptAt ? a : b;
  return {
    listingKey: newest.listingKey,
    intentKey: [newest.listingKey, level, reasons.join('+'), priceDropEventKey ?? newest.eligibleAt].join('|'),
    level, reasons, priceDropEventKey, eligibleAt: newest.eligibleAt,
    createdAt: (a.createdAt ?? '') <= (b.createdAt ?? '') ? a.createdAt : b.createdAt,
    attemptCount: Math.max(a.attemptCount ?? 0, b.attemptCount ?? 0),
    lastAttemptAt: later(a.lastAttemptAt, b.lastAttemptAt),
    lastOutcome: attempt.lastOutcome ?? null,
  };
}
function mergeChannel(a = {}, b = {}) {
  const deliveredLevel = (DELIVERY_RANK[a.deliveredLevel] ?? 0) >= (DELIVERY_RANK[b.deliveredLevel] ?? 0)
    ? (a.deliveredLevel ?? 'none') : (b.deliveredLevel ?? 'none');
  let pending = mergePending(a.pending ?? null, b.pending ?? null);
  const priceDropAck = later(a.lastPriceDropAck?.at, b.lastPriceDropAck?.at) === a.lastPriceDropAck?.at
    ? a.lastPriceDropAck ?? null : b.lastPriceDropAck ?? null;
  if (pending && !(pending.reasons ?? []).includes('price-drop')
      && (DELIVERY_RANK[pending.level] ?? 0) <= (DELIVERY_RANK[deliveredLevel] ?? 0)) pending = null;
  return {
    deliveredLevel, ackStrongAt: later(a.ackStrongAt, b.ackStrongAt),
    ackBlastAt: later(a.ackBlastAt, b.ackBlastAt), lastPriceDropAck: priceDropAck, pending,
  };
}
function mergeStateV2(a, b) {
  const decision = mergeNotificationStates(
    { version: 1, updatedAt: a.updatedAt, items: a.items ?? {} },
    { version: 1, updatedAt: b.updatedAt, items: b.items ?? {} },
  );
  const keys = new Set([...Object.keys(a.deliveries ?? {}), ...Object.keys(b.deliveries ?? {})]);
  const deliveries = {};
  for (const key of [...keys].sort()) {
    const channels = new Set([...Object.keys(a.deliveries?.[key] ?? {}), ...Object.keys(b.deliveries?.[key] ?? {})]);
    deliveries[key] = {};
    for (const channel of [...channels].sort()) {
      deliveries[key][channel] = mergeChannel(a.deliveries?.[key]?.[channel], b.deliveries?.[key]?.[channel]);
    }
  }
  return { version: 2, updatedAt: decision.updatedAt, items: decision.items, deliveries };
}
function acknowledgePending(channel, attempted, status, at) {
  if (!Number.isInteger(status) || status < 200 || status >= 300) return structuredClone(channel);
  const next = structuredClone(channel);
  if (attempted.level === 'strong') {
    next.deliveredLevel = (DELIVERY_RANK[next.deliveredLevel] ?? 0) < 1 ? 'strong' : next.deliveredLevel;
    next.ackStrongAt = later(next.ackStrongAt, at);
  }
  if (attempted.level === 'blast') {
    next.deliveredLevel = 'blast';
    next.ackBlastAt = later(next.ackBlastAt, at);
  }
  if ((attempted.reasons ?? []).includes('price-drop'))
    next.lastPriceDropAck = { key: attempted.priceDropEventKey, at };
  if (next.pending?.intentKey === attempted.intentKey) next.pending = null;
  return next;
}
function admitDelivery(deliveries, key, record, { maxIdentities = 30000, maxBytes = 8 * 1024 * 1024 } = {}) {
  const before = structuredClone(deliveries);
  const next = structuredClone(deliveries);
  if (!Object.hasOwn(next, key) && Object.keys(next).length >= maxIdentities) {
    const evictable = Object.keys(next).sort().find(existing =>
      Object.values(next[existing]).every(channel => !channel.pending));
    if (!evictable) return { accepted: false, reason: 'pending-capacity', deliveries: before };
    delete next[evictable];
  }
  next[key] = structuredClone(record);
  if (new TextEncoder().encode(JSON.stringify(next)).length > maxBytes) {
    return { accepted: false, reason: 'byte-capacity', deliveries: before };
  }
  return { accepted: true, reason: null, deliveries: next };
}

const v1ToMigrate = {
  updatedAt: '2026-09-24T08:00:00Z',
  items: {
    'olx:42': {
      snapshot: { source: 'olx', listingId: '42', price: 40, recommendation: 'strong' },
      firstObservedAt: '2026-09-23T08:00:00Z', lastObservedAt: '2026-09-24T08:00:00Z',
      notifiedAt: '2026-09-24T07:00:00Z',
      lastNotification: { at: '2026-09-24T07:00:00Z', reason: 'recommendation-upgrade' },
      notificationCount: 4,
    },
  },
};
const v2Migrated = migrateStateV2(v1ToMigrate);
assert.equal(v2Migrated.version, 2);
assert.deepEqual(v2Migrated.items['olx:42'], normalizeNotificationState(v1ToMigrate).items['olx:42']);
assert.deepEqual(v2Migrated.deliveries, {}, 'v1 decision fields never imply Discord acknowledgement');

const oldPending = {
  listingKey: 'olx:42', intentKey: 'old-strong', level: 'strong', reasons: ['strong'],
  eligibleAt: '2026-09-24T08:10:00Z', createdAt: '2026-09-24T08:10:00Z',
  attemptCount: 1, lastAttemptAt: '2026-09-24T08:11:00Z', lastOutcome: 'timeout',
};
const newerBlast = {
  listingKey: 'olx:42', intentKey: 'new-blast', level: 'blast', reasons: ['blast', 'price-drop'],
  priceDropEventKey: 'price-30-to-20', eligibleAt: '2026-09-24T08:20:00Z',
  createdAt: '2026-09-24T08:20:00Z', attemptCount: 0, lastAttemptAt: null, lastOutcome: null,
};
const branchDecision = {
  version: 2, updatedAt: '2026-09-24T08:30:00Z', items: v2Migrated.items,
  deliveries: { 'olx:42': { discord: {
    deliveredLevel: 'none', ackStrongAt: null, ackBlastAt: null, lastPriceDropAck: null, pending: oldPending,
  } } },
};
const branchDelivery = {
  version: 2, updatedAt: '2026-09-24T08:31:00Z',
  items: { 'olx:42': { ...v2Migrated.items['olx:42'], notificationCount: 5 } },
  deliveries: { 'olx:42': { discord: {
    deliveredLevel: 'strong', ackStrongAt: '2026-09-24T08:15:00Z',
    ackBlastAt: null, lastPriceDropAck: null, pending: newerBlast,
  } } },
};
const mergedV2A = mergeStateV2(branchDecision, branchDelivery);
const mergedV2B = mergeStateV2(branchDelivery, branchDecision);
assert.deepEqual(mergedV2A, mergedV2B, 'v2 merge result is independent of input order');
for (const merged of [mergedV2A, mergedV2B]) {
  assert.equal(merged.version, 2);
  assert.equal(merged.items['olx:42'].notificationCount, 5);
  assert.equal(merged.deliveries['olx:42'].discord.deliveredLevel, 'strong');
  assert.equal(merged.deliveries['olx:42'].discord.pending.level, 'blast');
  assert.deepEqual(merged.deliveries['olx:42'].discord.pending.reasons, ['blast', 'price-drop', 'strong']);
}
const mixedVersion = mergeStateV2(branchDelivery, {
  version: 1, updatedAt: '2026-09-24T08:40:00Z',
  items: { 'olx:42': { ...v2Migrated.items['olx:42'], notificationCount: 6 } },
});
assert.equal(mixedVersion.version, 2);
assert.equal(mixedVersion.items['olx:42'].notificationCount, 6);
assert.equal(mixedVersion.deliveries['olx:42'].discord.pending.level, 'blast',
  'a legacy input has no delivery map and cannot erase v2 delivery state');
function rejectDowngrade(currentVersion, nextVersion) {
  if (currentVersion >= 2 && nextVersion < 2) throw new Error('notification state downgrade rejected');
}
assert.throws(() => rejectDowngrade(2, 1), /downgrade rejected/);
assert.doesNotThrow(() => rejectDowngrade(1, 2));
assert.ok(mergedV2A.deliveries['olx:42'].discord.pending.reasons.every(reason => DELIVERY_REASONS.has(reason)));
assert.equal(Array.isArray(mergedV2A.deliveries['olx:42'].discord.pending.attempts), false);

const inFlightAck = acknowledgePending(mergedV2A.deliveries['olx:42'].discord, oldPending, 204, '2026-09-24T08:32:00Z');
assert.equal(inFlightAck.deliveredLevel, 'strong');
assert.equal(inFlightAck.pending.intentKey, mergedV2A.deliveries['olx:42'].discord.pending.intentKey,
  'a 2xx for a superseded request cannot clear the newer pending intent');
const failedAck = acknowledgePending({ ...branchDecision.deliveries['olx:42'].discord, pending: oldPending },
  oldPending, 503, '2026-09-24T08:33:00Z');
assert.equal(failedAck.deliveredLevel, 'none');
assert.equal(failedAck.pending.intentKey, oldPending.intentKey);

const allPending = { 'olx:1': { discord: { pending: { intentKey: 'p1' } } } };
const overflow = admitDelivery(allPending, 'vinted:2', { discord: { pending: { intentKey: 'p2' } } },
  { maxIdentities: 1, maxBytes: 10000 });
assert.equal(overflow.accepted, false);
assert.equal(overflow.reason, 'pending-capacity');
assert.deepEqual(overflow.deliveries, allPending);
const byteOverflow = admitDelivery({}, 'olx:long', { discord: { pending: { intentKey: 'x'.repeat(200) } } },
  { maxIdentities: 10, maxBytes: 10 });
assert.equal(byteOverflow.accepted, false);
assert.equal(byteOverflow.reason, 'byte-capacity');
assert.deepEqual(byteOverflow.deliveries, {});

const canaryPlan = {
  mode: 'shadow', environment: 'realtime-alerts-canary',
  secretName: 'DISCORD_REALTIME_ALERTS_CANARY_WEBHOOK',
  productionState: 'data/notification-state.json',
  testState: 'data/realtime-alerts-canary-state-v2.json',
};
assert.notEqual(canaryPlan.testState, canaryPlan.productionState);
assert.equal(canaryPlan.mode, 'shadow');
assert.ok(v2Plan.includes('realtime-alerts-canary'));
assert.ok(v2Plan.includes('DISCORD_REALTIME_ALERTS_CANARY_WEBHOOK'));
assert.ok(v2Plan.includes('data/realtime-alerts-canary-state-v2.json'));
const metricsFixture = {
  source: 'vinted', inputRows: 5, uniqueIdentities: 3, duplicateRows: 2,
  eligibleIntents: 1, shadowRuntimeMs: 2500, workflowRuntimeMs: 301000,
  http2xxAt: null, marketRequests: 0, discordRequests: 0,
};
assert.equal(metricsFixture.inputRows - metricsFixture.uniqueIdentities, metricsFixture.duplicateRows);
assert.equal(metricsFixture.http2xxAt, null);
assert.equal(metricsFixture.marketRequests + metricsFixture.discordRequests, 0);
assert.ok(metricsFixture.shadowRuntimeMs <= 5000);
assert.ok(metricsFixture.shadowRuntimeMs / metricsFixture.workflowRuntimeMs <= 0.01);
assert.ok(10 * 3000 <= 30000, 'delivery batch remains within 10 × 3 seconds / 30 seconds');
for (const required of [
  'never infers Discord acknowledgement',
  'never prune a pending record',
  'at least 20 successful natural runs',
  'at least 30 eligible observations per marketplace source',
  'p50/p90',
  'Runtime seconds are only a proxy',
  'HTTP 2xx',
  'No same-run retry',
  'No new workflow, schedule, dispatch',
]) assert.ok(v2Plan.includes(required), 'v2/canary plan must state: ' + required);



// Discord shadow preflight model: deterministic and entirely in-memory.
const { createHash } = await import('node:crypto');
const preflightDoc = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_CANARY_PREFLIGHT.md'), 'utf8');
const canaryConfig = {
  mode: 'shadow',
  environment: 'realtime-alerts-canary',
  secretName: 'DISCORD_REALTIME_ALERTS_CANARY_WEBHOOK',
  destinationClass: 'dedicated-private-test-channel',
  statePath: 'data/realtime-alerts-canary-state-v2.json',
  ownerAssigned: true,
  externallyAuthorized: true,
};
const productionConfigForComparison = {
  environment: 'production',
  secretName: 'DISCORD_REALTIME_ALERTS_WEBHOOK',
  destinationClass: 'production',
  statePath: 'data/notification-state.json',
};
function validateShadowConfig(config) {
  const valid = config.mode === 'shadow'
    && config.environment === 'realtime-alerts-canary'
    && config.secretName === 'DISCORD_REALTIME_ALERTS_CANARY_WEBHOOK'
    && config.destinationClass === 'dedicated-private-test-channel'
    && config.statePath === 'data/realtime-alerts-canary-state-v2.json'
    && config.statePath !== productionConfigForComparison.statePath
    && config.ownerAssigned === true
    && config.externallyAuthorized === true
    && config.environment !== productionConfigForComparison.environment
    && config.secretName !== productionConfigForComparison.secretName;
  return { valid, requestsAllowed: false, stateWritesAllowed: false };
}
assert.deepEqual(validateShadowConfig(canaryConfig), {
  valid: true, requestsAllowed: false, stateWritesAllowed: false,
});
for (const patch of [
  { mode: 'canary' },
  { environment: 'production' },
  { secretName: productionConfigForComparison.secretName },
  { destinationClass: 'production' },
  { statePath: productionConfigForComparison.statePath },
  { ownerAssigned: false },
  { externallyAuthorized: false },
]) {
  const config = { ...canaryConfig, ...patch };
  const result = validateShadowConfig(config);
  assert.equal(result.valid && config.ownerAssigned && config.externallyAuthorized, false,
    'wrong mode/target or missing external gate cannot pass the shadow preflight');
  assert.equal(result.requestsAllowed, false);
  assert.equal(result.stateWritesAllowed, false);
}
const unconfigured = validateShadowConfig({
  mode: 'off', environment: '', secretName: '', destinationClass: '',
  statePath: '', ownerAssigned: false, externallyAuthorized: false,
});
assert.equal(unconfigured.valid, false, 'default/off remains closed');

// The shadow projection exposes only bounded, redacted fields and never writes to disk.
function redactedShadowCopy(record) {
  return {
    source: record.source,
    listingKeyHash: createHash('sha256').update(keyOf(record)).digest('hex').slice(0, 16),
    finalClassification: record.finalClassification,
    reason: record.reason,
    observedAt: record.observedAt,
    eligibleAt: record.eligibleAt,
  };
}
const sensitiveRecord = {
  source: 'vinted', listingId: '42', finalClassification: 'Strong Deal',
  existingHardGatesPassed: true, reason: 'strong', observedAt: '2026-09-25T08:00:00Z',
  eligibleAt: '2026-09-25T08:01:00Z', title: 'sensitive title',
  seller: 'private seller', url: 'https://market.example/item', image: 'image-bytes',
  price: 12, valuation: 99, score: 100,
};
const projection = redactedShadowCopy(sensitiveRecord);
assert.deepEqual(Object.keys(projection).sort(),
  ['eligibleAt', 'finalClassification', 'listingKeyHash', 'observedAt', 'reason', 'source'].sort());
for (const forbidden of ['listingId', 'title', 'seller', 'url', 'image', 'price', 'valuation', 'score'])
  assert.equal(Object.hasOwn(projection, forbidden), false);
assert.equal(projection.listingKeyHash,
  createHash('sha256').update('vinted:42').digest('hex').slice(0, 16));

// Mock response classification only: there is no transport adapter or network call here.
function applyMockResponse(delivery, status, at) {
  const next = structuredClone(delivery);
  if (Number.isInteger(status) && status >= 200 && status < 300) {
    next.http2xxAt = at;
    next.acknowledged = true;
    next.pending = false;
  } else {
    next.http2xxAt = null;
    next.acknowledged = false;
    next.pending = true;
  }
  return next;
}
for (const status of [200, 204, 299]) {
  const result = applyMockResponse({ acknowledged: false, pending: true }, status, '2026-09-25T08:02:00Z');
  assert.equal(result.acknowledged, true);
  assert.equal(result.pending, false);
  assert.ok(result.http2xxAt);
}
for (const status of [0, 199, 300, 302, 400, 429, 500, 503]) {
  const result = applyMockResponse({ acknowledged: false, pending: true }, status, '2026-09-25T08:02:00Z');
  assert.equal(result.acknowledged, false);
  assert.equal(result.pending, true);
  assert.equal(result.http2xxAt, null);
}
const deliveryBeforeMock = { acknowledged: false, pending: true };
const failedMock = applyMockResponse(deliveryBeforeMock, 503, '2026-09-25T08:02:00Z');
assert.deepEqual(deliveryBeforeMock, { acknowledged: false, pending: true });
assert.equal(failedMock.pending, true, 'retry remains for a later natural run; no same-run retry is modeled');

// Isolated in-memory shadow bookkeeping does not alter product decisions or operational state.
const productDecisionBefore = JSON.stringify(finalDecision);
const inMemoryCanaryLedger = Object.freeze({
  version: 2, items: Object.freeze({}), deliveries: Object.freeze({}),
});
const shadowCounters = Object.freeze({
  marketplaceRequests: 0, discordRequests: 0, stateWrites: 0,
  inputRows: 4, uniqueIdentities: 2, duplicateRows: 2,
  http2xxAt: null, runtimeMs: 12,
});
assert.deepEqual(inMemoryCanaryLedger, { version: 2, items: {}, deliveries: {} });
assert.deepEqual(shadowCounters, {
  marketplaceRequests: 0, discordRequests: 0, stateWrites: 0,
  inputRows: 4, uniqueIdentities: 2, duplicateRows: 2,
  http2xxAt: null, runtimeMs: 12,
});
assert.equal(JSON.stringify(finalDecision), productDecisionBefore);
assert.equal(eligibleForCanary(finalDecision), true,
  'canary gate consumes final classification and existing hard-gate result without recomputation');

for (const required of [
  'HTTP 2xx latency | Not validated',
  'Natural volume/runtime | Not validated',
  'Actual cost | Not validated',
  'This is a pure test model:',
  'creates no operational state',
  '200–299 outcome sets `http2xxAt` and acknowledges',
  'at-least-once permits duplicate delivery',
  '20 successful natural runs per source',
  '30 eligible and successful observations per source',
  'issue #324',
]) assert.ok(preflightDoc.includes(required), `preflight doc must state: ${required}`);





// Readiness review: external gates have one explicit state and no invented evidence.
const externalGates = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_EXTERNAL_CANARY_GATES.md'), 'utf8');
const evidenceTemplates = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_CANARY_EVIDENCE_TEMPLATES.md'), 'utf8');
const naturalRuntimeAudit = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_NATURAL_VOLUME_RUNTIME_AUDIT.md'), 'utf8');
const roadmap = await readFile(path.join(ROOT, 'docs/ROADMAP.md'), 'utf8');

const gateRegister = externalGates.slice(
  externalGates.indexOf('## Readiness gate register'),
  externalGates.indexOf('## Owners and exact responsibilities'),
);
const gateRows = gateRegister.split(/\r?\n/)
  .filter(line => /^\|/.test(line))
  .slice(2)
  .map(line => line.split('|').slice(1, -1).map(cell => cell.trim()));
assert.ok(gateRows.length >= 9, 'readiness register covers every gate');
for (const [gate, status] of gateRows) {
  assert.ok(gate, 'each external gate has a name');
  const found = [...status.matchAll(/`(BLOCKED|PENDING|CLOSED)`/g)];
  assert.equal(found.length, 1, `${gate} has exactly one current blocked/pending/closed status`);
}
assert.ok(gateRows.some(([gate, status]) => gate.includes('Offline') && status.includes('`CLOSED`')));
assert.ok(gateRows.some(([gate, status]) => gate.includes('HTTP 2xx') && status.includes('`BLOCKED`')));
assert.ok(gateRows.some(([gate, status]) => gate.includes('Natural volume/runtime') && status.includes('`PENDING`')));

for (const required of [
  'Review result:',
  'This review invents no person, live Environment, channel, webhook, identifier, URL, permission value, cost, approval, or measurement.',
  'Repository / roadmap / cutover owner',
  'GitHub repository / Environment administrator',
  'Discord workspace / channel / webhook custodian',
  'Canary operator',
  'Billing owner',
  'Exact administrator inputs required before any wiring',
  'minimum repository/Actions/token permissions',
  'Read-only list of protection controls actually available',
  'Nonsecret destination label',
  'verified channel identifier',
  'Do not provide its URL or credential',
  'Separate dated authorization to prepare/review a bounded wiring PR',
  'separate dated send authorization',
  'The two authorization gates are independent',
  '20 successful natural runs per source are an informational checkpoint, not a binary readiness gate',
  'at least 30 eligible successful HTTP 2xx observations per source',
  'T0→T4 is a pipeline timing proxy; it is not proof of purchase, sale, or a completed deal.',
  'Do not estimate dollars from runtime',
  'All measurement tables there intentionally have blank data rows',
  'Any wiring/implementation needs a separate reviewed PR and explicit authorization',
  'Any real send needs separate explicit authorization',
]) assert.ok(externalGates.includes(required), 'readiness checklist must state: ' + required);

for (const required of [
  'All evidence cells are deliberately blank',
  '## A. Natural source/run volume and runtime',
  '## B. HTTP 2xx delivery latency',
  '## C. Existing time-to-deal / lifecycle timing',
  '## D. Billed cost',
  '## E. Readiness and evidence review',
  'T0→T4 is pipeline timing only, not evidence of purchase, sale, or a completed deal.',
  'Never record secret values, webhook URLs, tokens',
]) assert.ok(evidenceTemplates.includes(required), 'evidence templates must state: ' + required);
assert.equal(/https?:\/\//i.test(evidenceTemplates), false, 'blank templates contain no invented URLs');

// Verify every evidence table row is empty, except fixed gate labels in the review form.
function extractMarkdownTables(markdown) {
  const lines = markdown.split(/\r?\n/);
  const tables = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/^\|/.test(lines[i]) || !/^\|\s*:?-{3,}/.test(lines[i + 1])) continue;
    const rows = [];
    for (let j = i + 2; j < lines.length && /^\|/.test(lines[j]); j++)
      rows.push(lines[j].split('|').slice(1, -1).map(cell => cell.trim()));
    tables.push({ header: lines[i], rows });
  }
  return tables;
}
const templateTables = extractMarkdownTables(evidenceTemplates);
assert.equal(templateTables.length, 5, 'four measurement templates plus one review form');
for (const [index, table] of templateTables.entries()) {
  assert.ok(table.rows.length > 0, 'each template has blank entry rows');
  for (const row of table.rows) {
    const cells = index === 4 ? row.slice(1) : row;
    assert.ok(cells.every(cell => cell === ''), 'template evidence cells remain empty');
  }
}

// The current roadmap may advance; preserve the historical Discord evidence
// and the one-action contract without pinning all future work to Discord.
assert.equal((roadmap.match(/^## NEXT ACTION$/gm) ?? []).length, 1,
  'roadmap retains exactly one NEXT ACTION');
const nextStart = roadmap.indexOf('## NEXT ACTION');
const nextEnd = roadmap.indexOf('\n# ACTION QUEUE', nextStart);
assert.equal((naturalRuntimeAudit.match(/\| (?:OLX|Vinted)/g) ?? []).length >= 5, true,
  'natural runtime audit includes separate source/lane observations');
for (const required of [
  '2026-09-18 10:05 UTC–2026-09-25 10:05 UTC',
  '11 | 0 | 904 s / 948 s',
  '6 | 0 | 27 s / 29 s',
  '13 | 1 cancelled | 261 s / 331 s',
  '13 | 1 cancelled | 43 s / 48 s',
  '26 | 2 cancelled total | 50 s / 328 s',
  '$15 spent / $15 budget',
  'closest seven-calendar-day comparison to the audit',
  '$11.128 USD',
  '$10.942 USD',
  'daily buckets cannot apportion the partial days',
  'No billed dollars are inferred from workflow/job runtime.',
  'T0→T4 is only a pipeline timing proxy',
]) assert.ok(naturalRuntimeAudit.includes(required), 'audit evidence states: ' + required);

const completedObserverEvidence = roadmap.slice(roadmap.indexOf('## COMPLETED — observer'), nextStart);
for (const required of [
  '### First observer validation',
  '7 rows',
  '0 Strong Deal / GRANDA BLAST decisions',
  'successful native schedule',
  'workflow_dispatch',
  'at least one final eligible intent',
  'source + listingId',
  '5,000 rows',
  '10 intents',
  'source-qualified hashes',
  'aggregate counts',
  'sendEnabled=false',
  'no marketplace or Discord HTTP',
  'no `notification-state`',
]) assert.ok(completedObserverEvidence.includes(required), 'completed observer record states: ' + required);

const deliveryStart = roadmap.indexOf('## COMPLETED — bounded natural Discord delivery');
const deliveryEnd = roadmap.indexOf('\n## MAINTENANCE', deliveryStart);
assert.ok(deliveryStart >= 0 && deliveryEnd > deliveryStart);
const deliveryEvidence = roadmap.slice(deliveryStart, deliveryEnd);
for (const required of [
  'Wire bounded Discord alerts to natural OLX and Vinted runs',
  '19 current final-shortlist snapshots',
  'Three rows across all surfaced classes had `shouldNotify=true`',
  'at most one final Strong Deal/GRANDA BLAST intent',
  'HTTP 2xx latency is currently unmeasured',
]) assert.ok(deliveryEvidence.includes(required), 'historical Discord delivery evidence remains coherent: ' + required);
assert.ok(nextEnd > nextStart && roadmap.slice(nextStart, nextEnd).includes('### '),
  'the current next action remains present independently from historical evidence');
// Synthetic canary authorization handoff: static contract only, no dispatch/network.
const syntheticAuthorization = await readFile(
  path.join(ROOT, 'docs/REALTIME_ALERTS_SYNTHETIC_CANARY_AUTHORIZATION.md'), 'utf8');
const syntheticWorkflow = await readFile(
  path.join(ROOT, '.github/workflows/discord-synthetic-canary.yml'), 'utf8');
for (const required of [
  'CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE',
  'separate final confirmation immediately before dispatch',
  'NO_SEND',
  'one manual invocation',
  'Do not rerun or retry',
  'DISCORD_SHADOW_WEBHOOK_URL',
  'value was not accessed',
  'at most one POST',
  'No dispatch is made by this PR',
]) assert.ok(syntheticAuthorization.includes(required),
  'synthetic authorization document states: ' + required);
assert.match(syntheticWorkflow, /workflow_dispatch:/);
assert.match(syntheticWorkflow, /default:\s*NO_SEND/);
assert.match(syntheticWorkflow, /CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE/);
assert.match(syntheticWorkflow, /github\.ref == 'refs\/heads\/main'/);
assert.match(syntheticWorkflow, /environment:\s*\n\s+name: discord-shadow-canary/);
assert.match(syntheticWorkflow, /DISCORD_SHADOW_WEBHOOK_URL:\s*\$\{\{ secrets\.DISCORD_SHADOW_WEBHOOK_URL \}\}/);
assert.equal((roadmap.match(/^## NEXT ACTION$/gm) ?? []).length, 1,
  'roadmap retains exactly one NEXT ACTION after synthetic authorization update');

console.log('Realtime alerts proposal contract: all deterministic checks passed.');


// Documentation contract for the evidence review and single roadmap action.
const runtimeAudit = await readFile(path.join(ROOT, 'docs/REALTIME_ALERTS_NATURAL_VOLUME_RUNTIME_AUDIT.md'), 'utf8');
assert.equal((roadmap.match(/^## NEXT ACTION$/gm) ?? []).length, 1,
  'roadmap must retain exactly one NEXT ACTION heading');
assert.match(roadmap, /Wire bounded Discord alerts to natural OLX and Vinted runs/);
assert.match(runtimeAudit, /14 successful observations are now evidenced for that lane/);
assert.match(runtimeAudit, /Summed non-skipped job runtime: \*\*292 s\*\*/);
assert.match(runtimeAudit, /actual billed amount for the 2026-09-18 10:05–2026-09-25 10:05 UTC audit window/);
assert.match(runtimeAudit, /\*\*\$11\.128 USD\*\*/);
assert.match(runtimeAudit, /\*\*\$10\.942 USD\*\*/);
assert.match(runtimeAudit, /daily buckets cannot apportion the partial days/);
assert.match(runtimeAudit, /readiness is NOT ESTABLISHED/);
assert.match(runtimeAudit, /HTTP 2xx notification latency remains unmeasured/);

// Bounded readiness review: counts are checkpoints; they do not establish readiness or authorize delivery.
for (const count of ['OLX Heavy | 20/20', 'OLX native fallback | 7/20', 'Vinted external cadence | 14/20', 'Vinted native scheduled fallback | 15/20']) {
  assert.ok(naturalRuntimeAudit.includes(count), 'latest reassessment records ' + count);
}
assert.match(naturalRuntimeAudit, /stop treating 20 per lane as a prerequisite/);
assert.match(naturalRuntimeAudit, /real-send remains NOT AUTHORIZED/);
