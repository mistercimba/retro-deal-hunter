import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const cex = await fs.readFile('.github/workflows/cex-value-scout.yml', 'utf8');
const olx = await fs.readFile('.github/workflows/olx-search.yml', 'utf8');
const vinted = await fs.readFile('.github/workflows/vinted-search.yml', 'utf8');
const prChecks = await fs.readFile('.github/workflows/check.yml', 'utf8');
const observability = await fs.readFile('scripts/catalog-observability.mjs', 'utf8');

assert.match(cex, /scripts\/catalog-observability\.mjs/,
  'CeX Value Scout must own catalog observability generation');
assert.doesNotMatch(cex, /node scripts\/test-catalog-observability\.mjs/,
  'CeX production must not rerun static observability regressions on every scan');
assert.match(prChecks, /node scripts\/test-catalog-observability\.mjs/,
  'PR Checks must run catalog observability regressions before merge');
assert.match(prChecks, /node scripts\/test-catalog-observability-workflow\.mjs/,
  'PR Checks must validate catalog observability workflow ownership and routing');

const eventsAt = cex.indexOf('node scripts/report-cex-catalog-events.mjs');
const healthAt = cex.indexOf('node scripts/catalog-observability.mjs');
assert.ok(eventsAt >= 0 && healthAt > eventsAt,
  'catalog health report must run after CeX events and PriceCharting miss reporting are current');

for (const output of [
  'data/catalog-observability-state.json',
  'data/catalog-health-report.json',
  'data/catalog-health-report.md'
]) {
  assert.match(cex, new RegExp(output.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    `CeX Value Scout must stage ${output}`);
}

assert.doesNotMatch(olx, /node scripts\/catalog-observability\.mjs/,
  'OLX must not become a second observability-state writer');
assert.doesNotMatch(vinted, /node scripts\/catalog-observability\.mjs/,
  'Vinted must not become a second observability-state writer');

const cronMatch = cex.match(/cron:\s*'40 ([0-9,]+) \* \* \*'/);
assert.ok(cronMatch, 'CeX Value Scout must retain one explicit daily UTC schedule');
const scheduledHours = cronMatch[1].split(',').map(Number);
assert.deepEqual(
  scheduledHours,
  [1, 5, 9, 13, 17, 21],
  'CeX must keep six daily scans while distributing them evenly across 24 hours'
);
assert.equal(scheduledHours.length, 6, 'CeX run count must remain six per day');
const circularGaps = scheduledHours.map((hour, index) => {
  const next = scheduledHours[(index + 1) % scheduledHours.length];
  return (next - hour + 24) % 24;
});
assert.deepEqual(circularGaps, [4, 4, 4, 4, 4, 4],
  'CeX scheduled scan gaps must not exceed the four-hour freshness policy, including overnight');
assert.match(observability, /freshnessLimitHours:\s*4/,
  'catalog observability must continue to declare the four-hour CeX freshness limit');

console.log('Catalog observability PR-validation, production single-writer, and four-hour cadence tests passed.');
