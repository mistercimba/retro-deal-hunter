import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const workflow = await fs.readFile('.github/workflows/pricecharting-pal-refresh.yml', 'utf8');
const refreshAt = workflow.indexOf('\n  refresh:');
assert.ok(refreshAt >= 0, 'PAL workflow must retain the refresh job');
const refresh = workflow.slice(refreshAt);

const captureAt = refresh.indexOf('- name: Capture previous full catalog');
const scrapeAt = refresh.indexOf('- name: Scrape PAL PriceCharting catalogs');
const promoteAt = refresh.indexOf('- name: Validate and promote snapshot');
const reconcileAt = refresh.indexOf('- name: Reconcile targeted PAL supplement');
const indexAt = refresh.indexOf('- name: Build searchable PriceCharting index', reconcileAt);
assert.ok(captureAt >= 0 && scrapeAt > captureAt && promoteAt > scrapeAt && reconcileAt > promoteAt && indexAt > reconcileAt,
  'full refresh must capture old main, scrape, promote, reconcile, then rebuild the search index in that order');

const captureBlock = refresh.slice(captureAt, scrapeAt);
assert.match(captureBlock, /if \[ "\$PRICECHARTING_PLATFORM" = "ALL" \]; then/);
assert.match(captureBlock, /cp data\/reference\/pricecharting-pal-catalog\.json "\$RUNNER_TEMP\/pricecharting-pal-catalog-before\.json"/,
  'full refresh must preserve the previous validated main catalog for reconciliation');

const reconcileBlock = refresh.slice(reconcileAt, indexAt);
assert.match(reconcileBlock, /if \[ "\$PRICECHARTING_PLATFORM" = "ALL" \]; then/,
  'reconciliation must be gated to ALL/full refresh mode');
assert.match(reconcileBlock, /node scripts\/pricecharting-pal-reconcile\.mjs/);
assert.match(reconcileBlock, /--previous "\$RUNNER_TEMP\/pricecharting-pal-catalog-before\.json"/);
assert.match(reconcileBlock, /Scoped refresh: supplement preserved without reconciliation\./,
  'scoped refresh must explicitly preserve the supplement instead of reconciling against partial catalog scope');

assert.match(refresh, /git add -A -- data\/reference\/pricecharting-pal-catalog\.json data\/reference\/pricecharting-pal-supplement\.json/,
  'full reconciliation outputs must stage main and supplement together');
assert.match(refresh, /data\/pricecharting-pal-reconciliation\.json data\/pricecharting-pal-reconciliation\.md/,
  'reconciliation telemetry must be persisted with the full refresh');
assert.match(refresh, /node scripts\/test-pricecharting-pal-reconcile\.mjs/,
  'production full/scoped workflow must run reconciliation regressions before committing');

console.log('PriceCharting PAL full-only reconciliation workflow tests passed.');
