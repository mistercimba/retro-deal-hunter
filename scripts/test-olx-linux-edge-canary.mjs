import fs from 'node:fs';
import assert from 'node:assert/strict';
import { resolveLinuxEdgePath, runLinuxEdgeCanary, MAX_SEARCH_REQUESTS, MAX_DETAIL_REQUESTS, MAX_NAVIGATIONS } from './probe-olx-linux-edge-canary.mjs';

const workflow = fs.readFileSync(new URL('../.github/workflows/olx-linux-edge-canary.yml', import.meta.url), 'utf8');
const production = fs.readFileSync(new URL('../.github/workflows/olx-search.yml', import.meta.url), 'utf8');
const searchHtml = '<html><head><title>OLX</title></head><body>search</body></html>';
const detailHtml = '<html><head><meta property="og:title" content="Nintendo bundle"><meta property="og:description" content="Games"><meta property="og:image" content="https://img.test/1.jpg"></head><body>OLX detail</body></html>';
const direct = { id: 'canary-1', url: 'https://www.olx.pt/d/anuncio/canary-1.html', title: 'Nintendo bundle', matches: [] };

function mockedProbe({ discovered = true, successfulRequests = 3, errors = [] } = {}) {
  return async ({ fetchClient }) => {
    for (let index = 0; index < 3; index += 1) await fetchClient(`https://www.olx.pt/search-${index}`, {});
    return { budget: 3, health: { successfulRequests, errorCount: errors.length }, run: {
      requests: 3, found: discovered ? new Map([[direct.id, direct]]) : new Map(),
      queries: [{ errors }, { errors: [] }, { errors: [] }]
    }};
  };
}

assert.equal(resolveLinuxEdgePath({ EDGE_PATH: '/bin/edge' }, (p) => p === '/bin/edge'), '/bin/edge');
assert.equal(resolveLinuxEdgePath({}, (p) => p === '/usr/bin/microsoft-edge-stable'), '/usr/bin/microsoft-edge-stable');
assert.equal(resolveLinuxEdgePath({}, () => false), null);
assert.deepEqual([MAX_SEARCH_REQUESTS, MAX_DETAIL_REQUESTS, MAX_NAVIGATIONS], [3, 1, 4]);

let calls = [];
const healthy = await runLinuxEdgeCanary({ config: { searches: [] }, edgePath: '/edge',
  fetchImpl: async (url) => { calls.push(url); return calls.length <= 3 ? searchHtml : detailHtml; },
  probeImpl: mockedProbe(), now: () => 1000 });
assert.equal(calls.length, 4);
assert.equal(healthy.search.requests, 3);
assert.equal(healthy.search.successful, 3);
assert.equal(healthy.search.errors.length, 0);
assert.deepEqual(healthy.search.htmlBytes, [Buffer.byteLength(searchHtml), Buffer.byteLength(searchHtml), Buffer.byteLength(searchHtml)]);
assert.equal(healthy.detail.requests, 1);
assert.equal(healthy.detail.htmlBytes, Buffer.byteLength(detailHtml));
assert.equal(healthy.detail.browserValidation.passed, true);
assert.equal(healthy.detail.parsed.canonicalIdPresent, true);

calls = [];
const empty = await runLinuxEdgeCanary({ config: { searches: [] }, edgePath: '/edge',
  fetchImpl: async (url) => { calls.push(url); return searchHtml; },
  probeImpl: mockedProbe({ discovered: false }), now: () => 1000 });
assert.equal(calls.length, 3);
assert.equal(empty.search.successful, 3);
assert.equal(empty.detail.requests, 0);

calls = [];
const failed = await runLinuxEdgeCanary({ config: { searches: [] }, edgePath: '/edge',
  fetchImpl: async (url) => { calls.push(url); return searchHtml; },
  probeImpl: mockedProbe({ successfulRequests: 2, errors: [{ message: 'blocked' }] }), now: () => 1000 });
assert.equal(calls.length, 4);
assert.equal(failed.search.successful, 2);
assert.equal(failed.search.errors.length, 1);
assert.doesNotMatch(fs.readFileSync(new URL('./probe-olx-linux-edge-canary.mjs', import.meta.url), 'utf8'), /query\.success|query\.htmlBytes|fsSyncExists|require\(/);

assert.match(workflow, /workflow_dispatch:/);
assert.doesNotMatch(workflow, /\n\s+(schedule|push|pull_request|workflow_run):/);
assert.match(workflow, /runs-on: ubuntu-24\.04/);
assert.match(workflow, /timeout-minutes: 5/);
assert.match(workflow, /contents: read/);
assert.doesNotMatch(workflow, /contents: write|secrets\.|GEMINI|CeX|PriceCharting|record-success|git push|search-olx\.mjs/);
assert.match(workflow, /headed|xvfb-run|playwright-core@1\.55\.0/);
assert.match(production, /runs-on: windows-latest/);
assert.match(production, /needs: gate/);
assert.match(production, /OLX_SEARCH_QUERY_LIMIT.*38|OLX_SEARCH_QUERY_LIMIT.*'38'/);
assert.match(production, /OLX_SEARCH_REQUEST_BUDGET.*60|OLX_SEARCH_REQUEST_BUDGET.*'60'/);
assert.match(production, /OLX_DETAIL_LIMIT.*90|OLX_DETAIL_LIMIT.*'90'/);
console.log('OLX Linux Edge canary telemetry tests passed.');
