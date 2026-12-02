import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { probeOlxSource } from './probe-olx-source.mjs';
import { olxFreshCardEvidence, publishOlxFreshListings } from './publish-fresh-listings.mjs';
import { createOlxFreshSerpFetchClient } from './olx-serp-fresh.mjs';
import { processOlxAggregateShadowRows, resolveOlxAggregateShadowState } from './olx-serp-aggregate-shadow.mjs';
import { recordOlxSerpRecallRun } from './olx-serp-recall-audit.mjs';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');
const DEFAULT_SEARCH_CONFIG_PATH = path.join(ROOT, 'config', 'olx-searches.json');
const DEFAULT_SERP_CONFIG_PATH = path.join(ROOT, 'config', 'olx-fresh-serp.json');
const DEFAULT_SERP_RECALL_BASELINE_PATH = path.join(ROOT, 'config', 'olx-serp-recall-baseline.json');

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

async function readSerpConfig(serpConfigPath) {
  const serpConfig = await readJson(serpConfigPath);
  if (!Array.isArray(serpConfig?.searches) || serpConfig.searches.length === 0) {
    throw new Error('Missing OLX Fresh SERP fallback configuration');
  }
  for (const search of serpConfig.searches) {
    if (!search?.query || !search?.serpQuery) {
      throw new Error('Invalid OLX Fresh SERP fallback target');
    }
  }
  return serpConfig;
}

function recallPaths(publisherOptions = {}) {
  const feedPath = publisherOptions.feedPath ?? path.join(DATA_DIR, 'fresh-listings.json');
  const dataDir = path.dirname(feedPath);
  return {
    statePath: publisherOptions.serpRecallStatePath ?? path.join(dataDir, 'olx-serp-recall-state.json'),
    auditJsonPath: publisherOptions.serpRecallAuditJsonPath ?? path.join(dataDir, 'olx-serp-recall-audit.json'),
    auditMdPath: publisherOptions.serpRecallAuditMdPath ?? path.join(dataDir, 'olx-serp-recall-audit.md'),
    aggregateShadowStatePath: publisherOptions.serpAggregateShadowStatePath ?? path.join(dataDir, 'olx-serp-aggregate-shadow.json'),
    directSeenPath: publisherOptions.seenPath ?? path.join(DATA_DIR, 'olx-seen.json'),
    downstreamAuditPath: publisherOptions.serpDownstreamAuditPath ?? path.join(dataDir, 'olx-serp-deal-recall-audit.json'),
    baselinePath: publisherOptions.serpRecallBaselinePath ?? DEFAULT_SERP_RECALL_BASELINE_PATH
  };
}

async function publishSerpFresh({
  serpConfigPath,
  serpRequestBudget,
  serpFetchClient,
  apiKey,
  sleepClient,
  publisherOptions
}) {
  const serpConfig = await readSerpConfig(serpConfigPath);
  const observations = [];
  const aggregateRows = [];
  const result = await publishOlxFreshListings({
    ...publisherOptions,
    configPath: serpConfigPath,
    requestBudget: Math.min(Math.max(1, serpRequestBudget), serpConfig.searches.length),
    delayMs: 0,
    fetchClient: createOlxFreshSerpFetchClient(serpConfig, {
      fetchClient: serpFetchClient,
      apiKey,
      now: () => publisherOptions?.now ? new Date(publisherOptions.now) : new Date(),
      onListing: (observation) => observations.push(observation),
      onAggregateResult: (observation) => aggregateRows.push(observation)
    }),
    ...(sleepClient && { sleepClient })
  });

  const observedAt = publisherOptions?.now ?? new Date().toISOString();
  const paths = recallPaths(publisherOptions);
  const aggregateShadowResult = await processOlxAggregateShadowRows({
    rows: aggregateRows,
    evidenceFilter: olxFreshCardEvidence,
    observedAt,
    statePath: paths.aggregateShadowStatePath
  });
  const identityResolution = await resolveOlxAggregateShadowState({
    statePath: paths.aggregateShadowStatePath,
    canonicalObservations: observations,
    evidenceFilter: olxFreshCardEvidence,
    observedAt
  });
  const { accepted: _acceptedShadowRows, ...aggregateShadowTelemetry } = aggregateShadowResult;
  const canonicalSlot3DetailCount = observations.filter((item) => item?.queryFamily === 'SERP handheld Sega Wii').length;
  result.aggregateShadow = {
    canonicalSlot3DetailCount,
    ...aggregateShadowTelemetry,
    identityResolution,
    notificationCount: 0,
    valuationRequestCount: 0
  };

  console.log(
    `OLX SERP aggregate shadow: ${aggregateRows.length} aggregate rows, ${aggregateShadowTelemetry.strictAggregateCount} strict, `
    + `${aggregateShadowTelemetry.shadowEligibleCount} eligible (${aggregateShadowTelemetry.newShadowCount} new / `
    + `${aggregateShadowTelemetry.repeatShadowCount} repeat), ${canonicalSlot3DetailCount} canonical slot-3 detail(s), `
    + `${identityResolution.resolvedCount} identity resolution(s), ${identityResolution.ambiguousCount} ambiguous, `
    + '0 notifications, 0 valuation requests.'
  );

  await recordOlxSerpRecallRun({
    observedAt,
    result,
    observations,
    ...paths
  });
  return result;
}

export async function runOlxFreshWithRecovery({
  configPath = DEFAULT_SEARCH_CONFIG_PATH,
  serpConfigPath = DEFAULT_SERP_CONFIG_PATH,
  probeRequestBudget = Number(process.env.OLX_SOURCE_PROBE_REQUESTS || 3),
  requestBudget = Number(process.env.OLX_FRESH_REQUEST_BUDGET || 37),
  serpRequestBudget = Number(process.env.OLX_FRESH_SERP_REQUEST_BUDGET || 3),
  delayMs = Number(process.env.OLX_FRESH_SEARCH_DELAY_MS || 700),
  serpOnly = process.env.OLX_FRESH_SERP_ONLY === '1',
  fetchClient,
  serpFetchClient,
  apiKey = process.env.SCRAPPA_API_KEY,
  sleepClient,
  ...publisherOptions
} = {}) {
  if (serpOnly) {
    console.log('OLX Fresh emergency SERP-only mode: skipping unstable direct OLX discovery and using bounded indexed OLX results.');
    const result = await publishSerpFresh({
      serpConfigPath,
      serpRequestBudget,
      serpFetchClient,
      apiKey,
      sleepClient,
      publisherOptions
    });
    return {
      mode: 'serp-fallback-direct',
      probe: { skipped: true, reason: 'serp-only-emergency-cadence' },
      result
    };
  }

  const config = await readJson(configPath);
  let probe;

  try {
    probe = await probeOlxSource({
      config,
      requestBudget: probeRequestBudget,
      delayMs,
      ...(fetchClient && { fetchClient }),
      ...(sleepClient && { sleepClient })
    });
  } catch (error) {
    if (error?.code !== 'OLX_SEARCH_SOURCE_UNAVAILABLE') throw error;

    console.log(`OLX Fresh direct search unavailable after ${error.health?.requestCount ?? probeRequestBudget} probe request(s); using bounded Scrappa SERP fallback.`);
    const result = await publishSerpFresh({
      serpConfigPath,
      serpRequestBudget,
      serpFetchClient,
      apiKey,
      sleepClient,
      publisherOptions
    });
    return {
      mode: 'serp-fallback',
      probe: { healthy: false, health: error.health ?? null },
      result
    };
  }

  const result = await publishOlxFreshListings({
    ...publisherOptions,
    configPath,
    requestBudget,
    delayMs,
    ...(fetchClient && { fetchClient }),
    ...(sleepClient && { sleepClient })
  });
  return {
    mode: 'search',
    probe: { healthy: true, health: probe.health },
    result
  };
}

async function main() {
  const outcome = await runOlxFreshWithRecovery();
  console.log(`OLX Fresh discovery mode: ${outcome.mode}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
