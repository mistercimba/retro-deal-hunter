import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  assertCexScoutPublishBasisCurrent,
  assertOlxPublishBasisCurrent,
  assertPricechartingPalPublishBasisCurrent,
  assertVintedEnrichPublishBasisCurrent,
  assertVintedFreshPublishBasisCurrent,
  inspectCexScoutPublishBasis,
  inspectOlxPublishBasis,
  inspectPricechartingPalPublishBasis,
  inspectVintedEnrichPublishBasis,
  inspectVintedFreshPublishBasis,
  isCexScoutPublishInvalidatingPath,
  isOlxPublishInvalidatingPath,
  isPricechartingPalPublishInvalidatingPath,
  isVintedEnrichPublishInvalidatingPath,
  isVintedFreshPublishInvalidatingPath
} from './publish-basis-guard.mjs';

assert.equal(isOlxPublishInvalidatingPath('.github/workflows/olx-search.yml'), true);
assert.equal(isOlxPublishInvalidatingPath('scripts/cex-match.mjs'), true);
assert.equal(isOlxPublishInvalidatingPath('scripts/test-cex-match.mjs'), false);
assert.equal(isOlxPublishInvalidatingPath('config/feedback.json'), true);
assert.equal(isOlxPublishInvalidatingPath('data/reference/cex-pt-catalog.json'), true);
assert.equal(isOlxPublishInvalidatingPath('data/reference/cex-lookup/ps1/t.json'), false,
  'derived lookup shards are not valuation inputs');
assert.equal(isOlxPublishInvalidatingPath('data/olx-candidates.json'), false);
assert.equal(isOlxPublishInvalidatingPath('docs/ROADMAP.md'), false);

assert.equal(isPricechartingPalPublishInvalidatingPath('.github/workflows/pricecharting-pal-refresh.yml'), true);
assert.equal(isPricechartingPalPublishInvalidatingPath('tools/pricecharting-pal-scraper/scrape.py'), true);
assert.equal(isPricechartingPalPublishInvalidatingPath('scripts/build-pricecharting-pal-catalog.mjs'), true);
assert.equal(isPricechartingPalPublishInvalidatingPath('scripts/pricecharting.mjs'), true);
assert.equal(isPricechartingPalPublishInvalidatingPath('scripts/publish-basis-guard.mjs'), true);
assert.equal(isPricechartingPalPublishInvalidatingPath('data/reference/pricecharting-pal-catalog.json'), true);
assert.equal(isPricechartingPalPublishInvalidatingPath('data/reference/pricecharting-pal-supplement.json'), true);
assert.equal(isPricechartingPalPublishInvalidatingPath('scripts/cex-match.mjs'), false);
assert.equal(isPricechartingPalPublishInvalidatingPath('scripts/test-pricecharting-pal-refresh-workflow.mjs'), false);
assert.equal(isPricechartingPalPublishInvalidatingPath('docs/ROADMAP.md'), false);

assert.equal(isCexScoutPublishInvalidatingPath('.github/workflows/cex-value-scout.yml'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/cex-value-scout.mjs'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/cex-lookup-index.mjs'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/cex-value-scout-local.mjs'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/cex-value-scout-pagination.mjs'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/pricecharting-local-catalog.mjs'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/report-cex-catalog-events.mjs'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/publish-basis-guard.mjs'), true);
assert.equal(isCexScoutPublishInvalidatingPath('data/reference/cex-pt-catalog.json'), true);
assert.equal(isCexScoutPublishInvalidatingPath('data/reference/cex-lookup/ps1/t.json'), false,
  'lookup shards are generated outputs, not scout inputs');
assert.equal(isCexScoutPublishInvalidatingPath('data/reference/pricecharting-pal-catalog.json'), true);
assert.equal(isCexScoutPublishInvalidatingPath('data/reference/pricecharting-pal-supplement.json'), true);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/enrich-cex-semantic.mjs'), false);
assert.equal(isCexScoutPublishInvalidatingPath('scripts/test-cex-workflow-concurrency.mjs'), false);
assert.equal(isCexScoutPublishInvalidatingPath('data/cex-review.json'), false);
assert.equal(isCexScoutPublishInvalidatingPath('docs/ROADMAP.md'), false);

assert.equal(isVintedFreshPublishInvalidatingPath('.github/workflows/vinted-search.yml'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/search-vinted.mjs'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/triage.mjs'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/targets/zelda.mjs'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/publish-fresh-listings.mjs'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/push-fresh-listings.sh'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('config/searches.json'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('config/feedback.json'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('data/reference/pricecharting-pal-catalog.json'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('data/reference/pricecharting-pal-supplement.json'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/cex-value-scout.mjs'), false);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/vinted-visual-enrich.mjs'), false);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/test-vinted-workflow-budget.mjs'), false);
assert.equal(isVintedFreshPublishInvalidatingPath('data/fresh-listings.json'), false);
assert.equal(isVintedFreshPublishInvalidatingPath('docs/ROADMAP.md'), false);

assert.equal(isVintedEnrichPublishInvalidatingPath('.github/workflows/vinted-search.yml'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/enrich-new-versioned.mjs'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/vinted-visual-enrich.mjs'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/targets/zelda.mjs'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/enrich-cex-semantic.mjs'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/cex-match.mjs'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('config/feedback.json'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('data/reference/cex-pt-catalog.json'), true);
assert.equal(isVintedEnrichPublishInvalidatingPath('data/reference/cex-lookup/ps1/t.json'), false,
  'derived lookup shards must not abort enrichment publication');
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/search-vinted.mjs'), false);
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/cex-value-scout.mjs'), false);
assert.equal(isVintedEnrichPublishInvalidatingPath('scripts/test-vinted-workflow-budget.mjs'), false);
assert.equal(isVintedEnrichPublishInvalidatingPath('data/fresh-listings.json'), false);
assert.equal(isVintedEnrichPublishInvalidatingPath('docs/ROADMAP.md'), false);

const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'publish-basis-guard-'));
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
const write = async (relativePath, content) => {
  const fullPath = path.join(repo, relativePath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, content, 'utf8');
};
const commitAll = (message) => {
  git('add', '.');
  git('commit', '-m', message);
  return git('rev-parse', 'HEAD');
};

try {
  git('init');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');

  await write('scripts/runtime.mjs', 'export const version = 1;\n');
  await write('scripts/test-runtime.mjs', 'export const testVersion = 1;\n');
  await write('scripts/cex-match.mjs', 'export const matcher = 1;\n');
  await write('scripts/cex-value-scout.mjs', 'export const scout = 1;\n');
  await write('scripts/enrich-cex-semantic.mjs', 'export const enrich = 1;\n');
  await write('scripts/search-vinted.mjs', 'export const search = 1;\n');
  await write('scripts/vinted-visual-enrich.mjs', 'export const visual = 1;\n');
  await write('scripts/test-cex-workflow-concurrency.mjs', 'export const testVersion = 1;\n');
  await write('scripts/build-pricecharting-pal-catalog.mjs', 'export const builder = 1;\n');
  await write('scripts/pricecharting-local-catalog.mjs', 'export const localCatalog = 1;\n');
  await write('scripts/test-pricecharting-pal-refresh-workflow.mjs', 'export const testVersion = 1;\n');
  await write('tools/pricecharting-pal-scraper/scrape.py', 'VERSION = 1\n');
  await write('config/searches.json', '{}\n');
  await write('config/feedback.json', '{}\n');
  await write('data/olx-candidates.json', '{"items":[]}\n');
  await write('data/fresh-listings.json', '{"items":[]}\n');
  await write('data/reference/cex-pt-catalog.json', '{"version":1}\n');
  await write('data/reference/pricecharting-pal-catalog.json', '{"version":1}\n');
  await write('data/reference/pricecharting-pal-supplement.json', '{"version":1}\n');
  const baseSha = commitAll('base');

  await write('data/olx-candidates.json', '{"items":[1]}\n');
  const dataOnlySha = commitAll('data only');
  const dataOnly = inspectOlxPublishBasis(baseSha, dataOnlySha, { cwd: repo });
  assert.equal(dataOnly.safeToPublish, true, 'ordinary generated-data races must remain publishable');
  assert.deepEqual(dataOnly.invalidatingPaths, []);
  assert.doesNotThrow(() => assertOlxPublishBasisCurrent(baseSha, dataOnlySha, { cwd: repo }));

  await write('scripts/runtime.mjs', 'export const version = 2;\n');
  const runtimeChangeSha = commitAll('runtime change');
  const runtimeChange = inspectOlxPublishBasis(dataOnlySha, runtimeChangeSha, { cwd: repo });
  assert.equal(runtimeChange.safeToPublish, false, 'runtime code changes must invalidate generated OLX output');
  assert.deepEqual(runtimeChange.invalidatingPaths, ['scripts/runtime.mjs']);
  assert.throws(
    () => assertOlxPublishBasisCurrent(dataOnlySha, runtimeChangeSha, { cwd: repo }),
    /stale pipeline inputs[\s\S]*scripts\/runtime\.mjs/
  );

  await write('scripts/test-runtime.mjs', 'export const testVersion = 2;\n');
  const testOnlySha = commitAll('test only');
  assert.doesNotThrow(
    () => assertOlxPublishBasisCurrent(runtimeChangeSha, testOnlySha, { cwd: repo }),
    'test-only changes do not alter production output semantics'
  );

  await write('data/reference/cex-pt-catalog.json', '{"version":2}\n');
  const referenceChangeSha = commitAll('reference change');
  assert.throws(
    () => assertOlxPublishBasisCurrent(testOnlySha, referenceChangeSha, { cwd: repo }),
    /data\/reference\/cex-pt-catalog\.json/,
    'reference-catalog changes must invalidate valuations produced from the older catalog'
  );

  await write('scripts/cex-match.mjs', 'export const matcher = 2;\n');
  const unrelatedRuntimeSha = commitAll('unrelated CeX runtime change');
  const unrelatedRuntime = inspectPricechartingPalPublishBasis(referenceChangeSha, unrelatedRuntimeSha, { cwd: repo });
  assert.equal(unrelatedRuntime.safeToPublish, true,
    'unrelated CeX runtime changes must not abort a long PAL refresh');
  assert.deepEqual(unrelatedRuntime.invalidatingPaths, []);

  await write('scripts/build-pricecharting-pal-catalog.mjs', 'export const builder = 2;\n');
  const builderChangeSha = commitAll('PAL builder change');
  assert.throws(
    () => assertPricechartingPalPublishBasisCurrent(unrelatedRuntimeSha, builderChangeSha, { cwd: repo }),
    /PriceCharting PAL outputs were generated from stale pipeline inputs[\s\S]*build-pricecharting-pal-catalog\.mjs/,
    'PAL runtime changes must invalidate a snapshot generated by older code'
  );

  await write('scripts/test-pricecharting-pal-refresh-workflow.mjs', 'export const testVersion = 2;\n');
  const pcTestOnlySha = commitAll('PAL test-only change');
  assert.doesNotThrow(
    () => assertPricechartingPalPublishBasisCurrent(builderChangeSha, pcTestOnlySha, { cwd: repo }),
    'test-only changes do not change the generated PAL catalog'
  );

  await write('data/reference/pricecharting-pal-supplement.json', '{"version":2}\n');
  const supplementChangeSha = commitAll('PAL supplement change');
  assert.throws(
    () => assertPricechartingPalPublishBasisCurrent(pcTestOnlySha, supplementChangeSha, { cwd: repo }),
    /pricecharting-pal-supplement\.json/,
    'the supplement is a reconciliation input and must invalidate an older full refresh'
  );

  await write('tools/pricecharting-pal-scraper/scrape.py', 'VERSION = 2\n');
  const scraperChangeSha = commitAll('PAL scraper change');
  assert.throws(
    () => assertPricechartingPalPublishBasisCurrent(supplementChangeSha, scraperChangeSha, { cwd: repo }),
    /tools\/pricecharting-pal-scraper\/scrape\.py/,
    'scraper changes must invalidate a snapshot produced by the older scraper'
  );

  await write('scripts/enrich-cex-semantic.mjs', 'export const enrich = 2;\n');
  const unrelatedCexRuntimeSha = commitAll('unrelated CeX enrichment change');
  const unrelatedCexRuntime = inspectCexScoutPublishBasis(scraperChangeSha, unrelatedCexRuntimeSha, { cwd: repo });
  assert.equal(unrelatedCexRuntime.safeToPublish, true,
    'CeX enrichment runtime outside the scout path must not abort a value-scout publication');
  assert.deepEqual(unrelatedCexRuntime.invalidatingPaths, []);

  await write('scripts/cex-value-scout.mjs', 'export const scout = 2;\n');
  const scoutRuntimeSha = commitAll('CeX scout runtime change');
  assert.throws(
    () => assertCexScoutPublishBasisCurrent(unrelatedCexRuntimeSha, scoutRuntimeSha, { cwd: repo }),
    /CeX Value Scout outputs were generated from stale pipeline inputs[\s\S]*cex-value-scout\.mjs/,
    'CeX scout runtime changes must invalidate outputs generated by older code'
  );

  await write('scripts/test-cex-workflow-concurrency.mjs', 'export const testVersion = 2;\n');
  const cexTestOnlySha = commitAll('CeX scout test-only change');
  assert.doesNotThrow(
    () => assertCexScoutPublishBasisCurrent(scoutRuntimeSha, cexTestOnlySha, { cwd: repo }),
    'test-only changes must not invalidate CeX scout output'
  );

  await write('data/reference/pricecharting-pal-catalog.json', '{"version":2}\n');
  const cexReferenceSha = commitAll('CeX scout PriceCharting input change');
  assert.throws(
    () => assertCexScoutPublishBasisCurrent(cexTestOnlySha, cexReferenceSha, { cwd: repo }),
    /pricecharting-pal-catalog\.json/,
    'PriceCharting catalog changes must invalidate CeX opportunities generated from the older catalog'
  );

  await write('data/fresh-listings.json', '{"items":[{"id":1}]}\n');
  const vintedDataRaceSha = commitAll('Vinted generated-data race');
  assert.doesNotThrow(
    () => assertVintedFreshPublishBasisCurrent(cexReferenceSha, vintedDataRaceSha, { cwd: repo }),
    'Vinted fresh publication must tolerate ordinary generated-data races'
  );
  assert.doesNotThrow(
    () => assertVintedEnrichPublishBasisCurrent(cexReferenceSha, vintedDataRaceSha, { cwd: repo }),
    'Vinted enrichment must tolerate ordinary generated-data races'
  );

  await write('scripts/search-vinted.mjs', 'export const search = 2;\n');
  const vintedFreshRuntimeSha = commitAll('Vinted fresh runtime change');
  assert.throws(
    () => assertVintedFreshPublishBasisCurrent(vintedDataRaceSha, vintedFreshRuntimeSha, { cwd: repo }),
    /Vinted fresh outputs were generated from stale pipeline inputs[\s\S]*search-vinted\.mjs/,
    'Vinted search changes must invalidate a fresh feed generated by older code'
  );
  assert.doesNotThrow(
    () => assertVintedEnrichPublishBasisCurrent(vintedDataRaceSha, vintedFreshRuntimeSha, { cwd: repo }),
    'fresh-search-only runtime changes must not abort heavy Vinted output'
  );

  await write('scripts/test-runtime.mjs', 'export const testVersion = 3;\n');
  const vintedTestOnlySha = commitAll('Vinted test-only change');
  assert.doesNotThrow(
    () => assertVintedFreshPublishBasisCurrent(vintedFreshRuntimeSha, vintedTestOnlySha, { cwd: repo }),
    'test-only changes must not invalidate Vinted fresh output'
  );
  assert.doesNotThrow(
    () => assertVintedEnrichPublishBasisCurrent(vintedFreshRuntimeSha, vintedTestOnlySha, { cwd: repo }),
    'test-only changes must not invalidate Vinted enrichment output'
  );

  await write('config/searches.json', '{"version":2}\n');
  const vintedConfigSha = commitAll('Vinted search config change');
  assert.throws(
    () => assertVintedFreshPublishBasisCurrent(vintedTestOnlySha, vintedConfigSha, { cwd: repo }),
    /config\/searches\.json/,
    'Vinted discovery config changes must invalidate old fresh results'
  );
  assert.throws(
    () => assertVintedEnrichPublishBasisCurrent(vintedTestOnlySha, vintedConfigSha, { cwd: repo }),
    /config\/searches\.json/,
    'configuration changes must invalidate heavy Vinted output'
  );

  await write('scripts/vinted-visual-enrich.mjs', 'export const visual = 2;\n');
  const vintedVisualSha = commitAll('Vinted visual runtime change');
  const freshAfterVisual = inspectVintedFreshPublishBasis(vintedConfigSha, vintedVisualSha, { cwd: repo });
  assert.equal(freshAfterVisual.safeToPublish, true,
    'heavy visual changes must not abort an already-generated Vinted fresh feed');
  assert.deepEqual(freshAfterVisual.invalidatingPaths, []);
  const enrichAfterVisual = inspectVintedEnrichPublishBasis(vintedConfigSha, vintedVisualSha, { cwd: repo });
  assert.equal(enrichAfterVisual.safeToPublish, false);
  assert.deepEqual(enrichAfterVisual.invalidatingPaths, ['scripts/vinted-visual-enrich.mjs']);
} finally {
  await fs.rm(repo, { recursive: true, force: true });
}

console.log('Publish basis guard tests passed.');