import assert from 'node:assert/strict';
import { buildDealRecallAudit, buildDealRecallAuditMarkdown } from './deal-recall-audit-core.mjs';

const now = '2026-08-25T12:00:00.000Z';
const base = {
  source: 'olx', url: 'https://www.olx.pt/item', platform: 'PS2', askingPrice: 10, currency: 'EUR',
  bundleTargets: [{ query: 'game', platform: 'PS2' }], firstQueuedAt: '2026-08-25T10:00:00.000Z',
  detailTimestamp: '2026-08-25T09:30:00.000Z', retry: { state: 'pending', attempts: 0, firstAttemptAt: null }
};
const item = (key, overrides = {}) => ({ ...base, key, listingId: key, title: key, ...overrides });

const freshDeferred = item('fresh', { capacityDeferralCountBeforeFirstAttempt: 2 });
const oldPriority = item('priority', {
  firstQueuedAt: '2026-08-25T03:00:00.000Z', targetPriority: 9, identifiedTargetPriority: 9,
  capacityDeferralCountBeforeFirstAttempt: 5
});
const retry = item('retry', {
  firstQueuedAt: '2026-08-25T00:00:00.000Z',
  retry: { state: 'transient-http-error', attempts: 2, firstAttemptAt: '2026-08-25T01:00:00.000Z' }
});
const pcDeferred = item('pc', { retry: { state: 'pending', attempts: 0, firstAttemptAt: null } });
const pcResolved = item('pc-resolved', {
  retry: { state: 'pricecharting-budget-deferral', attempts: 2, firstAttemptAt: '2026-08-25T08:00:00.000Z' }
});
const missing = item('missing', { firstQueuedAt: null, detailTimestamp: null });
const selectedItems = [retry, pcDeferred, pcResolved];
const listings = [{ queueKey: 'retry', cexHttpAttempts: 1, lookups: [{ error: 'HTTP 503' }], valuation: {} }, {
  queueKey: 'pc', cexSellTotal: 30, cexDiscountPct: 66.7,
  lookups: [{ match: { sellPrice: 30 }, fetchedAt: '2026-08-25T11:00:00.000Z' }],
  pricechartingDeferred: true,
  valuation: {
    cex: { sellTotal: 30 }, pricecharting: { selectedReferenceEur: null },
    coverage: { targetCount: 1, cexExactCount: 1, pricechartingUsableCount: 0 }
  },
  dealScore: { class: '👀 Watch' }
}, { queueKey: 'pc-resolved', lookups: [{ match: { sellPrice: 20 } }], valuation: {
  cex: { sellTotal: 20 }, pricecharting: { selectedReferenceEur: 18 },
  coverage: { targetCount: 1, cexExactCount: 1, pricechartingUsableCount: 1 }
}, dealScore: { class: '👀 Watch' } }];

const items = [freshDeferred, oldPriority, retry, pcDeferred, pcResolved, missing];
const queueSelection = { eligibleCount: 6, selectedCount: 3, deferredByQueueCapacity: 3 };
const audit = buildDealRecallAudit({
  items, selectedItems, listings, now,
  runOutcomes: new Map([['retry', 'transient-http-error'], ['pc', 'pricecharting-budget-deferral'], ['pc-resolved', 'fully-valued']]),
  runContext: { githubEventName: 'schedule', cexHttpBudget: 40, pricechartingBudget: 6, queueCapacity: 46, queueSelection }
});
assert.equal(audit.metrics.eligible_total, 6);
assert.equal(audit.metrics.selected_total, 3);
assert.equal(audit.metrics.fresh_unattempted_deferred_by_capacity, 1,
  'fresh, never-attempted, unselected work is a capacity deferral');
assert.equal(audit.metrics.never_attempted_deferred_total, 3, 'never-attempted deferred includes unselected work independent of age');
assert.equal(audit.metrics.never_attempted_deferred_max_capacity_deferrals, 5,
  'maximum capacity deferrals is reported across all never-attempted deferred work');
assert.ok(!Object.hasOwn(audit.metrics, 'fresh_deferred_total'), 'the misleading legacy metric name is not emitted');
assert.deepEqual({
  zeldas: audit.metrics.never_attempted_deferred_zeldas,
  gamecube: audit.metrics.never_attempted_deferred_gamecube,
  ps1Ps2: audit.metrics.never_attempted_deferred_ps1_ps2,
  bundles: audit.metrics.never_attempted_deferred_bundles,
  highPriority: audit.metrics.never_attempted_deferred_high_priority
}, { zeldas: 0, gamecube: 0, ps1Ps2: 3, bundles: 0, highPriority: 3 });
assert.equal(audit.topNeverAttemptedDeferred[0].key, 'priority', 'never-attempted deferrals use the queue base-priority comparator');
assert.ok(['id', 'title', 'platform', 'ask', 'target', 'identifiedTargetPriority', 'discoveryPriority',
  'bundleStatus', 'firstQueuedAt', 'queueLane', 'baseQueueRank', 'deferReason']
  .every((field) => Object.hasOwn(audit.topNeverAttemptedDeferred[0], field)), 'never-attempted deferrals expose every requested audit field');
assert.equal(audit.topNeverAttemptedDeferred[0].baseQueueRank, 1, 'base rank is derived from the comparator over eligible work');
assert.equal(audit.metrics.strategic_high_priority_deferred_gt_1_run, 1, 'old high-priority work is visible');
assert.equal(audit.records.find((record) => record.key === 'retry').valuationAttemptCount, 3, 'the retry attempt made this run is counted');
assert.equal(audit.records.find((record) => record.key === 'retry').retryState, 'transient-http-error');
assert.equal(audit.metrics.pc_only_incomplete_but_already_alertable, 1,
  'CeX-known alertable work deferred only on PC is distinguished from missed detection');
assert.equal(audit.records.find((record) => record.key === 'pc').deferReason, 'pricecharting-budget-deferral');
assert.equal(audit.records.find((record) => record.key === 'pc-resolved').deferReason, null);
assert.equal(audit.metrics.pricecharting_deferred, 1,
  'a selected PC retry completed this run must not count as currently deferred');
assert.equal(audit.metrics.eligible_retry_state_pricecharting_deferred, 1,
  'the pre-run PC retry remains visible only in the separately named backlog metric');
assert.equal(audit.records.find((record) => record.key === 'missing').ageHours, null);
assert.equal(audit.records.find((record) => record.key === 'missing').estimatedRunsWaited, null);
assert.equal(audit.latencyDistributionsHours.discovery_to_shortlist_watch_or_better.p50, null,
  'shortlist latency remains unknown without persisted transition timestamps');
assert.equal(audit.latencyDistributionsHours.discovery_to_first_reference_found.count, null,
  'current lookup timestamps must not masquerade as first-ever reference timestamps');
assert.equal(audit.topDeferred[0].key, 'priority', 'top deferred rows use queuePriority ordering');
assert.equal(audit.topDeferred[0].schedulingLane, 'never-attempted');
assert.deepEqual(audit.reconciliation, {
  eligibleMatchesQueueSelection: true, selectedMatchesQueueSelection: true, deferredMatchesQueueSelection: true
});
assert.deepEqual({
  event: audit.runContext.githubEventName, cex: audit.runContext.cexHttpBudget,
  pc: audit.runContext.pricechartingBudget, capacity: audit.runContext.queueCapacity
}, { event: 'schedule', cex: 40, pc: 6, capacity: 46 });
const auditMarkdown = buildDealRecallAuditMarkdown(audit);
assert.match(auditMarkdown, /Top 20 never-attempted deferred listings \(base queue priority\)/);
assert.doesNotMatch(auditMarkdown, /fresh-deferred/);
assert.match(auditMarkdown, /Top 20 deferred listings \(base queue priority\)/);

const strategicAudit = buildDealRecallAudit({ now, items: [
  item('zelda', { platform: 'NES', identifiedTarget: 'Zelda NES', identifiedTargetPriority: 10 }),
  item('cube', { platform: 'GameCube', identifiedTargetPriority: 10 }),
  item('ps', { platform: 'PS1', identifiedTargetPriority: 10 }),
  item('ordinary', { platform: 'DS', identifiedTarget: 'Nintendo DS', identifiedTargetPriority: 10 }),
  item('future', { platform: 'PS2', retry: { state: 'pending', attempts: 0, nextEligibleRetryAt: '2026-08-26T12:00:00Z' } })
] });
assert.equal(strategicAudit.metrics.never_attempted_deferred_total, 4, 'future-ineligible work is absent from never-attempted deferrals');
assert.equal(strategicAudit.metrics.never_attempted_deferred_high_priority, 3,
  'high priority is the Zelda/GameCube/PS1-PS2 union, not every non-zero numeric priority');
assert.ok(!strategicAudit.records.some((record) => record.key === 'future'));

const agedPriorityAudit = buildDealRecallAudit({ now, items: [
  item('aged-zelda', { firstQueuedAt: '2026-08-25T00:00:00Z', identifiedTarget: 'Zelda NES' }),
  item('aged-numeric-only', { firstQueuedAt: '2026-08-25T00:00:00Z', platform: 'DS',
    identifiedTarget: 'Nintendo DS', identifiedTargetPriority: 99 })
] });
assert.equal(agedPriorityAudit.metrics.strategic_high_priority_deferred_gt_1_run, 1,
  'aged strategic priority uses Zelda/GameCube/PS1-PS2 semantics, not numeric target priority');

const persistedPcItems = [
  item('watch-debt', { firstQueuedAt: '2026-08-24T00:00:00Z', retry: { state: 'pricecharting-budget-deferral', attempts: 2 }, lastCexSellTotal: 40, lastCexCashTotal: 18, lastCexDiscountPct: 75, lastCexExactCount: 1, lastCexTargetCount: 1, lastCexAllHighConfidence: true, lastDealClass: '👀 Watch' }),
  item('blast-debt', { firstQueuedAt: '2026-08-20T00:00:00Z', retry: { state: 'pricecharting-budget-deferral', attempts: 5 }, lastCexSellTotal: 100, lastCexDiscountPct: 90, lastCexExactCount: 1, lastCexTargetCount: 1, lastDealClass: '🔥 GRANDA BLAST' }),
  item('pass-debt', { retry: { state: 'pricecharting-budget-deferral', attempts: 1 }, lastValuationAt: '2026-08-25T10:00:00Z', lastDealClass: 'Pass', lastCexSellTotal: 25, lastCexExactCount: 1, lastCexTargetCount: 1 }),
  item('unresolved-debt', { retry: { state: 'pricecharting-budget-deferral', attempts: 1 }, lastValuationAt: '2026-08-25T10:00:00Z', lastCexSellTotal: null, lastPricechartingReferenceEur: null }),
  item('legacy-debt', { retry: { state: 'pricecharting-budget-deferral', attempts: 1 } })
];
const debtAudit = buildDealRecallAudit({ items: persistedPcItems, now });
assert.equal(debtAudit.version, 6);
assert.equal(debtAudit.pricechartingDebt.metrics.pc_backlog_total, 5);
assert.equal(debtAudit.pricechartingDebt.metrics.pc_backlog_with_full_cex_coverage, 3);
assert.equal(debtAudit.pricechartingDebt.metrics.pc_backlog_without_cex_reference, 2);
assert.equal(debtAudit.pricechartingDebt.metrics.pc_backlog_already_watch_or_better, 2);
assert.equal(debtAudit.pricechartingDebt.metrics.pc_backlog_already_granda_blast, 1);
assert.equal(debtAudit.pricechartingDebt.metrics.pc_backlog_age_gt_6_runs, 2);
assert.equal(debtAudit.pricechartingDebt.metrics.pc_backlog_already_pass_low_opportunity, 1);
assert.equal(debtAudit.pricechartingDebt.categories['PC only required for valuation completeness'], 2);
assert.equal(debtAudit.pricechartingDebt.categories['already classified Pass / low-opportunity PC debt'], 1);
assert.equal(debtAudit.pricechartingDebt.categories['PC required for deal detection'], 1);
assert.equal(debtAudit.pricechartingDebt.categories['unknown due insufficient persisted evidence'], 1);
assert.equal(debtAudit.pricechartingDebt.top20ByEconomicOpportunity[0].key, 'blast-debt');
assert.match(buildDealRecallAuditMarkdown(debtAudit), /Top 20 PriceCharting debt by economic opportunity/);

const pass = (key, overrides = {}) => item(key, {
  retry: { state: 'pricecharting-budget-deferral', attempts: 2 },
  lastValuationAt: '2026-08-25T10:00:00Z', lastDealClass: 'Pass', lastDealScore: 10,
  lastConservativeReferenceEur: 12, lastCexSellTotal: 12, lastCexCashTotal: 5,
  lastCexDiscountPct: 16.7, lastCexExactCount: 1, lastCexTargetCount: 1,
  lastCexAllHighConfidence: true,
  lastDealReasons: ['Ask is 83% of the conservative reference (2.00 EUR spread).'],
  lastDealWarnings: [], lastPricechartingUsableCount: 0, lastPricechartingTargetCount: 1,
  lastDealSignals: {
    identificationConfidence: 'high', targetPriority: 'other supported target', inferredCondition: 'Complete',
    pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false,
    foreignLanguageEdition: false, explicitFakeRisk: false
  }, ...overrides
});
const passAudit = buildDealRecallAudit({ items: [
  pass('obvious-low-value'),
  pass('ordinary-nonzero-priority', { identifiedTargetPriority: 8, lastDealSignals: {
    identificationConfidence: 'high', targetPriority: 'supported Nintendo', inferredCondition: 'Complete',
    pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false,
    foreignLanguageEdition: false, explicitFakeRisk: false
  } }),
  pass('score-24', { lastDealScore: 24, lastConservativeReferenceEur: 25, lastCexSellTotal: 25 }),
  pass('score-23', { lastDealScore: 23, lastConservativeReferenceEur: 25, lastCexSellTotal: 25 }),
  pass('low-identification', { lastDealScore: 14, lastDealSignals: {
    identificationConfidence: 'low', targetPriority: 'other supported target', inferredCondition: 'Complete',
    pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false,
    foreignLanguageEdition: false, explicitFakeRisk: false
  } }),
  pass('tiny-spread', { lastDealScore: 29, lastDealAbsoluteSpreadEur: 4,
    lastDealWarnings: ['Absolute spread is below 5 EUR; routine low-value arbitrage is not worth surfacing.'],
    lastDealSignals: { identificationConfidence: 'high', targetPriority: 'other supported target', inferredCondition: 'Complete', pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: true, opticalDiscOnly: false, foreignLanguageEdition: false, explicitFakeRisk: false } }),
  pass('disc-only', { lastDealScore: 29, lastDealWarnings: ['Optical-media listing is disc-only/incomplete without an exceptional deal.'],
    lastDealSignals: { identificationConfidence: 'high', targetPriority: 'PS1/PS2', inferredCondition: 'Complete', pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: true, foreignLanguageEdition: false, explicitFakeRisk: false } }),
  pass('foreign', { lastDealScore: 29, lastDealWarnings: ['Explicit FR/DE/IT edition needs a materially larger discount.'],
    lastDealSignals: { identificationConfidence: 'high', targetPriority: 'other supported target', inferredCondition: 'Complete', pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false, foreignLanguageEdition: true, explicitFakeRisk: false } }),
  pass('unknown-condition', { lastDealScore: 23, lastDealWarnings: ['Condition is inferred as Unknown and receives less trust.'],
    lastDealSignals: { identificationConfidence: 'high', targetPriority: 'other supported target', inferredCondition: 'Unknown', pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false, foreignLanguageEdition: false, explicitFakeRisk: false } }),
  pass('fake-risk-24', { lastDealScore: 24, lastDealWarnings: ['Listing explicitly signals reproduction/fake risk.'],
    lastDealSignals: { identificationConfidence: 'high', targetPriority: 'other supported target', inferredCondition: 'Complete', pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false, foreignLanguageEdition: false, explicitFakeRisk: true } }),
  pass('fake-risk-23', { lastDealScore: 23, lastDealWarnings: ['Listing explicitly signals reproduction/fake risk.'],
    lastDealSignals: { identificationConfidence: 'high', targetPriority: 'other supported target', inferredCondition: 'Complete', pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false, foreignLanguageEdition: false, explicitFakeRisk: true } }),
  pass('zelda-gamecube', { title: 'Zelda GameCube', platform: 'GameCube', identifiedTargetPriority: 6,
    lastDealSignals: { identificationConfidence: 'high', targetPriority: 'GameCube', inferredCondition: 'Complete', pricechartingMatchConfidence: 'unknown', tinyAbsoluteSpread: false, opticalDiscOnly: false, foreignLanguageEdition: false, explicitFakeRisk: false } }),
  item('legacy-pass', { retry: { state: 'pricecharting-budget-deferral', attempts: 1 }, lastDealClass: 'Pass' })
], now });
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'obvious-low-value').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'ordinary-nonzero-priority').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'score-24').auditBucket, 'BORDERLINE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'score-23').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'low-identification').watchThreshold, 20);
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'score-24').watchThreshold, 30);
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'tiny-spread').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'disc-only').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'foreign').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'unknown-condition').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'fake-risk-24').auditBucket, 'BORDERLINE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'fake-risk-23').auditBucket, 'SAFE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'zelda-gamecube').auditBucket, 'BORDERLINE_PASS');
assert.equal(passAudit.pricechartingDebt.passAudit.items.find((r) => r.key === 'legacy-pass').auditBucket, 'UNKNOWN_PASS');
assert.deepEqual(passAudit.pricechartingDebt.passAudit.buckets, { SAFE_PASS: 8, BORDERLINE_PASS: 4, UNKNOWN_PASS: 1 });
assert.equal(passAudit.pricechartingDebt.metrics.pc_pass_total, 13);
assert.equal(passAudit.pricechartingDebt.metrics.pc_pass_score_25_29, 3);
assert.equal(passAudit.pricechartingDebt.metrics.pc_pass_tiny_absolute_spread, 1);
assert.equal(passAudit.pricechartingDebt.metrics.pc_pass_disc_only_or_foreign_penalty, 2);
assert.equal(passAudit.pricechartingDebt.metrics.pc_pass_high_priority_targets, 1);
assert.equal(passAudit.pricechartingDebt.metrics.pc_pass_unknown_condition_only_penalty, 0);
assert.equal(passAudit.pricechartingDebt.passAudit.top20Borderline[0].key, 'score-24');
const passMarkdown = buildDealRecallAuditMarkdown(passAudit);
assert.match(passMarkdown, /Every PriceCharting-backlog Pass/);
assert.match(passMarkdown, /Top 20 BORDERLINE_PASS/);

const completedPcItem = item('completed-pc', { retry: { state: 'pricecharting-budget-deferral', attempts: 2 } });
const postRunAudit = buildDealRecallAudit({ items: [completedPcItem], selectedItems: [completedPcItem],
  runOutcomes: new Map([['completed-pc', 'fully-valued']]), now });
assert.equal(postRunAudit.pricechartingDebt.metrics.pc_backlog_total, 0,
  'selected work completed this run is absent from every post-run PC debt view');
assert.deepEqual(postRunAudit.pricechartingDebt.top20ByEconomicOpportunity, []);

const ageDebt = (key, ageMs) => item(key, { firstQueuedAt: new Date(Date.parse(now) - ageMs).toISOString(),
  retry: { state: 'pricecharting-budget-deferral', attempts: 1 } });
const SECOND_MS = 1000;
const RUN_MS = 3 * 60 * 60 * 1000;
const ageAudit = buildDealRecallAudit({ items: [
  ageDebt('at-3h-pc', RUN_MS), ageDebt('over-3h-pc', RUN_MS + SECOND_MS),
  ageDebt('at-6h-pc', 2 * RUN_MS), ageDebt('over-6h-pc', 2 * RUN_MS + SECOND_MS),
  ageDebt('at-18h-pc', 6 * RUN_MS), ageDebt('over-18h-pc', 6 * RUN_MS + SECOND_MS)
], now });
assert.equal(ageAudit.pricechartingDebt.metrics.pc_backlog_age_gt_1_run, 5);
assert.equal(ageAudit.pricechartingDebt.metrics.pc_backlog_age_gt_2_runs, 3);
assert.equal(ageAudit.pricechartingDebt.metrics.pc_backlog_age_gt_6_runs, 1);

const boundaryItem = (key, queuedAt, attemptedAt) => item(key, {
  firstQueuedAt: queuedAt, retry: { state: 'fully-valued', attempts: 1, firstAttemptAt: attemptedAt }
});
const boundaryAudit = buildDealRecallAudit({ items: [
  boundaryItem('at-3h', '2026-08-25T00:00:00Z', '2026-08-25T03:00:00Z'),
  boundaryItem('over-3h', '2026-08-25T00:00:00Z', '2026-08-25T03:00:01Z'),
  boundaryItem('at-6h', '2026-08-25T00:00:00Z', '2026-08-25T06:00:00Z'),
  boundaryItem('over-6h', '2026-08-25T00:00:00Z', '2026-08-25T06:00:01Z')
], now });
assert.equal(boundaryAudit.metrics.first_valuation_gt_1_run, 3, '>3h excludes the exact 3h boundary');
assert.equal(boundaryAudit.metrics.first_valuation_gt_2_runs, 1, '>6h excludes the exact 6h boundary');

console.log('Deal recall audit tests passed.');