import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const packageJson = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
const vinted = packageJson.scripts.search;
const vintedSearch = vinted.indexOf('search-with-retry.mjs');
const vintedTriage = vinted.indexOf('triage.mjs');
const vintedPublish = vinted.indexOf('publish-fresh-listings.mjs vinted');
const vintedPush = vinted.indexOf('push-fresh-listings.sh vinted');
const vintedDetail = vinted.indexOf('enrich-new-versioned.mjs');
const vintedCex = vinted.indexOf('enrich-cex-semantic.mjs');
assert.ok(vintedSearch >= 0 && vintedSearch < vintedTriage);
assert.ok(vintedTriage < vintedPublish, 'Vinted feed is built from the triaged new-ID surface');
assert.ok(vintedPublish < vintedPush, 'Vinted feed is pushed immediately after publication');
assert.ok(vintedPush < vintedDetail, 'Vinted fast feed must publish before item-detail work');
assert.ok(vintedPush < vintedCex, 'Vinted fast feed must publish before CeX valuation');

const olxHeavy = await fs.readFile(new URL('../.github/workflows/olx-search.yml', import.meta.url), 'utf8');
assert.doesNotMatch(olxHeavy, /publish-fresh-listings\.mjs olx/, 'heavy OLX workflow must not own the fresh publisher');
assert.doesNotMatch(olxHeavy, /run-olx-fresh\.mjs/, 'heavy OLX workflow must not own the Fresh recovery orchestrator');
assert.doesNotMatch(olxHeavy, /push-fresh-listings\.sh olx/, 'heavy OLX workflow must not own the fresh push');
assert.doesNotMatch(olxHeavy, /OLX_FRESH_REQUEST_BUDGET/, 'fresh request budget belongs only to the independent fast lane');
assert.match(olxHeavy, /group: olx-retro-search/);
assert.match(olxHeavy, /group: cex-shared-state/);
assert.match(olxHeavy, /node scripts\/search-olx\.mjs/);
assert.match(olxHeavy, /node --check scripts\/olx-source-health\.mjs/, 'heavy preflight must syntax-check the source-health guard');
assert.match(olxHeavy, /node --check scripts\/probe-olx-source\.mjs/, 'heavy preflight may retain syntax validation for the diagnostic probe helper');
assert.doesNotMatch(olxHeavy, /OLX_SOURCE_PROBE_REQUESTS:/,
  'normal Heavy must not reserve requests for the temporary recovery probe after production recovery is proven');
assert.match(olxHeavy, /OLX_SEARCH_REQUEST_BUDGET: '60'/,
  'normal Heavy must restore the established 60-request search budget');
assert.doesNotMatch(olxHeavy, /\n\s*node scripts\/probe-olx-source\.mjs\s*\n/,
  'normal Heavy execution must not spend live requests on the temporary recovery probe');
const olxHeavySearch = olxHeavy.indexOf('node scripts/search-olx.mjs');
const olxHeavyHealth = olxHeavy.indexOf('node scripts/olx-source-health.mjs data/olx-new-review.json');
const olxHeavyRefine = olxHeavy.indexOf('node scripts/refine-olx-output.mjs');
const olxHeavyRecordSuccess = olxHeavy.indexOf('node scripts/olx-schedule-policy.mjs record-success');
assert.ok(olxHeavySearch >= 0 && olxHeavySearch < olxHeavyHealth,
  'heavy source health must still be checked immediately after the live search output exists');
assert.ok(olxHeavyHealth < olxHeavyRefine,
  'a total OLX search outage must fail before heavy postprocessing and downstream enrichment');
assert.ok(olxHeavyHealth < olxHeavyRecordSuccess,
  'a total OLX search outage must never be recorded as a successful production scan');

const olxFresh = await fs.readFile(new URL('../.github/workflows/olx-fresh-listings.yml', import.meta.url), 'utf8');
assert.match(olxFresh, /name: OLX Fresh Listings/);
assert.match(olxFresh, /workflow_run:/);
assert.match(olxFresh, /workflows: \["OLX Retro Search"\]/);
assert.match(olxFresh, /types: \[requested\]/, 'fresh lane must trigger when a real heavy workflow is requested, not when it finally starts');
assert.match(olxFresh, /workflow_dispatch:/);
assert.match(olxFresh, /schedule:/, 'emergency OLX Fresh coverage must not wait for the Heavy cadence');
assert.match(olxFresh, /cron: '8,38 \* \* \* \*'/, 'emergency SERP coverage must run every 30 minutes');
assert.match(olxFresh, /push:/, 'merging a Fresh recovery change must trigger immediate SERP coverage');
assert.match(olxFresh, /branches: \[main\]/);
assert.match(olxFresh, /\.github\/workflows\/olx-fresh-listings\.yml/,
  'post-merge trigger must include Fresh workflow changes');
assert.match(olxFresh, /config\/olx-fresh-serp\.json/,
  'post-merge trigger must immediately validate SERP-query changes');
assert.match(olxFresh, /config\/olx-serp-recall-baseline\.json/,
  'post-merge trigger must immediately validate recall-baseline changes');
assert.match(olxFresh, /scripts\/olx-serp-fresh\.mjs/,
  'post-merge trigger must immediately validate the SERP adapter');
assert.match(olxFresh, /scripts\/olx-serp-aggregate-shadow\.mjs/,
  'post-merge trigger must immediately validate aggregate shadow changes');
assert.match(olxFresh, /scripts\/olx-serp-recall-audit\.mjs/,
  'post-merge trigger must immediately validate SERP recall observability');
assert.match(olxFresh, /scripts\/olx-serp-review\.mjs/,
  'post-merge trigger must immediately validate the SERP review handoff');
assert.match(olxFresh, /scripts\/run-olx-fresh\.mjs/,
  'post-merge trigger must immediately validate Fresh orchestrator changes');
assert.match(olxFresh, /group: olx-fresh-listings/);
assert.match(olxFresh, /cancel-in-progress: true/, 'newer fresh discovery should supersede an older fast-lane run');
assert.match(
  olxFresh,
  /github\.event\.workflow_run\.event != 'schedule'/,
  'native scheduled Heavy fallback requests must not execute a duplicate OLX fresh scan before deduplication'
);
assert.match(olxFresh, /github\.event_name == 'workflow_dispatch'/, 'manual direct fresh runs must remain available');
assert.match(olxFresh, /github\.event_name == 'schedule'/, 'direct emergency scheduled runs must execute');
assert.match(olxFresh, /github\.event_name == 'push'/, 'post-merge direct emergency run must execute');
assert.doesNotMatch(olxFresh, /olx-retro-search/);
assert.match(olxFresh, /timeout-minutes: 10/, 'Fresh browser recovery remains independently bounded with enough headroom for the 40-request ceiling');
assert.match(olxFresh, /SCRAPPA_API_KEY: \$\{\{ secrets\.SCRAPPA_API_KEY \}\}/,
  'SERP recovery must use only the existing repository Scrappa secret');
assert.match(olxFresh, /OLX_SOURCE_PROBE_REQUESTS: '3'/);
assert.match(olxFresh, /OLX_FRESH_REQUEST_BUDGET: '37'/);
assert.match(olxFresh, /OLX_FRESH_SERP_REQUEST_BUDGET: '3'/,
  'SERP recovery is hard-bounded to three provider requests per run');
assert.match(olxFresh, /OLX_FRESH_SEARCH_DELAY_MS: '700'/);
assert.match(olxFresh, /OLX_FRESH_SERP_ONLY:/,
  'scheduled/post-merge emergency runs must select SERP-only mode');
assert.match(olxFresh, /github\.event_name == 'schedule' \|\| github\.event_name == 'push'/,
  'only scheduled/post-merge emergency runs should skip direct OLX probes');
const olxFreshRun = olxFresh.indexOf('node scripts/run-olx-fresh.mjs');
const olxPush = olxFresh.indexOf('bash scripts/push-fresh-listings.sh olx');
assert.ok(olxFreshRun >= 0 && olxFreshRun < olxPush,
  'Fresh recovery orchestration must finish before publication is pushed');
assert.equal(3 + 37, 40, 'normal direct Fresh recovery probe still preserves the established direct-OLX request ceiling');
assert.match(olxFresh, /node --check scripts\/search-olx\.mjs/, 'fast workflow may syntax-check the shared search module');
assert.match(olxFresh, /node --check scripts\/probe-olx-source\.mjs/, 'fast workflow syntax-checks the bounded direct-source probe');
assert.match(olxFresh, /node --check scripts\/olx-serp-fresh\.mjs/, 'fast workflow syntax-checks the SERP adapter');
assert.match(olxFresh, /node --check scripts\/olx-serp-aggregate-shadow\.mjs/, 'fast workflow syntax-checks aggregate shadow state');
assert.match(olxFresh, /node --check scripts\/olx-serp-recall-audit\.mjs/, 'fast workflow syntax-checks bounded SERP recall observability');
assert.match(olxFresh, /node --check scripts\/olx-serp-review\.mjs/, 'workflow syntax-checks the SERP review handoff');
assert.match(olxFresh, /node --check scripts\/run-olx-fresh\.mjs/, 'fast workflow syntax-checks the Fresh recovery orchestrator');
assert.doesNotMatch(olxFresh, /\n\s*node scripts\/probe-olx-source\.mjs\s*\n/, 'Fresh workflow must not abort before its orchestrator can choose SERP recovery');
assert.doesNotMatch(olxFresh, /\n\s*node scripts\/publish-fresh-listings\.mjs olx\s*\n/, 'Fresh workflow must route OLX publication through the recovery orchestrator');
assert.doesNotMatch(olxFresh, /node scripts\/search-olx\.mjs/, 'Fresh workflow must never execute the full direct OLX search');
assert.equal([...olxFresh.matchAll(/search-olx\.mjs/g)].length, 1, 'search-olx may appear only once, as syntax validation');
assert.doesNotMatch(olxFresh, /node scripts\/refine-olx-output\.mjs/, 'degraded SERP recovery must not pretend to have direct-detail quality evidence');

const valuationJob = olxFresh.slice(olxFresh.indexOf('\n  valuation:'));
assert.ok(valuationJob.length > 0, 'Fresh workflow must contain a post-publication SERP valuation job');
assert.match(valuationJob, /needs: publish/, 'valuation runs only after Fresh publication completed');
assert.match(valuationJob, /group: cex-shared-state/, 'SERP valuation must preserve CeX shared-state serialization');
assert.match(valuationJob, /cancel-in-progress: false/);
assert.match(valuationJob, /timeout-minutes: 6/, 'SERP valuation has its own bounded runtime');
assert.match(valuationJob, /OLX_SERP_REVIEW_MAX_ITEMS: '12'/, 'review handoff is bounded to twelve recent rows');
assert.match(valuationJob, /OLX_SERP_REVIEW_MAX_AGE_MINUTES: '90'/, 'stale SERP observations must not remain in the active review handoff');
assert.match(valuationJob, /CEX_MAX_QUERIES: '8'/, 'degraded valuation caps live CeX lookup work');
assert.match(valuationJob, /CEX_MAX_QUEUE_ITEMS: '24'/, 'degraded valuation retains a bounded queue surface');
assert.match(valuationJob, /PC_MARKETPLACE_REQUEST_BUDGET: '0'/, 'degraded valuation must not add marketplace PriceCharting HTTP traffic');
assert.match(valuationJob, /OLX_REVIEW_PATH: data\/olx-serp-review\.json/);
assert.match(valuationJob, /OLX_REVIEW_MANIFEST_PATH: data\/olx-serp-review-generation\.json/);
assert.match(valuationJob, /node scripts\/enrich-cex-semantic\.mjs/, 'safe title-only rows reuse the existing semantic valuation stack');
assert.match(valuationJob, /PUBLISH_BASIS_SHA="\$OLX_SERP_VALUATION_BASIS_SHA" bash scripts\/pull-rebase-notification-state\.sh/,
  'valuation publication keeps the existing stale-generation/rebase guard');
assert.doesNotMatch(valuationJob, /fetchOlx|search-olx\.mjs|olx-detail|GEMINI_API_KEY|OLX_VISUAL_/,
  'SERP valuation must not reintroduce direct OLX detail or visual traffic');

const productionSerpConfig = JSON.parse(await fs.readFile(new URL('../config/olx-fresh-serp.json', import.meta.url), 'utf8'));
assert.equal(productionSerpConfig.searches?.length, 3, 'incident recovery should use exactly three bounded SERP query families');
assert.equal(productionSerpConfig.maxAgeDays, 7, 'SERP recovery must reject stale indexed listings beyond seven days');
const [nintendoSerp, playstationSerp, handheldSerp] = productionSerpConfig.searches;
assert.ok(nintendoSerp.serpQuery?.startsWith('site:olx.pt/d/anuncio'),
  'Nintendo recovery must remain scoped to canonical OLX detail URLs');
assert.ok(playstationSerp.serpQuery?.startsWith('site:olx.pt/d/anuncio'),
  'PlayStation recovery must remain scoped to canonical OLX detail URLs');
assert.equal(handheldSerp.aggregateShadow, true,
  'only the handheld/Sega/Wii slot may collect aggregate shadow evidence');
assert.match(handheldSerp.serpQuery, /inurl:d\/anuncio/,
  'slot 3 hybrid must still allow canonical OLX detail results');
assert.match(handheldSerp.serpQuery, /Hoje/,
  'slot 3 hybrid must explicitly target same-day aggregate evidence');
assert.ok(productionSerpConfig.searches.every((entry) => !/\b(?:zelda|gamecube|ps2|ps1|game boy|gba|wii)\b/i.test(entry.query)),
  'synthetic provenance must stay generic so it cannot manufacture positive product evidence');

const pushScript = await fs.readFile(new URL('./push-fresh-listings.sh', import.meta.url), 'utf8');
assert.match(pushScript, /GITHUB_ACTIONS/);
assert.match(pushScript, /git add "\$FILE"/);
assert.match(pushScript, /OLX_SERP_RECALL_STATE="data\/olx-serp-recall-state\.json"/);
assert.match(pushScript, /git add "\$OLX_SERP_RECALL_STATE"/, 'OLX publisher persists bounded shadow recall state explicitly');
assert.match(pushScript, /OLX_SERP_AGGREGATE_SHADOW_STATE="data\/olx-serp-aggregate-shadow\.json"/,
  'OLX aggregate evidence must use a separate shadow state');
assert.match(pushScript, /git add "\$OLX_SERP_AGGREGATE_SHADOW_STATE"/,
  'OLX publisher persists aggregate shadow state without adding it to the Fresh feed');
assert.match(pushScript, /git add "\$OLX_SERP_RECALL_AUDIT_JSON"/, 'OLX publisher persists the machine-readable recall audit explicitly');
assert.match(pushScript, /git add "\$OLX_SERP_RECALL_AUDIT_MD"/, 'OLX publisher persists the human-readable recall audit explicitly');
assert.match(pushScript, /git push origin HEAD:main/);
assert.match(pushScript, /FRESH_PUSH_MAX_ATTEMPTS:-3/, 'fresh publisher retries a bounded number of times');
assert.match(pushScript, /if \[ "\$SOURCE" = "vinted" \]; then[\s\S]*PUBLISH_BASIS_SHA="\$\{PUBLISH_BASIS_SHA:-\$\(git rev-parse HEAD\)\}"[\s\S]*PUBLISH_BASIS_PROFILE="\$\{PUBLISH_BASIS_PROFILE:-vinted-fresh\}"/,
  'Vinted fresh publisher captures the generation basis before creating its data commit');
assert.match(pushScript, /PUBLISH_BASIS_PROFILE="\$profile" node scripts\/publish-basis-guard\.mjs "\$basis_sha" origin\/main/,
  'configured fresh publication validates its generation basis');
assert.match(pushScript, /git fetch origin main[\s\S]*validate_publish_basis_if_configured[\s\S]*git rebase origin\/main/,
  'a raced fresh push must validate current main before rebasing generated output');
assert.match(pushScript, /git rebase --abort \|\| true/, 'conflicted retry must abort cleanly');
assert.match(pushScript, /git reset --hard origin\/main/, 'conflicted retry restarts from current main');
assert.match(pushScript, /node scripts\/run-olx-fresh\.mjs/, 'OLX conflicted retry preserves the same bounded recovery policy');
assert.doesNotMatch(pushScript, /node scripts\/publish-fresh-listings\.mjs olx/, 'OLX retries must not bypass SERP recovery during the search outage');
assert.match(pushScript, /node scripts\/publish-fresh-listings\.mjs vinted/, 'Vinted conflicted retry regenerates only the Vinted side of the shared feed');
assert.match(pushScript, /VINTED_FRESH_CANDIDATES_SNAPSHOT/, 'Vinted retry can restore the exact discovery candidates after a hard reset');
assert.match(pushScript, /cp "\$\{VINTED_FRESH_CANDIDATES_SNAPSHOT\}" data\/new-candidates\.json/, 'Vinted race regeneration restores current discovery input before rebuilding the feed');
assert.match(pushScript, /failed to publish after/, 'exhausted retries must fail loudly');
assert.doesNotMatch(pushScript, /git add data\//, 'fast publisher stages only the shared fresh feed and notification ledger paths explicitly');

await import('./test-olx-fresh-category-fallback.mjs');
await import('./test-olx-serp-recall-audit.mjs');
await import('./test-olx-serp-review.mjs');

console.log('Fresh listings workflow ordering, source-health, recovery-circuit, emergency SERP cadence, bounded SERP fallback, title-only review/valuation handoff, and native-fallback cost-control tests passed.');