import assert from 'node:assert/strict';
import { buildDealShortlist, buildDealShortlistMarkdown } from './deal-shortlist.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { buildMarketplaceValuationReportView } from './marketplace-valuation-report-view.mjs';
import { MARKETPLACE_VALUATION_OBSERVATION_VERSION, recordOutcome } from './marketplace-valuation-queue.mjs';
import { VALUATION_REPORT_POLICY_COMPONENTS, VALUATION_REPORT_POLICY_VERSION } from './valuation-report-policy.mjs';

const valued = (id, score, title = `Listing ${id}`) => ({
  source: 'olx', id, queueKey: `olx:${id}`, title, url: `https://example.test/${id}`, price: 10,
  valuation: {
    askPrice: 10,
    conservativeReferenceEur: 30,
    conservativeReferenceSource: 'PriceCharting-only',
    pricecharting: {},
    cex: { cashTotal: 14, voucherTotal: 18 },
    coverage: { targetCount: 1, cexExactCount: 1, cexAllHighConfidence: true }
  },
  dealScore: { score, class: score >= 50 ? '👀 Watch' : 'Pass', reasons: [], warnings: [] }
});
const snapshot = (listing, overrides = {}) => ({
  state: 'fully-valued', observationFingerprint: `fingerprint-${listing.id}`,
  observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
  valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION,
  listing, valuation: listing.valuation, ...overrides
});
const emptyFeedback = normalizeFeedbackState({ version: 1, listings: {}, sellers: {}, wantedTargets: [] });
const report = (currentListings, valuationQueue, feedback = emptyFeedback) => buildMarketplaceValuationReportView({
  currentListings, valuationQueue, feedback
});

assert.ok(VALUATION_REPORT_POLICY_COMPONENTS.bundleParser, 'bundle parser semantics are an explicit report policy component');
const previousReportPolicy = VALUATION_REPORT_POLICY_VERSION.split('|')
  .filter((component) => !component.startsWith('bundleParser:'))
  .join('|');
assert.notEqual(previousReportPolicy, VALUATION_REPORT_POLICY_VERSION);

// Market and liquidation values are explicit, separate report channels.
const channelSource = valued('channels', 62);
const originalDealScore = structuredClone(channelSource.dealScore);
const channelRow = report([channelSource], { items: {}, snapshots: {} })[0];
assert.equal(channelRow.valuation.marketValue.referenceEur, 30);
assert.equal(channelRow.valuation.marketValue.source, 'PriceCharting-only');
assert.equal(channelRow.valuation.marketValue.askSpreadEur, 20);
assert.equal(channelRow.valuation.marketValue.dealScoreReference, true);
assert.equal(channelRow.valuation.liquidationValue.status, 'full-high-confidence');
assert.equal(channelRow.valuation.liquidationValue.advisoryOnly, true);
assert.equal(channelRow.valuation.liquidationValue.cashEur, 14);
assert.equal(channelRow.valuation.liquidationValue.voucherEur, 18);
assert.equal(channelRow.valuation.liquidationValue.cashSpreadEur, 4);
assert.equal(channelRow.valuation.liquidationValue.voucherSpreadEur, 8);
assert.equal(channelRow.valuation.liquidationValue.cashArbitrageCandidate, true);
assert.equal(channelRow.valuation.liquidationValue.voucherArbitrageCandidate, true);
assert.deepEqual(channelRow.dealScore, originalDealScore,
  'report-only liquidation telemetry must not mutate Deal Score or class');
assert.equal(channelRow.valuation.conservativeReferenceEur, 30,
  'market reference remains the existing conservative reference');

const mediumCex = valued('medium', 62);
mediumCex.valuation.cex = { cashTotal: 16, voucherTotal: 20 };
mediumCex.valuation.coverage.cexAllHighConfidence = false;
const mediumRow = report([mediumCex], { items: {}, snapshots: {} })[0];
assert.equal(mediumRow.valuation.liquidationValue.status, 'full-nonhigh-confidence');
assert.equal(mediumRow.valuation.liquidationValue.cashAboveAskObserved, true);
assert.equal(mediumRow.valuation.liquidationValue.cashArbitrageCandidate, false,
  'medium-confidence CeX buyback can be observed but is not an actionable liquidation candidate');

const partialBundle = valued('partial', 62);
partialBundle.valuation.cex = { cashTotal: 40, voucherTotal: 55 };
partialBundle.valuation.coverage = { targetCount: 2, cexExactCount: 1, cexAllHighConfidence: false };
const partialRow = report([partialBundle], { items: {}, snapshots: {} })[0];
assert.equal(partialRow.valuation.liquidationValue.status, 'unavailable');
assert.equal(partialRow.valuation.liquidationValue.cashEur, null);
assert.equal(partialRow.valuation.liquidationValue.voucherEur, null);
assert.equal(partialRow.valuation.liquidationValue.cashSpreadEur, null,
  'partial CeX sums must never masquerade as whole-listing liquidation value');

// Run A terminally values A. Run B spends its bounded selection only on unrelated B.
const oldA = valued('A', 56, 'Durable A');
const runB = report([valued('B', 10)], { items: {}, snapshots: { 'olx:A': snapshot(oldA) } });
assert.deepEqual(runB.map(({ id }) => id).sort(), ['A', 'B']);
assert.equal(runB.find(({ id }) => id === 'A').valuation.liquidationValue.status, 'full-high-confidence',
  'durable snapshot rows receive current report-time value-channel decoration too');
const shortlist = buildDealShortlist({
  meta: { valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION }, items: runB
});
assert.equal(shortlist.meta.evaluatedCount, 2, 'evaluatedCount is the report universe, not Run B selection size');
assert.deepEqual(shortlist.items.map(({ id }) => id), ['A'], 'A remains shortlisted between work runs');

// Re-evaluation is canonical-key deduplicated and fresh results win.
const freshA = valued('A', 72, 'Fresh A');
const reevaluated = report([freshA], { items: {}, snapshots: { 'olx:A': snapshot(oldA) } });
assert.equal(reevaluated.length, 1);
assert.equal(reevaluated[0].title, 'Fresh A');
assert.equal(reevaluated[0].dealScore.score, 72);

// Changed observations/policy and superseding unavailable/suppressed states invalidate A.
assert.deepEqual(report([], {
  items: { 'olx:A': { key: 'olx:A', observationFingerprint: 'changed' } },
  snapshots: { 'olx:A': snapshot(oldA) }
}), []);
assert.deepEqual(report([], {
  items: {}, snapshots: { 'olx:A': snapshot(oldA, { valuationReportPolicyVersion: 'stale-policy' }) }
}), []);
assert.deepEqual(report([], {
  items: {}, snapshots: { 'olx:A': snapshot(oldA, { valuationReportPolicyVersion: previousReportPolicy }) }
}), [], 'a durable snapshot from before bundle parser versioning is not report-current');
for (const state of ['confirmed-unavailable', 'suppressed-by-feedback']) {
  assert.deepEqual(report([], { items: {}, snapshots: { 'olx:A': snapshot(oldA, { state }) } }), []);
}

// A pre-lookup deliberately-unknown terminal snapshot has no valuation row shape.
const minimalItem = {
  key: 'olx:minimal', source: 'olx', listingId: 'minimal', title: 'Minimal', url: 'https://example.test/minimal',
  observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION, observationFingerprint: 'minimal-fingerprint',
  valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION, bundleTargets: [], retry: { attempts: 0 }
};
const minimalQueue = { items: { [minimalItem.key]: minimalItem }, snapshots: {} };
recordOutcome(minimalQueue, minimalItem, null, 'deliberately-unknown', '2026-01-01T00:00:00.000Z');
const minimalReport = report([], minimalQueue);
assert.deepEqual(minimalReport, [], 'incomplete terminal snapshots are not valuation report rows');
assert.doesNotThrow(() => buildDealShortlistMarkdown(buildDealShortlist({
  meta: { valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION }, items: minimalReport
})));

// Feedback applies even when A exists only in the durable snapshot set.
const feedbackFor = (status) => normalizeFeedbackState({
  version: 1,
  listings: { 'olx:A': { source: 'olx', listingId: 'A', status } },
  sellers: {}, wantedTargets: []
});
const durableAQueue = { items: {}, snapshots: { 'olx:A': snapshot(oldA) } };
const ignoredReport = report([], durableAQueue, feedbackFor('ignored'));
assert.deepEqual(ignoredReport, []);
assert.deepEqual(buildDealShortlist({
  meta: { valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION }, items: ignoredReport
}).items, []);
assert.deepEqual(report([], durableAQueue, feedbackFor('watch')).map(({ id }) => id), ['A']);

console.log('Marketplace valuation report-view regression tests passed.');
