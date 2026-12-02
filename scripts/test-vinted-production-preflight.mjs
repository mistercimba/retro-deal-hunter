import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const workflow = await fs.readFile(new URL('../.github/workflows/vinted-search.yml', import.meta.url), 'utf8');
const enrichStart = workflow.indexOf('  enrich:');
assert.ok(enrichStart >= 0, 'Vinted workflow must keep the heavy enrichment job');
const enrich = workflow.slice(enrichStart);

assert.match(enrich, /- name: Preflight heavy enrichment entrypoints/,
  'Vinted heavy enrichment must use the lightweight production preflight');
assert.doesNotMatch(enrich, /npm run check/,
  'Vinted production enrichment must not rerun the full static regression suite');
assert.doesNotMatch(enrich, /node scripts\/test-[^\s]+\.mjs/,
  'Vinted production enrichment must not execute static regression files');

for (const script of [
  'prune-operational-state.mjs',
  'enrich-new-versioned.mjs',
  'vinted-visual-evidence.mjs',
  'vinted-visual-provider-gemini.mjs',
  'vinted-visual-enrich.mjs',
  'enrich-cex-semantic.mjs',
  'vinted-run-status.mjs',
  'vinted-schedule-policy.mjs'
]) {
  assert.ok(enrich.includes(`node --check scripts/${script}`),
    `Vinted production preflight must syntax-check ${script}`);
}

assert.equal((workflow.match(/runs-on: windows-latest/g) ?? []).length, 2,
  'Both Vinted production jobs must use the validated Windows/Edge transport');
assert.doesNotMatch(workflow, /SCRAPPA_API_KEY/,
  'Normal Vinted production must not depend on the Scrappa secret after direct cutover');
assert.match(workflow, /VINTED_DISCOVERY_PROVIDER: direct-browser/);
assert.match(enrich, /VINTED_DETAIL_PROVIDER: direct-browser/);
assert.equal((workflow.match(/Install Vinted browser controller/g) ?? []).length, 2,
  'Discovery and enrichment must both install the browser controller');
assert.match(enrich, /node --check scripts\/vinted-direct-browser\.mjs/);
assert.match(enrich, /node --check scripts\/vinted-detail-provider\.mjs/);

assert.match(enrich, /VINTED_DETAIL_REQUEST_BUDGET: '1'/);
assert.match(enrich, /VINTED_VISUAL_MAX_LISTINGS: '6'/);
assert.match(enrich, /VINTED_VISUAL_MAX_API_REQUESTS: '10'/);
assert.match(enrich, /VINTED_VISUAL_PHASE_BUDGET_MS: '180000'/);
assert.match(enrich, /CEX_MAX_QUERIES: '40'/);
assert.match(enrich, /PC_MARKETPLACE_REQUEST_BUDGET: '0'/);

console.log('Vinted lightweight heavy-enrichment production preflight tests passed.');
