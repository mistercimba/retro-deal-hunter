import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { bundleParseIsValuable } from './bundle-parser.mjs';
import { sanitizeVintedReviewPayload } from './semantic-review-input.mjs';
import { enrichVintedVisualRows, selectVintedVisualRows } from './vinted-visual-evidence.mjs';

const workflow = await fs.readFile(new URL('../.github/workflows/vinted-search.yml', import.meta.url), 'utf8');
const readme = await fs.readFile(new URL('../README.md', import.meta.url), 'utf8');
const workflowStatus = await fs.readFile(new URL('../docs/workflow-status.md', import.meta.url), 'utf8');

const scheduleBlock = workflow.slice(workflow.indexOf('  schedule:'), workflow.indexOf('\npermissions:'));
const crons = [...scheduleBlock.matchAll(/^\s*- cron:\s*['"]([^'"]+)['"]\s*$/gm)].map((match) => match[1]);
assert.deepEqual(crons, ['20 7-23 * * *'], 'Vinted runs hourly at :20 from 07 to 23 UTC (public repository since 2026-12-02)');
assert.match(workflow, /workflow_dispatch:[\s\S]*trigger_source:[\s\S]*options: \[manual, external_scheduler\]/, 'dispatch supports normalized production sources');
assert.match(workflow, /default: true[\s\S]*type: boolean/, 'manual force defaults to true');
assert.doesNotMatch(workflow, /^\s{2}push:\s*$/m, 'push must not trigger Vinted live work');
assert.match(workflow, /actions: read/, 'Actions run inspection has read permission');

const jobsStart = workflow.indexOf('\njobs:');
const topLevel = workflow.slice(0, jobsStart);
assert.doesNotMatch(topLevel, /^concurrency:/m, 'workflow-wide concurrency must not let old heavy Vinted work block a new discovery job');

const discoverStart = workflow.indexOf('  discover:');
const enrichStart = workflow.indexOf('  enrich:');
assert.ok(discoverStart >= 0 && enrichStart > discoverStart, 'Vinted workflow has discovery and enrichment jobs');
const discover = workflow.slice(discoverStart, enrichStart);
const enrich = workflow.slice(enrichStart);

assert.match(discover, /group: vinted-fresh-discovery/, 'Vinted discovery has its own concurrency lane');
assert.doesNotMatch(discover, /cex-shared-state/, 'fresh Vinted discovery must never wait on CeX shared state');
assert.match(discover, /timeout-minutes: 8/, 'direct-browser discovery has a bounded timeout including browser startup headroom');
assert.match(discover, /VINTED_SEARCH_REQUEST_BUDGET: '6'/, 'direct discovery preserves the six-request search budget');
assert.doesNotMatch(discover, /VINTED_DETAIL_REQUEST_BUDGET|CEX_MAX_QUERIES|CEX_CACHE_TTL_HOURS|PC_MARKETPLACE_REQUEST_BUDGET/, 'discovery owns no detail/CeX/PriceCharting budget');
assert.doesNotMatch(discover, /VINTED_VISUAL_|GEMINI_API_KEY|vinted-visual-enrich/, 'Gemini visual analysis must never enter the fast discovery lane');
assert.match(discover, /node scripts\/search-with-retry\.mjs/);
assert.match(discover, /node scripts\/triage\.mjs/);
assert.match(discover, /node scripts\/publish-fresh-listings\.mjs vinted/);
assert.match(discover, /node --check scripts\/publish-basis-guard\.mjs/, 'fresh discovery preflight validates the stale-publication guard syntax');
assert.match(discover, /bash scripts\/push-fresh-listings\.sh vinted/);
assert.doesNotMatch(discover, /enrich-new-versioned\.mjs|enrich-cex-semantic\.mjs/, 'fast job contains no heavy enrichment');
assert.doesNotMatch(workflow, /npm run search/, 'production workflow must not rerun the combined search+detail+CeX script');
assert.equal([...workflow.matchAll(/node scripts\/search-with-retry\.mjs/g)].length, 1, 'Vinted discovery executes exactly once per production run');

const prepareIndex = discover.indexOf('Prepare Vinted fresh feed and handoff snapshot');
const pushIndex = discover.indexOf('Publish Vinted fresh feed immediately');
const uploadIndex = discover.indexOf('Upload Vinted discovery handoff');
assert.ok(prepareIndex >= 0 && prepareIndex < pushIndex, 'fresh feed is prepared before its immediate push');
assert.ok(pushIndex < uploadIndex, 'fresh publication happens before artifact handoff can delay/fail');
assert.match(discover, /\/tmp\/vinted-discovery-state\.tgz/, 'discovery state is snapshotted outside the worktree before the fresh push');
assert.match(discover, /VINTED_FRESH_CANDIDATES_SNAPSHOT: \/tmp\/vinted-fresh-candidates\.json/, 'fresh push has the current Vinted candidates available for race regeneration');
assert.match(discover, /actions\/upload-artifact@v6/, 'discovery hands state to heavy enrichment without committing intermediate search files');

assert.match(enrich, /needs: discover/, 'heavy enrichment waits for the completed discovery handoff');
assert.match(enrich, /group: cex-shared-state[\s\S]*queue: max/, 'only heavy enrichment waits on shared CeX state');
assert.match(enrich, /actions\/download-artifact@v7/, 'heavy job restores the exact discovery state from the same run');
assert.match(enrich, /tar -xzf \/tmp\/vinted-discovery-artifact\/vinted-discovery-state\.tgz -C \./);
assert.match(enrich, /VINTED_DETAIL_REQUEST_BUDGET: '1'/, 'detail budget remains one request');
assert.match(enrich, /CEX_MAX_QUERIES: '40'/, 'CeX budget remains 40 queries');
assert.match(enrich, /CEX_CACHE_TTL_HOURS: '24'/, 'CeX cache TTL remains 24 hours');
assert.match(enrich, /PC_MARKETPLACE_REQUEST_BUDGET: '0'/, 'retired PriceCharting network budget stays zero');
assert.match(enrich, /VINTED_VISUAL_PROVIDER_MODULE: '\.\/scripts\/vinted-visual-provider-gemini\.mjs'/, 'heavy job enables the Vinted Gemini adapter');
assert.match(enrich, /VINTED_VISUAL_MAX_LISTINGS: '6'/, 'visual deep discovery has a bounded six-listing budget');
assert.match(enrich, /VINTED_VISUAL_MAX_API_REQUESTS: '10'/, 'visual deep discovery reserves bounded retry/fallback request headroom');
assert.match(enrich, /VINTED_VISUAL_MAX_IMAGES_PER_LISTING: '6'/, 'visual deep discovery bounds gallery size');
assert.match(enrich, /VINTED_VISUAL_PHASE_BUDGET_MS: '180000'/, 'visual deep discovery has a three-minute wall-clock budget');
assert.match(enrich, /node scripts\/enrich-new-versioned\.mjs/);
assert.match(enrich, /node scripts\/vinted-visual-enrich\.mjs/);
assert.match(enrich, /node scripts\/enrich-cex-semantic\.mjs/);
assert.match(enrich, /node --check scripts\/publish-basis-guard\.mjs/, 'heavy enrichment preflight validates the stale-publication guard syntax');
assert.ok(enrich.indexOf('node scripts/enrich-new-versioned.mjs') < enrich.indexOf('node scripts/vinted-visual-enrich.mjs'), 'visual analysis runs only after item details exist');
assert.ok(enrich.indexOf('node scripts/vinted-visual-enrich.mjs') < enrich.indexOf('node scripts/enrich-cex-semantic.mjs'), 'visual findings reach semantic/CeX valuation in the same heavy job');
assert.doesNotMatch(enrich, /search-with-retry\.mjs|node scripts\/search-vinted\.mjs/, 'heavy job never spends a second discovery search budget');
assert.match(enrich, /VINTED_ENRICH_PUBLISH_BASIS_SHA="\$\(git rev-parse HEAD\)"/,
  'heavy Vinted publisher captures the generation basis before creating its result commit');
assert.match(enrich, /git commit -m "Update Vinted search results"[\s\S]*PUBLISH_BASIS_PROFILE=vinted-enrich PUBLISH_BASIS_SHA="\$VINTED_ENRICH_PUBLISH_BASIS_SHA" \\\s+bash scripts\/pull-rebase-notification-state\.sh/,
  'successful heavy Vinted output must validate its generation basis, rebase and merge the notification ledger');
assert.doesNotMatch(enrich, /git rebase origin\/main/, 'a plain rebase loses the run when the ledger conflicts (#70)');
assert.match(enrich, /bash -n scripts\/pull-rebase-notification-state\.sh/, 'heavy enrichment preflight validates the rebase helper');

assert.match(workflow, /inputs\.force[\s\S]*Scan decision: execute \(forced manual dispatch\)/, 'forced dispatch bypasses deduplication');
assert.match(workflow, /VINTED_DECISION_MODE=.*native_fallback.*external_retry/, 'source-specific policy distinguishes fallback and retries');
assert.match(workflow, /VINTED_WORKFLOW_RUNS_PATH/, 'decisions inspect workflow failures');
assert.match(workflow, /Actions API unavailable; conservatively executing/, 'API failure executes conservatively');
assert.match(workflow, /node scripts\/vinted-schedule-policy\.mjs record-success/, 'successful full production dispatch records state');
assert.match(workflow, /git restore --worktree --staged data\/ \|\| true/, 'failed work discards partial generated data before persisting diagnostics');
assert.match(workflow, /git add data\/vinted-run-status\.json/, 'failed work persists only diagnostics');
assert.match(workflow, /fresh discovery remains published/, 'heavy failure explicitly preserves the already-published fast result');

const visualRows = [
  {
    candidate: {
      id: 'lot-1', title: 'Lote jogos GameCube', price: 25, currency: 'EUR', url: 'https://www.vinted.pt/items/lot-1',
      triage: { isBundle: true, platform: 'GameCube', score: 180, warnings: ['Inspect item details/photos'] }
    },
    detail: {
      id: 'lot-1', title: 'Lote jogos GameCube', description: 'Vendo tudo junto.', price: '25', currency: 'EUR',
      url: 'https://www.vinted.pt/items/lot-1', photoUrls: ['https://img.example/1.jpg', 'https://img.example/2.jpg']
    }
  },
  {
    candidate: { id: 'single-1', title: 'F-Zero GX', triage: { platform: 'GameCube', score: 120 } },
    detail: { id: 'single-1', title: 'F-Zero GX', description: 'Completo.', photoUrls: ['https://img.example/3.jpg'] }
  }
];
const selection = selectVintedVisualRows(visualRows, { items: {} }, 1);
assert.equal(selection.selected.length, 1);
assert.equal(selection.selected[0].id, 'lot-1', 'bundle/high-upside rows are selected ahead of ordinary singles');

const findings = [
  { type: 'game', label: 'The Legend of Zelda: The Wind Waker', confidence: 0.97, sourceImageIndex: 0, count: null, excluded: false, blocksAutomatedValuation: false, reproRisk: false, fakeRisk: false, packagingOnly: false },
  { type: 'game', label: 'Super Smash Bros. Melee', confidence: 0.96, sourceImageIndex: 1, count: null, excluded: false, blocksAutomatedValuation: false, reproRisk: false, fakeRisk: false, packagingOnly: false }
];
let visualCalls = 0;
const provider = {
  name: 'fake-vinted-vision',
  async analyze() { visualCalls += 1; return findings; },
  stats() { return { apiRequests: visualCalls }; }
};
const visual = await enrichVintedVisualRows(visualRows, { provider, state: { version: 1, items: {} }, maxListings: 1, maxImages: 6 });
assert.equal(visualCalls, 1);
assert.equal(visual.meta.completedCount, 1);
assert.equal(visual.discoveries.length, 1);
assert.equal(visual.discoveries[0].components.length, 2);
assert.equal(bundleParseIsValuable(visual.rows[0].visualBundleParse), true, 'two safe visual components promote a whole-lot valuation path');
const sanitizedVisual = sanitizeVintedReviewPayload({ items: visual.rows });
assert.equal(sanitizedVisual.meta.valuationFilteredCount, 0);
assert.equal(sanitizedVisual.payload.items[0].detail.visualBundleDerived, true);
assert.match(sanitizedVisual.payload.items[0].detail.description, /Wind Waker/);
assert.match(sanitizedVisual.payload.items[0].detail.description, /Melee/);

const productionNoiseRow = {
  candidate: {
    id: '9869072920', title: 'Jeu gameboy advance nes classics the legend of Zelda', price: 45, currency: 'EUR',
    url: 'https://www.vinted.pt/items/9869072920-jeu-gameboy-advance-nes-classics-the-legend-of-zelda',
    triage: { platform: 'NES', score: 150, warnings: ['Inspect item details/photos'] }
  },
  detail: {
    id: '9869072920', title: 'Jeu gameboy advance nes classics the legend of Zelda', price: '45', currency: 'EUR',
    url: 'https://www.vinted.pt/items/9869072920-jeu-gameboy-advance-nes-classics-the-legend-of-zelda',
    description: 'Très bon état\nY2k 90s cute cutecore kawaii Disney princess www collection figure figurine Lolita babydoll Sanrio hello kitty kuromi cat Barbie doll vintage collection toy argentique appareil photo vidéo bratz doll jouets jeux rétro jeux combat doa fight gamer retro MMORPG Disney',
    photoUrls: ['https://img.example/zelda-gba.jpg']
  }
};
const oneGameProvider = {
  name: 'fake-single-game-vision',
  async analyze() {
    return [{ type: 'game', label: 'NES Classics: The Legend of Zelda (Game Boy Advance)', confidence: 0.95, sourceImageIndex: 0, count: null, excluded: false, blocksAutomatedValuation: false, reproRisk: false, fakeRisk: false, packagingOnly: false }];
  }
};
const productionNoise = await enrichVintedVisualRows([productionNoiseRow], {
  provider: oneGameProvider, state: { version: 1, items: {} }, maxListings: 1
});
assert.equal(productionNoise.discoveries.length, 1, 'single high-confidence visual identity remains visible to deep discovery');
assert.equal(productionNoise.discoveries[0].components.length, 1);
assert.equal(productionNoise.discoveries[0].visualBundleValuable, false,
  'condition/tag-spam lines must not combine with one visual game into a synthetic whole-lot valuation');
assert.equal(bundleParseIsValuable(productionNoise.rows[0].visualBundleParse), false);
assert.equal(sanitizeVintedReviewPayload({ items: productionNoise.rows }).payload.items[0].detail.visualBundleDerived, undefined,
  'single visual identity does not rewrite seller text into a synthetic bundle');

let cacheUnexpectedCalls = 0;
const cached = await enrichVintedVisualRows(visualRows, {
  provider: { async analyze() { cacheUnexpectedCalls += 1; throw new Error('cache should have prevented this'); } },
  state: visual.state,
  maxListings: 1
});
assert.equal(cacheUnexpectedCalls, 0, 'unchanged completed visual evidence is reused without another Gemini request');
assert.equal(cached.meta.cachedReuseCount, 1);

let staleVersionCalls = 0;
await enrichVintedVisualRows(visualRows, {
  provider: { async analyze() { staleVersionCalls += 1; return findings; } },
  state: { ...visual.state, version: 1 },
  maxListings: 1
});
assert.equal(staleVersionCalls, 1, 'older derived visual state is invalidated when bundle-promotion semantics change');

const riskyProvider = {
  name: 'fake-risk-vision',
  async analyze() {
    return [{ type: 'repro-risk', label: 'Possible reproduction cartridge', confidence: 0.98, sourceImageIndex: 0, count: null, excluded: false, blocksAutomatedValuation: true, reproRisk: true, fakeRisk: false, packagingOnly: false }];
  }
};
const risky = await enrichVintedVisualRows([visualRows[0]], { provider: riskyProvider, state: { version: 1, items: {} }, maxListings: 1 });
assert.equal(risky.rows[0].skipAutomatedValuation, true, 'high-confidence visual repro risk blocks automated valuation');
const sanitizedRisky = sanitizeVintedReviewPayload({ items: risky.rows });
assert.equal(sanitizedRisky.payload.items.length, 0);
assert.equal(sanitizedRisky.meta.valuationFilteredCount, 1);

assert.doesNotMatch(readme, /Status: PAUSED|quota\/subscription is exhausted/, 'README no longer reports a pause');
assert.doesNotMatch(workflowStatus, /automatic schedule paused|Why it is paused/, 'workflow documentation no longer reports a pause');
for (const document of [readme, workflowStatus]) {
  assert.match(document, /35068025938/, 'documentation identifies the validated direct-browser production run');
  assert.match(document, /direct-browser/i, 'documentation identifies the active direct-browser Vinted provider');
  assert.match(document, /zero Scrappa|0 Scrappa/i, 'documentation records zero Scrappa usage for validated Vinted production');
  assert.match(document, /07:20[\s\S]*19:20/, 'documentation gives the primary external cadence');
  assert.match(document, /07:50[\s\S]*19:50/, 'documentation gives the fallback cadence');
}

console.log('Vinted fast discovery, visual deep discovery, and heavy enrichment workflow tests passed.');