import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const expectedCron = '53 11,23 * * *';
const workflow = await fs.readFile(
  new URL('../.github/workflows/olx-search.yml', import.meta.url),
  'utf8'
);
const rebaseHelper = await fs.readFile(new URL('./pull-rebase-notification-state.sh', import.meta.url), 'utf8');
const enrichCex = await fs.readFile(new URL('./enrich-cex.mjs', import.meta.url), 'utf8');
const marketplacePricecharting = await fs.readFile(
  new URL('./marketplace-pricecharting-cache.mjs', import.meta.url),
  'utf8'
);
const gateStart = workflow.indexOf('  gate:');
const searchStart = workflow.indexOf('  search:');
const gate = workflow.slice(gateStart, searchStart);
const heavy = workflow.slice(searchStart);

const triggerBlock = workflow.slice(workflow.indexOf('on:'), workflow.indexOf('\npermissions:'));
const scheduleBlock = workflow.slice(
  workflow.indexOf('  schedule:'),
  workflow.indexOf('\npermissions:')
);
const configuredCrons = [...scheduleBlock.matchAll(/^\s*- cron:\s*['"]([^'"]+)['"]\s*$/gm)]
  .map((match) => match[1]);

assert.doesNotMatch(triggerBlock, /^  push:\s*$/m,
  'OLX production search must not run on code/data pushes; PR checks cover code changes');
assert.ok(scheduleBlock.startsWith('  schedule:'), 'OLX workflow must retain its schedule trigger.');
assert.deepEqual(
  configuredCrons,
  [expectedCron],
  'OLX must have exactly one native recovery schedule at :53 on two daily checkpoints.'
);

const [minute, hours, dayOfMonth, month, dayOfWeek] = configuredCrons[0].split(' ');
assert.equal(minute, '53', 'Native recovery checkpoints must wait 30 minutes after their external :23 slots.');
assert.deepEqual(
  hours.split(',').map(Number),
  [11, 23],
  'OLX native recovery must run only after the midday and midnight external checkpoints.'
);
assert.deepEqual([dayOfMonth, month, dayOfWeek], ['*', '*', '*'], 'OLX must retain daily recovery coverage.');
assert.match(workflow, /External OLX cadence: :23 at 05:00, 11:00, 17:00, and 23:00 UTC \(external scheduler\)/,
  'The four real external production slots must remain explicitly documented.');
assert.match(workflow, /Native recovery checkpoints: 11:53 and 23:53 UTC/,
  'The reduced two-checkpoint native safety net must remain explicit.');

console.log(`OLX workflow schedule test passed: ${expectedCron}`);

assert.match(workflow, /trigger_source:[\s\S]*external_scheduler/, 'external dispatch identifies itself');
assert.ok(gateStart >= 0 && searchStart > gateStart, 'policy evaluation must be a distinct job before the Heavy.');
assert.match(gate, /runs-on:\s*ubuntu-latest/, 'native fallback and external-retry policy must run on Linux.');
assert.match(gate, /outputs:[\s\S]*execute: \$\{\{ steps\.decision\.outputs\.execute \}\}/,
  'the gate must expose an explicit execute output.');
assert.match(gate, /trigger_source: \$\{\{ steps\.trigger\.outputs\.trigger_source \}\}/,
  'the gate must expose trigger classification to the Heavy.');
assert.match(gate, /OLX_DECISION_MODE="\$\{\{ github\.event_name == 'schedule' && 'native_fallback' \|\| 'external_retry' \}\}"/,
  'external scheduler retries and native fallbacks must retain their current decision modes.');
assert.match(gate, /forced dispatch/, 'forced manual dispatch must still execute through the gate.');
assert.doesNotMatch(gate, /playwright-core|edge-playwright|node scripts\/search-olx\.mjs|cex-shared-state|record-success|git push/i,
  'the Linux gate must not allocate browser/OLX/shared-state/publication work.');
assert.match(heavy, /needs:\s*gate\n\s*if: needs\.gate\.outputs\.execute == 'true'/,
  'a deduplicated fallback must skip the Linux Heavy before runner allocation.');
assert.match(heavy, /runs-on:\s*ubuntu-24\.04/, 'real OLX Heavy work must run on Ubuntu 24.04.');
assert.match(heavy, /concurrency:[\s\S]*group: cex-shared-state/,
  'the shared-state lock must remain attached only to actual Heavy work.');
assert.match(heavy, /OLX_TRIGGER_SOURCE: \$\{\{ needs\.gate\.outputs\.trigger_source \}\}/,
  'the Heavy must receive trigger classification from the gate.');
assert.match(heavy, /node scripts\/olx-schedule-policy\.mjs record-success/,
  'only the real Heavy may record a successful production scan.');
assert.match(heavy, /git push origin HEAD:main/,
  'only the real Heavy may publish generated data.');
assert.match(workflow, /default: true[\s\S]*type: boolean/, 'manual force defaults on');
assert.match(workflow, /inputs\.force[\s\S]*OLX_DECISION_MODE/, 'force input must control whether dispatch policy is evaluated');
assert.match(workflow, /OLX_SEARCH_QUERY_LIMIT: '38'/, 'production OLX query-selection limit must preserve pagination room');
assert.match(workflow, /OLX_SEARCH_REQUEST_BUDGET: '60'/, 'production OLX search-request ceiling must be 60');
assert.match(workflow, /OLX_DETAIL_LIMIT: '90'/, 'production OLX detail-attempt ceiling must remain 90');
assert.match(workflow, /CEX_MAX_QUERIES: '40'/, 'production CeX HTTP budget stays 40');
assert.match(workflow, /CEX_MAX_QUEUE_ITEMS: '80'/,
  'OLX may inspect up to 80 valuation listings so cache hits do not waste the fixed CeX HTTP budget');
assert.match(workflow, /PC_MARKETPLACE_REQUEST_BUDGET: '0'/,
  'retired marketplace PriceCharting network refresh must stay at zero');
assert.match(enrichCex, /process\.env\.CEX_MAX_QUEUE_ITEMS/,
  'valuation selection capacity must be independently configurable from request budgets');
const cexBudgetGuardAt = enrichCex.indexOf('newRequestCount >= MAX_NEW_QUERIES');
const cexFetchAt = enrichCex.indexOf('await searchCex(target.query)');
assert.ok(cexBudgetGuardAt >= 0 && cexFetchAt > cexBudgetGuardAt,
  'CeX HTTP hard-cap guard must run before any new live CeX request');
assert.match(marketplacePricecharting, /configuredBudget:\s*0/,
  'PriceCharting runtime telemetry must report the retired network budget as zero');
assert.match(marketplacePricecharting, /stopReason:\s*'network-refresh-retired'/,
  'PriceCharting marketplace network refresh must remain retired');
assert.match(workflow, /OLX_VISUAL_FALLBACK_ON_429: 'true'/, 'production OLX must try the fallback model when the primary model hits a 429 quota response');
assert.match(workflow, /export OLX_VISUAL_PROVIDER_MODULE='\.\/scripts\/olx-visual-provider-gemini-resilient\.mjs'/,
  'real OLX production runs keep the resilient visual provider enabled');
assert.doesNotMatch(workflow, /github\.event_name\s*==\s*'push'/,
  'push-only production branches must be removed once OLX stops running on push');
assert.match(workflow, /OLX_PUBLISH_BASIS_SHA=\$\(git rev-parse HEAD\)/,
  'OLX must record the exact main commit used to generate production outputs');
assert.match(workflow, /PUBLISH_BASIS_SHA="\$OLX_PUBLISH_BASIS_SHA" bash scripts\/pull-rebase-notification-state\.sh/,
  'OLX must pass its generation basis into the guarded publication path');
assert.match(workflow, /node --check scripts\/publish-basis-guard\.mjs/,
  'OLX preflight must syntax-check the stale publication guard');
assert.ok(
  workflow.indexOf('OLX_PUBLISH_BASIS_SHA=$(git rev-parse HEAD)') < workflow.indexOf('xvfb-run -a node scripts/search-olx.mjs'),
  'publish basis must be recorded before OLX generation begins'
);
assert.match(rebaseHelper, /Missing PUBLISH_BASIS_SHA/,
  'publication helper must fail closed when no generation basis is supplied');
assert.match(rebaseHelper, /git fetch origin main[\s\S]*node scripts\/publish-basis-guard\.mjs "\$PUBLISH_BASIS_SHA" origin\/main[\s\S]*git rebase origin\/main/,
  'publication helper must fetch and validate current main before rebasing generated output');
assert.doesNotMatch(rebaseHelper, /git pull --rebase origin main/,
  'publication helper must not hide the pre-rebase validation inside git pull');
assert.doesNotMatch(workflow, /steps\.fallback\.outputs/, 'runner-level fallback guards must be replaced by the job-level gate.');
assert.match(workflow, /search:\n\s+needs: gate\n\s+if: needs\.gate\.outputs\.execute == 'true'/,
  'the job-level gate must prevent any redundant Heavy runner allocation.');

await import('./test-publish-basis-guard.mjs');
