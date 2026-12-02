import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const workflows = [
  ['CeX Value Scout', '.github/workflows/cex-value-scout.yml'],
  ['Vinted Retro Search', '.github/workflows/vinted-search.yml'],
  ['OLX Retro Search', '.github/workflows/olx-search.yml']
];
const SHARED_GROUP = 'cex-shared-state';
const workflowTriggers = (text) => text.slice(text.indexOf('on:'), text.indexOf('\npermissions:'));

function concurrencyMappings(text) {
  const lines = text.split('\n');
  const mappings = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^(\s*)concurrency:\s*$/);
    if (!match) continue;
    const indent = match[1].length;
    const mapping = {};
    for (let child = index + 1; child < lines.length; child += 1) {
      const childMatch = lines[child].match(/^(\s+)([\w-]+):\s*(\S+)\s*$/);
      if (!childMatch || childMatch[1].length <= indent) break;
      mapping[childMatch[2]] = childMatch[3];
    }
    mappings.push(mapping);
  }
  return mappings;
}

function retainedPendingRuns(config, arrivals) {
  assert.equal(config['cancel-in-progress'], 'false');
  return config.queue === 'max' ? [...arrivals] : arrivals.slice(-1);
}

for (const [name, path] of workflows) {
  const text = await fs.readFile(path, 'utf8');
  const shared = concurrencyMappings(text).find((mapping) => mapping.group === SHARED_GROUP);
  assert.deepEqual(shared, { group: SHARED_GROUP, 'cancel-in-progress': 'false', queue: 'max' },
    `${name} must queue every state-writing job through ${SHARED_GROUP}.`);
  const contenders = ['vinted', 'olx', 'cex'];
  assert.deepEqual(new Set(retainedPendingRuns(shared, contenders)), new Set(contenders),
    `${name} must retain every production contender up to GitHub's queue limit, without asserting execution order.`);
  assert.match(text, /data\/cex-value-cache\.json|git add data\//,
    `${name} concurrency regression should only cover workflows that can persist shared CeX state.`);
}

const cex = await fs.readFile('.github/workflows/cex-value-scout.yml', 'utf8');
const preflightAt = cex.indexOf('- name: Preflight production entrypoints');
const scanAt = cex.indexOf('- name: Scan CeX Portugal against local PAL catalog');
const basisAt = cex.indexOf('CEX_SCOUT_PUBLISH_BASIS_SHA=');
assert.ok(preflightAt >= 0 && scanAt > preflightAt,
  'CeX scout must syntax-check production entrypoints before the live scan.');
assert.ok(basisAt >= 0 && basisAt < scanAt,
  'CeX scout must record its generation basis before producing live outputs.');
assert.doesNotMatch(cex, /npm run check/,
  'CeX scheduled production must not repeat the full PR regression suite on every scan.');
assert.doesNotMatch(cex, /node scripts\/test-[^\s]+\.mjs/,
  'CeX scheduled production must not execute static test fixtures already covered by PR Checks.');
for (const entrypoint of [
  'publish-basis-guard.mjs',
  'cex-value-scout.mjs',
  'cex-lookup-index.mjs',
  'cex-value-scout-local.mjs',
  'cex-value-scout-filter.mjs',
  'cex-variant-signals.mjs',
  'cex-catalog-events.mjs',
  'pricecharting-local-miss-report-cache.mjs',
  'report-pricecharting-local-misses.mjs',
  'report-cex-catalog-events.mjs',
  'catalog-observability.mjs'
]) {
  assert.match(cex, new RegExp(`node --check scripts/${entrypoint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
    `CeX preflight must syntax-check ${entrypoint}.`);
}
assert.match(cex, /node scripts\/report-pricecharting-local-misses\.mjs/,
  'CeX scout must classify PriceCharting local misses after refreshing the CeX catalog.');
assert.match(cex, /node scripts\/report-cex-catalog-events\.mjs/,
  'CeX scout must derive live-confirmed stock/economic events after the fresh catalog scan.');
assert.ok(cex.indexOf('node scripts/report-cex-catalog-events.mjs') > cex.indexOf('npm run scout:cex'),
  'CeX catalog events must be derived from the just-completed live scan, never before it.');
assert.match(cex, /git add data\/cex-value-scout\.json data\/cex-value-scout\.md data\/cex-value-cache\.json data\/reference\/cex-pt-catalog\.json data\/reference\/cex-lookup data\/pricecharting-local-miss-report\.json data\/pricecharting-local-miss-report\.md data\/cex-event-state\.json data\/cex-catalog-events\.json data\/cex-catalog-events\.md/,
  'CeX scout must persist its outputs, reusable catalog, lightweight lookup shards, diagnostics, event state and live event reports together.');
assert.match(cex, /if ! git diff --quiet \|\| ! git diff --cached --quiet; then/,
  'CeX scout must fail with diagnostics if tracked changes remain after its output commit.');
assert.match(cex,
  /git fetch origin main[\s\S]*PUBLISH_BASIS_PROFILE=cex-scout node scripts\/publish-basis-guard\.mjs "\$CEX_SCOUT_PUBLISH_BASIS_SHA" origin\/main[\s\S]*git rebase origin\/main/,
  'CeX scout must fetch and validate current main before rebasing generated output.');
assert.doesNotMatch(cex, /git pull --rebase origin main/,
  'CeX scout must not hide stale-basis validation inside git pull.');
assert.ok(cex.indexOf('PUBLISH_BASIS_PROFILE=cex-scout') > cex.indexOf('Unexpected tracked changes remain after committing CeX scout outputs.'),
  'CeX scout must verify a clean tracked tree before validating and rebasing onto main.');
assert.match(cex,
  /if ! git push origin HEAD:main; then[\s\S]*git fetch origin main[\s\S]*"\$\(git rev-parse HEAD\)" = "\$\(git rev-parse origin\/main\)"[\s\S]*already published by an equivalent concurrent run/,
  'CeX scout may tolerate a rejected push only when origin/main is already the exact generated commit.');
assert.match(cex, /CeX scout push failed and origin\/main does not equal the generated commit/,
  'CeX scout must still fail closed when a rejected push leaves a different commit on origin/main.');
assert.doesNotMatch(cex, /git push origin HEAD:main\s*\|\|\s*true/,
  'CeX scout must never ignore arbitrary push failures.');

const olxText = await fs.readFile('.github/workflows/olx-search.yml', 'utf8');
const olxWorkflowQueue = concurrencyMappings(olxText).find((mapping) => mapping.group === 'olx-retro-search');
assert.deepEqual(olxWorkflowQueue, { group: 'olx-retro-search', 'cancel-in-progress': 'false', queue: 'max' });
const olxContenders = ['external', 'native', 'manual'];
assert.deepEqual(new Set(retainedPendingRuns(olxWorkflowQueue, olxContenders)), new Set(olxContenders),
  'OLX workflow concurrency must retain real production contenders, without asserting dispatch-time ordering.');
assert.match(olxText, /- name: Preflight production entrypoints/,
  'OLX production must retain a lightweight runtime preflight.');
assert.doesNotMatch(olxText, /npm run check/,
  'OLX scheduled production must not repeat the full PR regression suite on every scan.');
assert.doesNotMatch(olxText, /node scripts\/test-[^\s]+\.mjs/,
  'OLX scheduled production must not execute static test fixtures already covered by PR Checks.');
for (const entrypoint of [
  'olx-schedule-policy.mjs',
  'prune-operational-state.mjs',
  'search-olx.mjs',
  'refine-olx-output.mjs',
  'resurface-price-drops.mjs',
  'enrich-cex-semantic.mjs',
  'olx-visual-provider-gemini-resilient.mjs'
]) {
  assert.match(olxText, new RegExp(`node --check scripts/${entrypoint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`),
    `OLX preflight must syntax-check ${entrypoint}.`);
}
assert.match(olxText, /bash -n scripts\/pull-rebase-notification-state\.sh/,
  'OLX production must syntax-check its persistence helper before scanning.');

for (const [name, path] of workflows) {
  const triggers = workflowTriggers(await fs.readFile(path, 'utf8'));
  assert.match(triggers, /^  workflow_dispatch:/m, `${name} must retain manual execution.`);
  assert.match(triggers, /^  schedule:\s*$/m, `${name} must retain scheduled execution.`);
  assert.doesNotMatch(triggers, /^  push:\s*$/m,
    `${name} must not run production scans on repository pushes; PR checks validate code changes.`);
}

console.log('CeX shared-state max-queue retention, lightweight production preflight, guarded persistence, diagnostics, live events, and schedule/manual-only trigger tests passed.');