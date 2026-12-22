import assert from 'node:assert/strict';
import { CEX_RATE_LIMITED, queryCexSearch } from './cex-search-client.mjs';

const success = { results: [{ nbHits: 1, hits: [{ boxId: 'A1' }] }] };
const response = (status, content, retryAfter = null) => ({
  status, ok: status >= 200 && status < 300,
  headers: { get: (key) => key.toLowerCase() === 'retry-after' ? retryAfter : null },
  text: async () => typeof content === 'string' ? content : JSON.stringify(content)
});

function scenario(replies, { delayMs = 0 } = {}) {
  const waits = [];
  const requests = [];
  let calls = 0;
  const run = () => queryCexSearch({ query: '', page: 0 }, {
    api: 'https://example.invalid/search', index: 'test_cex', delayMs,
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      const item = replies[calls++];
      if (item instanceof Error) throw item;
      if (!item) throw new Error('Unexpected extra request');
      return item;
    },
    sleepImpl: async (ms) => { waits.push(ms); },
    now: () => Date.parse('2026-10-30T22:00:00.000Z')
  });
  return { run, waits, requests, get calls() { return calls; } };
}

{
  const s = scenario([response(429, 'Blocked'), response(200, success)], { delayMs: 100 });
  assert.deepEqual(await s.run(), success.results[0]);
  assert.equal(s.calls, 2);
  assert.deepEqual(s.waits, [100, 5000, 100]);
  assert.equal(s.requests[0].init.method, 'POST');
  assert.match(s.requests[0].init.body, /test_cex/);
}
{
  const s = scenario([response(429, 'Wait', '7'), response(200, success)]);
  assert.deepEqual(await s.run(), success.results[0]);
  assert.deepEqual(s.waits, [7000]);
}
{
  const s = scenario([response(429, 'Wait', 'Fri, 30 Oct 2026 22:00:12 GMT'), response(200, success)]);
  assert.deepEqual(await s.run(), success.results[0]);
  assert.deepEqual(s.waits, [12000]);
}
{
  const s = scenario([response(429, 'WAF'), response(429, 'WAF'), response(429, 'WAF')]);
  await assert.rejects(s.run(), (error) => error.code === CEX_RATE_LIMITED && /CeX HTTP 429/.test(error.message));
  assert.equal(s.calls, 3);
  assert.deepEqual(s.waits, [5000, 10000]);
}
{
  const s = scenario([response(429, 'Wait', '60'), response(200, success)]);
  assert.deepEqual(await s.run(), success.results[0]);
  assert.deepEqual(s.waits, [60000]);
}
{
  const s = scenario([response(429, 'Wait', '600'), response(200, success)]);
  await assert.rejects(s.run(), (error) => error.code === CEX_RATE_LIMITED && /Retry-After 600s exceeds bounded retry window/.test(error.message));
  assert.equal(s.calls, 1);
}
{
  const s = scenario([response(400, 'Bad request'), response(200, success)]);
  await assert.rejects(s.run(), (error) => error.code === undefined && /CeX HTTP 400/.test(error.message));
  assert.equal(s.calls, 1);
}
{
  const s = scenario([response(503, 'Unavailable'), response(200, success)]);
  assert.deepEqual(await s.run(), success.results[0]);
  assert.deepEqual(s.waits, [1000]);
}
{
  const s = scenario([new Error('Network reset'), response(200, success)]);
  assert.deepEqual(await s.run(), success.results[0]);
  assert.deepEqual(s.waits, [700]);
}
{
  const s = scenario([response(200, '{invalid json'), response(200, success)]);
  await assert.rejects(s.run(), SyntaxError);
  assert.equal(s.calls, 1);
}
console.log('CeX retry/backoff transport regression tests passed.');
