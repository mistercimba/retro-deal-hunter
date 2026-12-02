import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { assertOlxSearchHealthy, summarizeOlxSearchHealth } from './olx-source-health.mjs';
import { probeOlxSource } from './probe-olx-source.mjs';
import { fetchOlxSearchPages } from './search-olx.mjs';
import { DEFAULT_OLX_SEARCH_QUERY_LIMIT, selectOlxSearches } from './olx-search-rotation.mjs';

const fixture = async (name) => fs.readFile(new URL(`../test/fixtures/olx-pagination/${name}`, import.meta.url), 'utf8');
const page1 = await fixture('page-1.html');
const page2 = await fixture('page-2-repeated.html');
const short = await fixture('short-page.html');
const budget = await fixture('request-budget-cutoff.html');

{
  const pages = [page1, page2];
  const run = await fetchOlxSearchPages([{ label: 'valuable', query: 'valuable', priority: 150 }], {
    fetchClient: async (url) => pages[Number(new URL(url).searchParams.get('page')) - 1],
    sleepClient: async () => {}, pageSize: 2, pageCap: 1, highValuePageCap: 2,
    seenIds: { IDPAGEB: true, IDPAGEC: true }, seenStreakLimit: 3, requestBudget: 10
  });
  assert.equal(run.requests, 2);
  assert.equal(run.found.size, 3, 'Canonical IDs repeated across pages must be deduplicated.');
  assert.deepEqual(run.queries[0], {
    label: 'valuable', query: 'valuable', pageCap: 2, pagesFetched: 2, uniqueIds: 3,
    seenStreak: 3, errors: [], stopReason: 'seen-streak', truncated: false
  });
}

{
  const run = await fetchOlxSearchPages([{ query: 'short', priority: 1 }], {
    fetchClient: async () => short, sleepClient: async () => {}, pageSize: 2,
    pageCap: 3, seenStreakLimit: 10, requestBudget: 10
  });
  assert.equal(run.queries[0].stopReason, 'short-page');
  assert.equal(run.queries[0].pagesFetched, 1);
  assert.equal(run.queries[0].truncated, false);
}

{
  const calls = [];
  const run = await fetchOlxSearchPages([
    { query: 'ordinary', priority: 1 },
    { query: 'valuable', priority: 150 },
    { query: 'churn', priority: 2, highChurn: true }
  ], {
    fetchClient: async (url) => { calls.push(new URL(url).searchParams.get('q')); return budget; },
    sleepClient: async () => {}, pageSize: 2, pageCap: 2, highChurnPageCap: 4,
    seenStreakLimit: 99, requestBudget: 4
  });
  assert.deepEqual(calls, ['ordinary', 'valuable', 'churn', 'churn'],
    'Every query must receive page one before high-churn depth is allocated.');
  assert.equal(run.budgetExhausted, true);
  assert.deepEqual(run.queries.map((query) => query.pagesFetched), [1, 1, 2]);
}

{
  const calls = [];
  const run = await fetchOlxSearchPages([
    { query: 'first' }, { query: 'second' }, { query: 'untouched' }
  ], {
    fetchClient: async (url) => { calls.push(new URL(url).searchParams.get('q')); return budget; },
    sleepClient: async () => {}, pageSize: 2, pageCap: 2,
    seenStreakLimit: 99, requestBudget: 2
  });
  assert.deepEqual(calls, ['first', 'second']);
  assert.deepEqual(run.queries.map((query) => query.pagesFetched), [1, 1, 0]);
  assert.equal(run.queries[2].stopReason, 'request-budget');
  assert.equal(run.queries[2].truncated, true);
}

{
  const calls = [];
  const run = await fetchOlxSearchPages([{ query: 'short' }, { query: 'full' }], {
    fetchClient: async (url) => {
      const query = new URL(url).searchParams.get('q');
      calls.push(query);
      return query === 'short' ? short : budget;
    },
    sleepClient: async () => {}, pageSize: 2, pageCap: 2,
    seenStreakLimit: 99, requestBudget: 4
  });
  assert.deepEqual(calls, ['short', 'full', 'full'],
    'A short page must leave its later-round request available to another query.');
  assert.equal(run.queries[0].pagesFetched, 1);
  assert.equal(run.queries[0].stopReason, 'short-page');
}

{
  const calls = [];
  const run = await fetchOlxSearchPages([{ query: 'seen' }, { query: 'full' }], {
    fetchClient: async (url) => {
      const query = new URL(url).searchParams.get('q');
      calls.push(query);
      return query === 'seen' ? page1 : budget;
    },
    sleepClient: async () => {}, pageSize: 2, pageCap: 2,
    seenIds: { IDPAGEA: true, IDPAGEB: true }, seenStreakLimit: 2, requestBudget: 4
  });
  assert.deepEqual(calls, ['seen', 'full', 'full'],
    'A seen-ID streak must leave its later-round request available to another query.');
  assert.equal(run.queries[0].pagesFetched, 1);
  assert.equal(run.queries[0].stopReason, 'seen-streak');
}

{
  const run = await fetchOlxSearchPages([{ query: 'blocked-a' }, { query: 'blocked-b' }], {
    fetchClient: async () => {
      const error = new Error('403 Forbidden');
      error.status = 403;
      error.retryable = false;
      throw error;
    },
    sleepClient: async () => {}, pageSize: 2, pageCap: 1,
    seenStreakLimit: 99, requestBudget: 2
  });
  const health = summarizeOlxSearchHealth(run);
  assert.deepEqual(health, {
    requestCount: 2,
    errorCount: 2,
    successfulRequests: 0,
    unavailable: true,
    statusCounts: { 403: 2 }
  });
  assert.throws(
    () => assertOlxSearchHealthy(run, { context: 'fixture' }),
    (error) => error?.code === 'OLX_SEARCH_SOURCE_UNAVAILABLE' && /403=2/.test(error.message),
    'all failed search requests must fail closed instead of looking like an empty market'
  );
}

{
  const run = await fetchOlxSearchPages([{ query: 'blocked' }, { query: 'empty-but-healthy' }], {
    fetchClient: async (url) => {
      if (new URL(url).searchParams.get('q') === 'blocked') {
        const error = new Error('403 Forbidden');
        error.status = 403;
        error.retryable = false;
        throw error;
      }
      return '<html><body></body></html>';
    },
    sleepClient: async () => {}, pageSize: 2, pageCap: 1,
    seenStreakLimit: 99, requestBudget: 2
  });
  const health = assertOlxSearchHealthy(run, { context: 'partial fixture' });
  assert.equal(run.found.size, 0, 'a healthy empty page is allowed to contain no cards');
  assert.equal(health.errorCount, 1);
  assert.equal(health.successfulRequests, 1);
  assert.equal(health.unavailable, false, 'one successful HTTP response must keep the source health gate open');
}

{
  const config = {
    baseUrl: 'https://www.olx.pt/ads/',
    searches: [
      { query: 'probe-a' }, { query: 'probe-b' }, { query: 'probe-c' }, { query: 'probe-d' }
    ]
  };
  let calls = 0;
  await assert.rejects(
    () => probeOlxSource({
      config,
      requestBudget: 3,
      fetchClient: async () => {
        calls += 1;
        const error = new Error('403 Forbidden');
        error.status = 403;
        error.retryable = false;
        throw error;
      },
      sleepClient: async () => {}
    }),
    (error) => error?.code === 'OLX_SEARCH_SOURCE_UNAVAILABLE'
      && error?.health?.requestCount === 3
      && error?.health?.statusCounts?.['403'] === 3,
    'the recovery probe must stop the workflow after its bounded sample proves the source unavailable'
  );
  assert.equal(calls, 3, 'the outage probe must never exceed its explicit request budget');
}

{
  const config = {
    baseUrl: 'https://www.olx.pt/ads/',
    searches: [
      { query: 'probe-a' }, { query: 'probe-b' }, { query: 'probe-c' }
    ]
  };
  let calls = 0;
  const result = await probeOlxSource({
    config,
    requestBudget: 3,
    fetchClient: async (url) => {
      calls += 1;
      if (new URL(url).searchParams.get('q') !== 'probe-b') {
        const error = new Error('403 Forbidden');
        error.status = 403;
        error.retryable = false;
        throw error;
      }
      return '<html><body></body></html>';
    },
    sleepClient: async () => {}
  });
  assert.equal(calls, 3);
  assert.equal(result.health.successfulRequests, 1);
  assert.equal(result.health.unavailable, false, 'one healthy response is enough to let the normal scan test recovery');
}

{
  const strategic = Array.from({ length: 22 }, (_, index) => ({ query: `strategic-${index}`, priority: 120 }));
  const secondary = Array.from({ length: 40 }, (_, index) => ({ query: `secondary-${index}`, priority: 20 }));
  const selection = selectOlxSearches([...strategic, ...secondary], {
    queryLimit: DEFAULT_OLX_SEARCH_QUERY_LIMIT,
    now: 0
  });
  assert.equal(selection.meta.selectedCount, 38, 'query selection must reserve HTTP capacity for pagination.');
  assert.equal(selection.meta.alwaysOnCount, 22, 'all strategic queries must be selected before rotating discovery.');
  assert.equal(selection.meta.rotatingCount, 16, 'the remaining query slots must rotate secondary discovery.');

  const calls = [];
  const run = await fetchOlxSearchPages(selection.searches, {
    fetchClient: async (url) => {
      const parsed = new URL(url);
      const query = parsed.searchParams.get('q');
      const page = Number(parsed.searchParams.get('page'));
      calls.push({ query, page });
      const suffix = `${query.replace(/[^a-z0-9]/gi, '')}${page}`;
      return budget
        .replaceAll('IDBUDGETA', `ID${suffix}A`)
        .replaceAll('IDBUDGETB', `ID${suffix}B`);
    },
    sleepClient: async () => {},
    pageSize: 2,
    pageCap: 2,
    highValuePageCap: 2,
    seenStreakLimit: 99,
    requestBudget: 60
  });
  assert.equal(run.requests, 60, 'the HTTP search-request ceiling must remain absolute.');
  assert.deepEqual(calls.slice(0, 38).map((call) => call.query), selection.searches.map((search) => search.query),
    'every selected query must receive page one before any pagination depth is allocated.');
  assert.ok(calls.slice(0, 38).every((call) => call.page === 1), 'first-page coverage must complete before depth.');
  assert.deepEqual(calls.slice(38).map((call) => call.query), strategic.map((search) => search.query),
    'with full pages and no higher-churn override, strategic page two must precede lower-priority depth.');
  assert.ok(calls.slice(38).every((call) => call.page === 2), 'the reserved requests must be page-two depth.');
}

console.log('OLX bounded pagination, source-health, and recovery-probe tests passed');
