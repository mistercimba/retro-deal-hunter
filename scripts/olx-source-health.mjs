import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function normalizeRequests(value) {
  const requests = Math.trunc(Number(value));
  return Number.isFinite(requests) && requests > 0 ? requests : 0;
}

export function collectOlxSearchErrors(run) {
  return (Array.isArray(run?.queries) ? run.queries : []).flatMap((query) =>
    (Array.isArray(query?.errors) ? query.errors : []).map((error) => ({
      query: query?.query ?? null,
      ...error
    }))
  );
}

export function summarizeOlxSearchHealth(run) {
  const requestCount = normalizeRequests(run?.requests);
  const errors = collectOlxSearchErrors(run);
  const errorCount = errors.length;
  const successfulRequests = Math.max(0, requestCount - errorCount);
  const statusCounts = {};

  for (const error of errors) {
    const key = Number.isFinite(Number(error?.status)) ? String(Number(error.status)) : 'network/unknown';
    statusCounts[key] = (statusCounts[key] ?? 0) + 1;
  }

  return {
    requestCount,
    errorCount,
    successfulRequests,
    unavailable: requestCount > 0 && successfulRequests === 0,
    statusCounts
  };
}

export function assertOlxSearchHealthy(run, { context = 'OLX search' } = {}) {
  const health = summarizeOlxSearchHealth(run);
  if (!health.unavailable) return health;

  const statuses = Object.entries(health.statusCounts)
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([status, count]) => `${status}=${count}`)
    .join(', ') || 'no-status-detail';
  const error = new Error(
    `${context} source unavailable: all ${health.errorCount}/${health.requestCount} requests failed (${statuses})`
  );
  error.code = 'OLX_SEARCH_SOURCE_UNAVAILABLE';
  error.health = health;
  throw error;
}

export function olxSearchRunFromHeavyPayload(payload) {
  return {
    requests: payload?.meta?.searchPagination?.requests ?? 0,
    queries: payload?.meta?.searchPagination?.queries ?? []
  };
}

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: node scripts/olx-source-health.mjs <heavy-output.json>');
  const payload = JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
  const health = assertOlxSearchHealthy(olxSearchRunFromHeavyPayload(payload), { context: 'OLX heavy search' });
  console.log(`OLX source health: search requests=${health.requestCount}, errors=${health.errorCount}, successful=${health.successfulRequests}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
