import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertOlxSearchHealthy } from './olx-source-health.mjs';
import { fetchOlxSearchPages } from './search-olx.mjs';

const DEFAULT_CONFIG_PATH = path.join(process.cwd(), 'config', 'olx-searches.json');
const DEFAULT_PROBE_REQUESTS = 3;
const MAX_PROBE_REQUESTS = 5;

function boundedProbeRequests(value, searchCount) {
  const requested = Math.trunc(Number(value));
  const normalized = Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_PROBE_REQUESTS;
  return Math.max(1, Math.min(MAX_PROBE_REQUESTS, normalized, searchCount));
}

export async function probeOlxSource({
  config,
  requestBudget = process.env.OLX_SOURCE_PROBE_REQUESTS,
  delayMs = Number(process.env.OLX_SEARCH_DELAY_MS || 700),
  fetchClient,
  sleepClient
} = {}) {
  if (!config?.searches?.length) throw new Error('Missing OLX search configuration for source probe');
  const budget = boundedProbeRequests(requestBudget, config.searches.length);
  const searches = config.searches.slice(0, budget);
  const run = await fetchOlxSearchPages(searches, {
    baseUrl: config.baseUrl,
    requestBudget: budget,
    pageCap: 1,
    highValuePageCap: 1,
    highChurnPageCap: 1,
    seenStreakLimit: 0,
    delayMs,
    ...(fetchClient && { fetchClient }),
    ...(sleepClient && { sleepClient })
  });
  const health = assertOlxSearchHealthy(run, { context: 'OLX recovery probe' });
  return { run, health, budget };
}

async function main() {
  const configPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_CONFIG_PATH;
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  const { health, budget } = await probeOlxSource({ config });
  console.log(`OLX recovery probe healthy: requests=${health.requestCount}/${budget}, errors=${health.errorCount}, successful=${health.successfulRequests}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
