import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyDealNotificationLedger, buildDealShortlist, buildDealShortlistMarkdown } from './deal-shortlist.mjs';
import { VALUATION_REPORT_POLICY_VERSION } from './valuation-report-policy.mjs';

const item = (id, classification, score, ratio = 0.5, spread = 10) => ({
  source: 'olx', id, url: `https://example.test/${id}`, title: id, platform: 'PS2', price: 10,
  valuation: {
    askPrice: 10, inferredCondition: 'CIB', conservativeReferenceEur: 20,
    conservativeReferenceSource: 'CeX sell',
    pricecharting: { selectedCondition: 'CIB', selectedReferenceEur: 22 },
    cex: { sellTotal: 20, cashTotal: 8, voucherTotal: 12 }
  },
  dealScore: { class: classification, score, askReferenceRatio: ratio, absoluteSpreadEur: spread, reasons: [], warnings: [] }
});

const payload = {
  meta: { generatedAt: '2026-08-23T15:38:03.839Z', valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION },
  items: [
    item('pass-high-score', 'Pass', 99),
    item('watch-low', '👀 Watch', 31, 0.8, 5),
    item('blast', '🔥 GRANDA BLAST', 90, 0.2, 80),
    item('strong', '🔥 Strong Deal', 70, 0.4, 30),
    item('watch-high', '👀 Watch', 45, 0.6, 15)
  ]
};

const shortlist = buildDealShortlist(payload, 3);
assert.equal(shortlist.meta.evaluatedCount, 5);
assert.equal(shortlist.meta.opportunityCount, 3);
assert.equal(shortlist.items.some((row) => row.class === 'Pass'), false, 'Pass rows never pad the shortlist');
assert.deepEqual(shortlist.items.map((row) => row.id), ['blast', 'strong', 'watch-high']);
assert.equal(shortlist.items[0].cex.sellEur, 20);
assert.equal(shortlist.items[0].pricecharting.selectedCondition, 'CIB');

const fewer = buildDealShortlist({ meta: { valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION }, items: [item('only', '👀 Watch', 35), item('no', 'Pass', 100)] }, 10);
assert.equal(fewer.items.length, 1, 'shortlist stays short rather than padding to ten');

const markdown = buildDealShortlistMarkdown(shortlist);
assert.match(markdown, /Retro deal shortlist/);
assert.match(markdown, /GRANDA BLAST/);
assert.doesNotMatch(markdown, /pass-high-score/);

const emptyMarkdown = buildDealShortlistMarkdown(buildDealShortlist({ meta: { valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION }, items: [item('no', 'Pass', 100)] }));
assert.match(emptyMarkdown, /No current listings cleared the Watch threshold/);

const staleFixture = JSON.parse(await fs.readFile(new URL('../test/fixtures/720-gbc-stale-report.json', import.meta.url), 'utf8'));
const stale = buildDealShortlist(staleFixture);
assert.equal(stale.meta.status, 'stale');
assert.equal(stale.meta.sourceValuationReportPolicyVersion, 'cexMatcher:m3|pricechartingMatcher:pc1|valuation:v0|dealScore:v0');
assert.equal(stale.items.length, 0, 'an older 720º/GBC mismatch report cannot retain a current GRANDA BLAST');
assert.doesNotMatch(buildDealShortlistMarkdown(stale), /720º.*GRANDA BLAST/s);
assert.match(buildDealShortlistMarkdown(stale), /STALE/);

const previousValuationPolicy = VALUATION_REPORT_POLICY_VERSION.replace(/valuation:v\d+/, 'valuation:v0');
assert.notEqual(previousValuationPolicy, VALUATION_REPORT_POLICY_VERSION, 'valuation policy bump must affect the composite report policy');
const previousBundleReport = buildDealShortlist({
  meta: { generatedAt: '2026-08-24T00:00:00.000Z', valuationReportPolicyVersion: previousValuationPolicy },
  items: [item('generic-bundle-v1', '🔥 Strong Deal', 80)]
});
assert.equal(previousBundleReport.meta.status, 'stale', 'pre-safety valuation reports must be invalidated');
assert.equal(previousBundleReport.items.length, 0, 'a stale valuation cannot reach the shortlist after the safety policy bump');

const previousDealScorePolicy = VALUATION_REPORT_POLICY_VERSION.replace(/dealScore:v\d+/, 'dealScore:v0');
assert.notEqual(previousDealScorePolicy, VALUATION_REPORT_POLICY_VERSION, 'deal-score policy bump must affect the composite report policy');
assert.equal(buildDealShortlist({
  meta: { generatedAt: '2026-09-06T00:00:00.000Z', valuationReportPolicyVersion: previousDealScorePolicy },
  items: [item('unsafe-old-score', '🔥 GRANDA BLAST', 90)]
}).items.length, 0, 'pre-safety Deal Score output is stale');

// #44: deals that already alerted cannot keep a new 🔥 out of the shortlist.
const ledgerDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deal-shortlist-'));
try {
  const notificationStatePath = path.join(ledgerDir, 'notification-state.json');
  const report = (items) => ({ meta: { valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION }, items });
  const old = report([item('old-1', '🔥 GRANDA BLAST', 95), item('old-2', '🔥 GRANDA BLAST', 94)]);
  const first = await applyDealNotificationLedger(old, buildDealShortlist(old, 2), { notificationStatePath, now: '2026-12-20T10:00:00.000Z' });
  assert.deepEqual(first.items.map((row) => row.notification.shouldNotify), [true, true]);
  const next = report([...old.items, item('new-strong', '🔥 Strong Deal', 60), item('new-watch', '👀 Watch', 50)]);
  const second = await applyDealNotificationLedger(next, buildDealShortlist(next, 2), { notificationStatePath, now: '2026-12-20T11:00:00.000Z' });
  assert.deepEqual(second.items.map((row) => row.id), ['new-strong', 'old-1'], 'a new 🔥 goes first; a new Watch gets no priority');
  assert.deepEqual(second.items.map((row) => row.notification.shouldNotify), [true, false]);
  assert.equal(second.meta.opportunityCount, 2);
  const third = await applyDealNotificationLedger(next, buildDealShortlist(next, 2), { notificationStatePath, now: '2026-12-20T12:00:00.000Z' });
  assert.deepEqual(third.items.map((row) => row.id), ['old-1', 'old-2'], 'once alerted, normal ranking returns');
} finally {
  await fs.rm(ledgerDir, { recursive: true, force: true });
}

console.log('Deal shortlist regression tests passed.');
