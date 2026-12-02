import assert from 'node:assert/strict';
import { createOlxDetailRateLimiter, fetchOlxDetails } from './search-olx.mjs';
import { fetchOlxText, isRetryableOlxStatus } from './olx-fetch-client.mjs';

assert.equal(isRetryableOlxStatus(429), true);
assert.equal(isRetryableOlxStatus(503), true);
assert.equal(isRetryableOlxStatus(404), false);

{
  const calls = [];
  const sleeps = [];
  const signals = [];
  const fetchImpl = async (_url, options) => {
    calls.push(calls.length + 1);
    signals.push(options.signal);
    if (calls.length === 1) return { ok: false, status: 503, statusText: 'Service Unavailable', text: async () => '' };
    return { ok: true, status: 200, statusText: 'OK', text: async () => '<html>ok</html>' };
  };

  const text = await fetchOlxText('https://www.olx.pt/test', {
    fetchImpl,
    sleepImpl: async (ms) => sleeps.push(ms),
    timeoutMs: 1000,
    backoffMs: 25,
    maxAttempts: 3,
    requestOptions: { headers: { accept: 'text/html' } }
  });

  assert.equal(text, '<html>ok</html>');
  assert.equal(calls.length, 2, 'Transient HTTP failures should retry.');
  assert.deepEqual(sleeps, [25], 'Retry should use exponential backoff starting at the configured base delay.');
  assert.notEqual(signals[0], signals[1], 'Each retry must receive a fresh AbortSignal.');
}

{
  let attempts = 0;
  const fetchImpl = async () => {
    attempts += 1;
    return { ok: false, status: 404, statusText: 'Not Found', text: async () => '' };
  };

  await assert.rejects(
    fetchOlxText('https://www.olx.pt/missing', {
      fetchImpl,
      sleepImpl: async () => assert.fail('Non-retryable responses must not back off.'),
      timeoutMs: 1000,
      maxAttempts: 3
    }),
    /404 Not Found/
  );
  assert.equal(attempts, 1, 'Non-retryable HTTP failures should fail immediately.');
}

{
  let attempts = 0;
  const signals = [];
  const sleeps = [];
  const fetchImpl = (_url, options) => new Promise((_resolve, reject) => {
    attempts += 1;
    signals.push(options.signal);
    options.signal.addEventListener('abort', () => reject(options.signal.reason ?? new Error('aborted')), { once: true });
  });

  await assert.rejects(
    fetchOlxText('https://www.olx.pt/slow', {
      fetchImpl,
      sleepImpl: async (ms) => sleeps.push(ms),
      timeoutMs: 5,
      backoffMs: 1,
      maxAttempts: 2
    }),
    /timed out|abort/i
  );

  assert.equal(attempts, 2, 'Timeouts should retry up to the configured attempt limit.');
  assert.equal(signals[0].aborted, true);
  assert.equal(signals[1].aborted, true);
  assert.notEqual(signals[0], signals[1], 'A timed-out AbortSignal must never be reused on retry.');
  assert.deepEqual(sleeps, [1]);
}

{
  let attempts = 0;
  const sleeps = [];
  const fetchImpl = async () => {
    attempts += 1;
    if (attempts < 3) throw new TypeError('network reset');
    return { ok: true, status: 200, statusText: 'OK', text: async () => 'recovered' };
  };

  const text = await fetchOlxText('https://www.olx.pt/network', {
    fetchImpl,
    sleepImpl: async (ms) => sleeps.push(ms),
    timeoutMs: 1000,
    backoffMs: 10,
    maxAttempts: 3
  });

  assert.equal(text, 'recovered');
  assert.equal(attempts, 3, 'Transient network failures should be retried.');
  assert.deepEqual(sleeps, [10, 20], 'Backoff should double between retries.');
}

{
  let gateCompleted = false;
  const text = await fetchOlxText('https://www.olx.pt/async-gate', {
    beforeAttempt: async () => {
      await Promise.resolve();
      gateCompleted = true;
      return true;
    },
    fetchImpl: async () => {
      assert.equal(gateCompleted, true, 'fetch must not start until an async attempt gate completes');
      return { ok: true, status: 200, statusText: 'OK', text: async () => 'gated' };
    },
    timeoutMs: 1000,
    maxAttempts: 1
  });
  assert.equal(text, 'gated');
}

// Exact pacing belongs to the limiter itself. Test it directly so another
// concurrent worker cannot advance the shared fake clock before fetchImpl
// observes the slot that was already granted.
{
  let clock = 0;
  const sleeps = [];
  const limiter = createOlxDetailRateLimiter({
    delayMs: 10,
    nowClient: () => clock,
    sleepClient: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    }
  });
  const slots = [];
  for (let index = 0; index < 4; index += 1) slots.push(await limiter());
  assert.deepEqual(slots, [0, 10, 20, 30], 'the global limiter must space attempt starts by the configured delay');
  assert.deepEqual(sleeps, [10, 10, 10]);
}

{
  const deferred = () => {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const entries = ['ID1', 'ID2', 'ID3', 'ID4'].map((id) => ({
    id,
    url: `https://www.olx.pt/d/anuncio/test-${id}.html`
  }));
  const gates = Object.fromEntries(entries.map(({ id }) => [id, deferred()]));
  const startOrder = [];
  const completionOrder = [];
  const rateSleeps = [];
  let clock = 0;
  let active = 0;
  let maxActive = 0;

  const fetchClient = (url, options) => fetchOlxText(url, {
    ...options,
    timeoutMs: 1000,
    maxAttempts: 1,
    fetchImpl: async () => {
      const id = url.match(/-(ID\d+)\.html/)?.[1];
      assert.ok(id);
      startOrder.push(id);
      active += 1;
      maxActive = Math.max(maxActive, active);
      await gates[id].promise;
      completionOrder.push(id);
      active -= 1;
      const html = `<script type="application/ld+json">${JSON.stringify({
        '@type': 'Product', name: `Game ${id}`, description: `Description ${id}`,
        offers: { '@type': 'Offer', price: 10, priceCurrency: 'EUR' }
      })}</script>`;
      return { ok: true, status: 200, statusText: 'OK', text: async () => html };
    }
  });

  const cache = { items: {} };
  const runPromise = fetchOlxDetails(entries, cache, {
    limit: 4,
    concurrency: 2,
    delayMs: 10,
    nowClient: () => clock,
    sleepClient: async (ms) => {
      rateSleeps.push(ms);
      clock += ms;
    },
    fetchClient
  });

  for (let i = 0; i < 10 && startOrder.length < 2; i += 1) await flush();
  assert.deepEqual(startOrder, ['ID1', 'ID2'], 'the first two workers must claim entries in queue order');
  assert.equal(maxActive, 2, 'detail HTTP work must never exceed the configured two-worker bound');

  gates.ID2.resolve();
  for (let i = 0; i < 10 && startOrder.length < 3; i += 1) await flush();
  assert.deepEqual(startOrder, ['ID1', 'ID2', 'ID3']);

  gates.ID3.resolve();
  for (let i = 0; i < 10 && startOrder.length < 4; i += 1) await flush();
  assert.deepEqual(startOrder, ['ID1', 'ID2', 'ID3', 'ID4']);

  gates.ID4.resolve();
  await flush();
  gates.ID1.resolve();
  const run = await runPromise;

  assert.deepEqual(completionOrder, ['ID2', 'ID3', 'ID4', 'ID1'], 'fixture must complete out of request order');
  assert.equal(maxActive, 2);
  assert.deepEqual(rateSleeps, [10, 10, 10], 'concurrent detail attempts must use the same global pacing gate');
  assert.equal(run.detailAttempts, 4, 'request-attempt budget remains exact under concurrency');
  assert.equal(run.detailSuccesses, 4);
  assert.equal(run.detailFailures, 0);
  assert.equal(run.detailDeferred, 0);
  assert.equal(run.detailConcurrency, 2);
  assert.equal(run.detailRateLimitMs, 10);
  assert.deepEqual(run.processedIds, ['ID1', 'ID2', 'ID3', 'ID4'], 'result collection remains deterministic despite response-order changes');
  assert.deepEqual([...run.details.keys()], ['ID1', 'ID2', 'ID3', 'ID4']);
  assert.deepEqual(Object.keys(cache.items), ['ID1', 'ID2', 'ID3', 'ID4'], 'cache insertion order must remain deterministic');
}

console.log('OLX fetch reliability tests passed');
