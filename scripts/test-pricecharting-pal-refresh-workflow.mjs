import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const workflow = await fs.readFile('.github/workflows/pricecharting-pal-refresh.yml', 'utf8');
const expectedPlatforms = [
  'PS1', 'PS2', 'NES', 'SNES', 'N64', 'GameCube', 'Wii', 'Wii U',
  'Switch', 'Game Boy', 'GBC', 'GBA', 'DS', '3DS'
];
const triggers = workflow.slice(workflow.indexOf('on:'), workflow.indexOf('\npermissions:'));

assert.doesNotMatch(triggers, /^  push:\s*$/m,
  'PAL refresh must not fan out on code/data pushes; PR checks validate code and refresh runs are schedule/manual only');
assert.match(workflow, /workflow_dispatch:\s*\n\s+inputs:\s*\n\s+platform:/,
  'manual PAL refresh must expose a platform input');
assert.match(workflow, /default:\s*['"]?ALL['"]?/,
  'manual PAL refresh must default to ALL regardless of harmless YAML quoting');
assert.match(workflow, /type:\s*choice/);
assert.match(workflow, /-\s+ALL\s*$/m);
for (const platform of expectedPlatforms) {
  assert.match(workflow, new RegExp(`-\\s+${platform.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'm'),
    `manual PAL refresh must offer ${platform}`);
}

assert.match(workflow, /PRICECHARTING_PLATFORM:\s*\$\{\{\s*inputs\.platform\s*\|\|\s*'ALL'\s*\}\}/,
  'scheduled refresh must fall back to ALL when no dispatch input exists');
assert.match(workflow, /python3 tools\/pricecharting-pal-scraper\/scrape\.py --platform "\$PRICECHARTING_PLATFORM"/,
  'scoped scrape must pass the selected platform to the existing scraper');
assert.match(workflow, /node scripts\/build-pricecharting-pal-catalog\.mjs --platform "\$PRICECHARTING_PLATFORM"/,
  'scoped promotion must pass the same selected platform to the promoter');
assert.match(workflow, /python3 tools\/pricecharting-pal-scraper\/scrape\.py\s*$/m,
  'ALL mode must retain the existing full scraper command');
assert.match(workflow, /node scripts\/build-pricecharting-pal-catalog\.mjs\s*$/m,
  'ALL mode must retain the existing full promotion command');
assert.match(workflow, /cron:\s*'17 4 1 \* \*'/,
  'monthly full-refresh schedule must remain 04:17 UTC on day 1 with a valid five-field GitHub Actions cron');
assert.doesNotMatch(workflow, /^  search-index:\s*$/m,
  'PAL workflow must not create a separate push-only search-index job');

const syncAt = workflow.indexOf('git reset --hard origin/main');
const basisAt = workflow.indexOf('PRICECHARTING_PUBLISH_BASIS_SHA=$(git rev-parse HEAD)');
const scrapeAt = workflow.indexOf('python3 tools/pricecharting-pal-scraper/scrape.py');
assert.ok(syncAt >= 0 && basisAt > syncAt && scrapeAt > basisAt,
  'PAL refresh must sync current main and record its generation basis before scraping');

const commitAt = workflow.indexOf('git commit -m "$MESSAGE"');
const publishFetchAt = workflow.lastIndexOf('git fetch origin main');
const guardAt = workflow.indexOf('PUBLISH_BASIS_PROFILE=pricecharting-pal');
const rebaseAt = workflow.indexOf('git rebase origin/main');
const pushAt = workflow.indexOf('git push origin HEAD:main');
assert.ok(commitAt >= 0 && publishFetchAt > commitAt && guardAt > publishFetchAt
  && rebaseAt > guardAt && pushAt > rebaseAt,
'PAL publisher must fetch current main, reject stale generation, then rebase and push');
assert.match(workflow, /RAW_SNAPSHOT="data\/reference\/pricecharting-pal-raw\.json"/,
  'PAL refresh must identify the ignored raw scraper snapshot explicitly');
assert.match(workflow, /rm -f "\$RAW_SNAPSHOT"/,
  'PAL refresh must remove only the identified intermediate raw snapshot');
assert.match(workflow, /git status --short --untracked-files=all/,
  'PAL refresh must inspect the complete working tree before rebasing');
assert.match(workflow, /git diff --quiet/,
  'PAL refresh must require the tracked tree to be clean before rebasing');
assert.match(workflow, /git diff --cached --quiet/,
  'PAL refresh must require the staged tree to be clean before rebasing');
const postCommit = workflow.slice(commitAt);
assert.doesNotMatch(postCommit, /git clean|git reset --hard/,
  'PAL refresh must not use reset/clean to hide generated changes after the scrape');
assert.doesNotMatch(workflow, /git pull --rebase origin main/,
  'PAL publisher must validate the already-fetched main ref before rebasing that same ref');

console.log('PriceCharting PAL schedule/manual full/scoped refresh workflow routing tests passed.');
