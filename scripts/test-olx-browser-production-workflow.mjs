import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const workflow = await fs.readFile('.github/workflows/olx-search.yml', 'utf8');
const gateStart = workflow.indexOf('  gate:');
const searchStart = workflow.indexOf('  search:');
const gate = workflow.slice(gateStart, searchStart);
const heavy = workflow.slice(searchStart);

assert.ok(gateStart >= 0 && searchStart > gateStart, 'OLX must have a separate policy gate before the Heavy job.');
assert.match(gate, /runs-on:\s*ubuntu-latest/, 'The policy-only gate remains on cheap Linux.');
assert.doesNotMatch(gate, /playwright-core|node scripts\/search-olx\.mjs|cex-shared-state|record-success|git push/i,
  'The gate must not install a browser, crawl OLX, acquire shared state, or publish.');
assert.match(heavy, /needs:\s*gate\n\s*if: needs\.gate\.outputs\.execute == 'true'/,
  'The Heavy must be skipped before allocation unless the gate explicitly requires it.');
assert.match(heavy, /runs-on:\s*ubuntu-24\.04/, 'The production Heavy must run on GitHub-hosted Ubuntu 24.04.');
assert.doesNotMatch(heavy, /runs-on:\s*windows-latest/, 'The migrated Heavy must not allocate a Windows runner.');
assert.match(heavy, /shell:\s*bash/, 'The Linux Heavy must use Bash for existing production scripts.');
assert.match(heavy, /xvfb-run -a node scripts\/search-olx\.mjs/,
  'The headed browser process must run under Xvfb.');
assert.match(heavy, /npm install --no-save --ignore-scripts --package-lock=false playwright-core@1\.55\.0/,
  'The hosted controller must remain pinned to Playwright 1.55.0.');
assert.match(heavy, /OLX_FETCH_TRANSPORT:\s*'edge-playwright-headful'/);
assert.match(heavy, /OLX_SEARCH_QUERY_LIMIT:\s*'38'/);
assert.match(heavy, /OLX_SEARCH_REQUEST_BUDGET:\s*'60'/);
assert.match(heavy, /OLX_DETAIL_LIMIT:\s*'90'/);
assert.match(heavy, /OLX_SEARCH_DELAY_MS:\s*'700'/);
assert.match(heavy, /OLX_DETAIL_DELAY_MS:\s*'900'/);
assert.match(heavy, /concurrency:\s*\n\s*group: cex-shared-state/);
assert.match(heavy, /record-success/);
assert.match(heavy, /git push origin HEAD:main/);
assert.doesNotMatch(workflow, /proxy|vpn|stealth|fingerprint/i,
  'Production workflow must not add bypass configuration.');
assert.match(workflow, /timeout-minutes:\s*30/);

console.log('OLX Heavy Linux headed Edge routing regression passed.');