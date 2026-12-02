import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import { createCexPtLocalCatalogIndex } from './cex-local-catalog.mjs';
import { matchMarketplaceCexLocal } from './cex-marketplace-local.mjs';

export const CATALOG_OBSERVABILITY_VERSION = 1;
export const CATALOG_OBSERVABILITY_STATE_VERSION = 1;
export const CATALOG_OBSERVABILITY_STATE_MAX_LISTINGS = 30_000;

const DATA = path.resolve('data');
const PATHS = Object.freeze({
  cexCatalog: path.join(DATA, 'reference', 'cex-pt-catalog.json'),
  pricechartingCatalog: path.join(DATA, 'reference', 'pricecharting-pal-catalog.json'),
  pricechartingSupplement: path.join(DATA, 'reference', 'pricecharting-pal-supplement.json'),
  pricechartingMissReport: path.join(DATA, 'pricecharting-local-miss-report.json'),
  cexEvents: path.join(DATA, 'cex-catalog-events.json'),
  cexReview: path.join(DATA, 'cex-review.json'),
  dealRecallAudit: path.join(DATA, 'deal-recall-audit.json'),
  notificationState: path.join(DATA, 'notification-state.json'),
  state: path.join(DATA, 'catalog-observability-state.json'),
  outputJson: path.join(DATA, 'catalog-health-report.json'),
  outputMd: path.join(DATA, 'catalog-health-report.md')
});

const validTime = (value) => Number.isFinite(Date.parse(value ?? '')) ? new Date(value).toISOString() : null;
const finite = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(value)
  : null;
const safeArray = (value) => Array.isArray(value) ? value : [];
const safeObject = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const round = (value, digits = 4) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
const pct = (numerator, denominator) => denominator > 0 ? round(numerator / denominator, 4) : null;

function hoursBetween(start, end) {
  const a = Date.parse(start ?? '');
  const b = Date.parse(end ?? '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return round((b - a) / 3_600_000, 6);
}

function ageHours(timestamp, now) {
  return hoursBetween(timestamp, now);
}

function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return { count: 0, p50: null, p75: null, p90: null, max: null };
  const at = (percentile) => sorted[Math.ceil((percentile / 100) * sorted.length) - 1];
  return {
    count: sorted.length,
    p50: at(50),
    p75: at(75),
    p90: at(90),
    max: sorted.at(-1)
  };
}

function countByPlatform(games) {
  const counts = {};
  for (const game of safeArray(games)) {
    const platform = String(game?.platform ?? 'Unknown').trim() || 'Unknown';
    counts[platform] = Number(counts[platform] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => a[0].localeCompare(b[0])));
}

function earliest(...values) {
  return values.map(validTime).filter(Boolean).sort()[0] ?? null;
}

function latest(...values) {
  return values.map(validTime).filter(Boolean).sort().at(-1) ?? null;
}

function listingKey(item) {
  const source = String(item?.source ?? '').trim().toLowerCase();
  const id = String(item?.id ?? item?.listingId ?? '').trim();
  return source && id ? `${source}:${id}` : null;
}

function isAlertableClass(value) {
  const text = String(value ?? '').toLowerCase();
  return text.includes('watch') || text.includes('strong') || text.includes('granda blast');
}

function hasSafeReference(item) {
  return finite(item?.valuation?.conservativeReferenceEur) !== null;
}

function normalizeTimelineState(payload = {}) {
  const listings = {};
  for (const [key, raw] of Object.entries(safeObject(payload?.listings))) {
    listings[key] = {
      source: String(raw?.source ?? key.split(':')[0] ?? '').trim().toLowerCase() || null,
      listingId: String(raw?.listingId ?? key.split(':').slice(1).join(':')).trim() || null,
      firstObservedAt: validTime(raw?.firstObservedAt),
      firstReferenceAt: validTime(raw?.firstReferenceAt),
      firstAlertableAt: validTime(raw?.firstAlertableAt),
      firstNotificationAt: validTime(raw?.firstNotificationAt),
      lastSeenAt: validTime(raw?.lastSeenAt)
    };
  }
  return {
    version: CATALOG_OBSERVABILITY_STATE_VERSION,
    updatedAt: validTime(payload?.updatedAt),
    listings
  };
}

function pruneTimelineState(state) {
  const entries = Object.entries(state.listings).sort((a, b) => {
    const ta = Date.parse(a[1]?.lastSeenAt ?? a[1]?.firstObservedAt ?? 0) || 0;
    const tb = Date.parse(b[1]?.lastSeenAt ?? b[1]?.firstObservedAt ?? 0) || 0;
    return tb - ta || a[0].localeCompare(b[0]);
  }).slice(0, CATALOG_OBSERVABILITY_STATE_MAX_LISTINGS);
  return { ...state, listings: Object.fromEntries(entries) };
}

export function updateCatalogObservabilityState({
  statePayload = {},
  cexReview = {},
  notificationState = {},
  now = new Date().toISOString()
} = {}) {
  const state = normalizeTimelineState(statePayload);
  const notificationItems = safeObject(notificationState?.items);
  const reviewAt = validTime(cexReview?.meta?.generatedAt) ?? validTime(now) ?? new Date().toISOString();

  for (const item of safeArray(cexReview?.items)) {
    const key = listingKey(item);
    if (!key) continue;
    const previous = state.listings[key] ?? {};
    const notification = notificationItems[key] ?? null;
    const notificationCount = Math.max(0, Number(notification?.notificationCount) || 0);
    const firstNotificationAt = previous.firstNotificationAt
      ?? (notificationCount === 1 ? validTime(notification?.notifiedAt) : null);

    state.listings[key] = {
      source: String(item.source).trim().toLowerCase(),
      listingId: String(item.id ?? item.listingId).trim(),
      firstObservedAt: earliest(previous.firstObservedAt, notification?.firstObservedAt),
      firstReferenceAt: previous.firstReferenceAt ?? (hasSafeReference(item) ? reviewAt : null),
      firstAlertableAt: previous.firstAlertableAt ?? (isAlertableClass(item?.dealScore?.class) ? reviewAt : null),
      firstNotificationAt,
      lastSeenAt: latest(previous.lastSeenAt, notification?.lastObservedAt, reviewAt)
    };
  }

  // Keep notification-only observations visible even before deep valuation reaches them.
  for (const [key, notification] of Object.entries(notificationItems)) {
    if (!notification?.firstObservedAt) continue;
    const previous = state.listings[key] ?? {};
    const snapshot = notification?.snapshot ?? {};
    const notificationCount = Math.max(0, Number(notification?.notificationCount) || 0);
    state.listings[key] = {
      source: previous.source ?? (String(snapshot.source ?? key.split(':')[0]).trim().toLowerCase() || null),
      listingId: previous.listingId ?? (String(snapshot.listingId ?? key.split(':').slice(1).join(':')).trim() || null),
      firstObservedAt: earliest(previous.firstObservedAt, notification.firstObservedAt),
      firstReferenceAt: previous.firstReferenceAt ?? null,
      firstAlertableAt: previous.firstAlertableAt ?? null,
      firstNotificationAt: previous.firstNotificationAt
        ?? (notificationCount === 1 ? validTime(notification.notifiedAt) : null),
      lastSeenAt: latest(previous.lastSeenAt, notification.lastObservedAt, notification.firstObservedAt)
    };
  }

  state.updatedAt = validTime(now) ?? new Date().toISOString();
  return pruneTimelineState(state);
}

function timelineMetrics(state) {
  const rows = Object.values(state.listings);
  return {
    trackedListings: rows.length,
    firstObservationToReferenceHours: distribution(rows.map((row) => hoursBetween(row.firstObservedAt, row.firstReferenceAt))),
    firstObservationToWatchOrBetterHours: distribution(rows.map((row) => hoursBetween(row.firstObservedAt, row.firstAlertableAt))),
    firstObservationToNotificationHours: distribution(rows.map((row) => hoursBetween(row.firstObservedAt, row.firstNotificationAt))),
    methodology: {
      firstObservedAt: 'notification ledger firstObservedAt',
      firstReferenceAt: 'first CeX enrichment report observed with a safe conservative reference after this telemetry state began',
      firstAlertableAt: 'first CeX enrichment report observed at Watch-or-better after this telemetry state began',
      firstNotificationAt: 'exact only when notificationCount was 1 when first captured; older multi-notification history is left unknown'
    }
  };
}

function uniqueCexReviewTargets(cexReview) {
  const targets = new Map();
  for (const item of safeArray(cexReview?.items)) {
    for (const lookup of safeArray(item?.lookups)) {
      const query = String(lookup?.query ?? '').trim();
      const platform = String(lookup?.platform ?? item?.platform ?? '').trim();
      const expectedProductKind = lookup?.expectedProductKind ?? null;
      if (!query || !platform) continue;
      const key = `${platform.toLowerCase()}|${String(expectedProductKind ?? '').toLowerCase()}|${query.toLowerCase()}`;
      if (!targets.has(key)) targets.set(key, { query, platform, expectedProductKind });
    }
  }
  return [...targets.values()];
}

function cexLocalReplay(cexCatalog, cexReview, now) {
  const games = safeArray(cexCatalog?.games);
  if (!games.length) return {
    scope: 'current-catalog-vs-latest-review-queries', targetCount: 0, localHits: 0, localMisses: 0,
    staleTargets: 0, unavailableTargets: 0, localHitRate: null
  };
  const index = createCexPtLocalCatalogIndex(cexCatalog);
  const targets = uniqueCexReviewTargets(cexReview);
  let localHits = 0;
  let localMisses = 0;
  let staleTargets = 0;
  let unavailableTargets = 0;
  for (const target of targets) {
    const match = matchMarketplaceCexLocal(target, index, { now });
    if (match.status === 'hit') localHits += 1;
    else if (match.status === 'miss') localMisses += 1;
    else if (match.status === 'stale') staleTargets += 1;
    else unavailableTargets += 1;
  }
  return {
    scope: 'current-catalog-vs-latest-review-queries',
    targetCount: targets.length,
    localHits,
    localMisses,
    staleTargets,
    unavailableTargets,
    localHitRate: pct(localHits, targets.length)
  };
}

function cexCatalogHealth(cexCatalog, cexEvents, cexReview, now) {
  const generatedAt = validTime(cexCatalog?.generatedAt);
  const age = ageHours(generatedAt, now);
  const queryCount = Math.max(0, Number(cexReview?.meta?.queryCount) || 0);
  const liveApiRequests = Math.max(0, Number(cexReview?.meta?.newRequestCount) || 0);
  const cacheHits = Math.max(0, Number(cexReview?.meta?.cacheHitCount) || 0);
  return {
    source: cexCatalog?.source ?? null,
    generatedAt,
    lastSuccessfulRefresh: generatedAt,
    ageHours: age,
    freshnessState: age === null ? 'unavailable' : age <= 4 ? 'fresh' : 'stale',
    freshnessLimitHours: 4,
    productCount: Number(cexCatalog?.gameCount) || safeArray(cexCatalog?.games).length,
    perPlatformCount: countByPlatform(cexCatalog?.games),
    changeCounts: {
      addedOnline: Number(cexCatalog?.changes?.addedOnlineCount) || 0,
      removedOnline: Number(cexCatalog?.changes?.removedOnlineCount) || 0,
      sellPriceChanged: Number(cexCatalog?.changes?.sellPriceChangedCount) || 0,
      cashPriceChanged: Number(cexCatalog?.changes?.cashPriceChangedCount) || 0,
      voucherPriceChanged: Number(cexCatalog?.changes?.voucherPriceChangedCount) || 0,
      availabilityChanged: Number(cexCatalog?.changes?.availabilityChangedCount) || 0,
      changedProducts: Number(cexCatalog?.changes?.changedProductCount) || 0
    },
    latestEventScan: {
      generatedAt: validTime(cexEvents?.meta?.generatedAt),
      freshnessState: cexEvents?.meta?.freshnessState ?? null,
      bootstrap: cexEvents?.meta?.bootstrap === true,
      eventCount: Number(cexEvents?.meta?.eventCount) || 0,
      dealAlertCount: Number(cexEvents?.meta?.dealAlertCount) || 0,
      countsByType: safeObject(cexEvents?.meta?.countsByType)
    },
    latestMarketplaceWorkload: {
      generatedAt: validTime(cexReview?.meta?.generatedAt),
      queryCount,
      liveApiRequests,
      liveApiRequestRate: pct(liveApiRequests, queryCount),
      cacheHits,
      cacheHitRate: pct(cacheHits, queryCount),
      localReplay: cexLocalReplay(cexCatalog, cexReview, now)
    }
  };
}

function pricechartingCatalogHealth(catalog, supplement, missReport, cexReview, now) {
  const generatedAt = validTime(catalog?.generatedAt);
  const games = safeArray(catalog?.games);
  const total = Math.max(0, Number(missReport?.meta?.totalGameCount) || 0);
  const matched = Math.max(0, Number(missReport?.meta?.matchedCount) || 0);
  const misses = Math.max(0, Number(missReport?.meta?.missCount) || 0);
  const marketplace = safeObject(cexReview?.meta?.marketplacePricecharting);
  return {
    source: catalog?.source ?? null,
    generatedAt,
    lastSuccessfulRefresh: generatedAt,
    ageHours: ageHours(generatedAt, now),
    freshnessState: generatedAt ? 'age-observed-no-expiry-policy' : 'unavailable',
    productCount: games.length,
    perPlatformCount: countByPlatform(games),
    platformRefreshes: safeObject(catalog?.platformRefreshes),
    supplement: {
      generatedAt: validTime(supplement?.generatedAt),
      productCount: safeArray(supplement?.games).length
    },
    localCoverageAgainstCexCatalog: {
      reportGeneratedAt: validTime(missReport?.meta?.generatedAt),
      totalGameCount: total,
      matchedCount: matched,
      missCount: misses,
      localHitRate: pct(matched, total),
      missRate: pct(misses, total),
      missReasonDistribution: safeObject(missReport?.meta?.reasonCounts),
      perPlatform: safeObject(missReport?.meta?.perPlatform)
    },
    latestMarketplaceWorkload: {
      generatedAt: validTime(cexReview?.meta?.generatedAt),
      candidateCount: Number(marketplace.candidateCount) || 0,
      httpAttempts: Number(marketplace.httpAttempts) || 0,
      httpAttemptsSaved: Number(marketplace.httpAttemptsSaved) || 0,
      cacheHits: Number(marketplace.cacheHits) || 0,
      successfulFills: Number(marketplace.successfulFills) || 0,
      completedNegatives: Number(marketplace.completedNegatives) || 0,
      completedErrors: Number(marketplace.completedErrors) || 0,
      deferredByBudget: Number(marketplace.deferredByBudget) || 0,
      stopReason: marketplace.stopReason ?? null
    }
  };
}

function directDiscoveryToValuation(dealRecall) {
  return distribution(safeArray(dealRecall?.records).map((row) => {
    const discovery = validTime(row?.discoveryAt);
    const attempt = validTime(row?.firstAttemptAt);
    return hoursBetween(discovery, attempt);
  }));
}

function cexDetectionToAlert(cexEvents) {
  const events = safeArray(cexEvents?.events);
  const byKey = new Map();
  for (const event of events) {
    if (!byKey.has(event.key)) byKey.set(event.key, []);
    byKey.get(event.key).push(event);
  }
  const values = [];
  for (const alert of safeArray(cexEvents?.dealAlerts)) {
    const reasons = new Set(safeArray(alert?.reasons));
    const candidates = safeArray(byKey.get(alert.key)).filter((event) => reasons.has(event.type));
    for (const event of candidates) {
      const latency = hoursBetween(event.at, alert.at);
      if (latency !== null) values.push(latency);
    }
  }
  return {
    detectedEventToAlertHours: distribution(values),
    externalStockAppearanceToDetection: {
      status: 'unknown',
      reason: 'CeX exposes the state observed by the scan, not the external timestamp when stock actually appeared.'
    },
    methodology: 'Deal alerts are produced in the same live-confirmed scan as their qualifying CeX event.'
  };
}

export function buildCatalogObservabilityReport({
  cexCatalog = {},
  pricechartingCatalog = {},
  pricechartingSupplement = {},
  pricechartingMissReport = {},
  cexEvents = {},
  cexReview = {},
  dealRecallAudit = {},
  timelineState = {},
  now = new Date().toISOString()
} = {}) {
  const generatedAt = validTime(now) ?? new Date().toISOString();
  return {
    version: CATALOG_OBSERVABILITY_VERSION,
    generatedAt,
    catalogs: {
      cexPortugal: cexCatalogHealth(cexCatalog, cexEvents, cexReview, generatedAt),
      pricechartingPal: pricechartingCatalogHealth(
        pricechartingCatalog,
        pricechartingSupplement,
        pricechartingMissReport,
        cexReview,
        generatedAt
      )
    },
    timeToDeal: {
      latestMarketplaceRunGeneratedAt: validTime(dealRecallAudit?.generatedAt),
      freshListingToFirstValuationAttemptHours: directDiscoveryToValuation(dealRecallAudit),
      valuationQueueWaitHours: safeObject(dealRecallAudit?.latencyDistributionsHours?.queue_to_first_valuation_attempt),
      discoveryToQueueHours: safeObject(dealRecallAudit?.latencyDistributionsHours?.discovery_to_queue),
      historicalTimeline: timelineMetrics(timelineState),
      cexStock: cexDetectionToAlert(cexEvents)
    },
    safety: {
      reportOnly: true,
      dealScoreChanged: false,
      networkBudgetChanged: false,
      unknownTimestampsRemainNull: true
    }
  };
}

function formatHours(value) {
  return value == null ? '—' : `${Number(value).toFixed(2)} h`;
}

function distributionLine(label, value) {
  return `| ${label} | ${value?.count ?? 0} | ${formatHours(value?.p50)} | ${formatHours(value?.p90)} | ${formatHours(value?.max)} |`;
}

export function catalogObservabilityMarkdown(report) {
  const cex = report.catalogs.cexPortugal;
  const pc = report.catalogs.pricechartingPal;
  const timeline = report.timeToDeal.historicalTimeline;
  const lines = [
    '# Local market catalog health', '',
    `Generated: ${report.generatedAt}`, '',
    '## Catalogs', '',
    '| Catalog | Products | Age | Freshness | Latest changes |',
    '|---|---:|---:|---|---|',
    `| CeX Portugal | ${cex.productCount} | ${formatHours(cex.ageHours)} | ${cex.freshnessState} | ${cex.changeCounts.changedProducts} products |`,
    `| PriceCharting PAL | ${pc.productCount} | ${formatHours(pc.ageHours)} | ${pc.freshnessState} | supplement ${pc.supplement.productCount} |`, '',
    '### CeX local-first', '',
    `- Latest marketplace queries: ${cex.latestMarketplaceWorkload.queryCount}`,
    `- Live CeX API request rate: ${cex.latestMarketplaceWorkload.liveApiRequestRate == null ? '—' : `${(cex.latestMarketplaceWorkload.liveApiRequestRate * 100).toFixed(1)}%`}`,
    `- Cache hit rate: ${cex.latestMarketplaceWorkload.cacheHitRate == null ? '—' : `${(cex.latestMarketplaceWorkload.cacheHitRate * 100).toFixed(1)}%`}`,
    `- Current-catalog replay local hit rate: ${cex.latestMarketplaceWorkload.localReplay.localHitRate == null ? '—' : `${(cex.latestMarketplaceWorkload.localReplay.localHitRate * 100).toFixed(1)}%`} (${cex.latestMarketplaceWorkload.localReplay.localHits}/${cex.latestMarketplaceWorkload.localReplay.targetCount})`, '',
    '### PriceCharting local coverage', '',
    `- CeX catalog local hit rate: ${pc.localCoverageAgainstCexCatalog.localHitRate == null ? '—' : `${(pc.localCoverageAgainstCexCatalog.localHitRate * 100).toFixed(1)}%`} (${pc.localCoverageAgainstCexCatalog.matchedCount}/${pc.localCoverageAgainstCexCatalog.totalGameCount})`,
    `- Miss reasons: ${Object.entries(pc.localCoverageAgainstCexCatalog.missReasonDistribution).map(([key, value]) => `${key}=${value}`).join(', ') || 'none'}`, '',
    '## Time to deal', '',
    '| Metric | Samples | P50 | P90 | Max |',
    '|---|---:|---:|---:|---:|',
    distributionLine('Fresh listing → first valuation attempt (latest run)', report.timeToDeal.freshListingToFirstValuationAttemptHours),
    distributionLine('Queue → first valuation attempt (latest run)', report.timeToDeal.valuationQueueWaitHours),
    distributionLine('First observation → safe reference (historical telemetry)', timeline.firstObservationToReferenceHours),
    distributionLine('First observation → Watch+ (historical telemetry)', timeline.firstObservationToWatchOrBetterHours),
    distributionLine('First observation → notification (historical telemetry)', timeline.firstObservationToNotificationHours),
    distributionLine('CeX detected event → alert', report.timeToDeal.cexStock.detectedEventToAlertHours), '',
    `Tracked listing timelines: ${timeline.trackedListings}.`,
    '',
    '> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.',
    '> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.', ''
  ];
  return `${lines.join('\n')}\n`;
}

async function readJson(file, fallback = {}) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

export async function writeCatalogObservabilityReport({ now = new Date().toISOString(), paths = PATHS } = {}) {
  const [
    cexCatalog,
    pricechartingCatalog,
    pricechartingSupplement,
    pricechartingMissReport,
    cexEvents,
    cexReview,
    dealRecallAudit,
    notificationState,
    statePayload
  ] = await Promise.all([
    readJson(paths.cexCatalog),
    readJson(paths.pricechartingCatalog),
    readJson(paths.pricechartingSupplement),
    readJson(paths.pricechartingMissReport),
    readJson(paths.cexEvents),
    readJson(paths.cexReview),
    readJson(paths.dealRecallAudit),
    readJson(paths.notificationState),
    readJson(paths.state)
  ]);

  const timelineState = updateCatalogObservabilityState({ statePayload, cexReview, notificationState, now });
  const report = buildCatalogObservabilityReport({
    cexCatalog,
    pricechartingCatalog,
    pricechartingSupplement,
    pricechartingMissReport,
    cexEvents,
    cexReview,
    dealRecallAudit,
    timelineState,
    now
  });

  await Promise.all([
    atomicWriteJson(paths.state, timelineState),
    atomicWriteJson(paths.outputJson, report),
    atomicWriteText(paths.outputMd, catalogObservabilityMarkdown(report))
  ]);
  return report;
}

async function main() {
  const report = await writeCatalogObservabilityReport();
  const cex = report.catalogs.cexPortugal;
  const pc = report.catalogs.pricechartingPal;
  console.log(
    `Catalog health: CeX ${cex.productCount} products (${cex.freshnessState}, ${formatHours(cex.ageHours)} old); `
    + `PC ${pc.productCount} products, local coverage ${pc.localCoverageAgainstCexCatalog.matchedCount}/${pc.localCoverageAgainstCexCatalog.totalGameCount}; `
    + `${report.timeToDeal.historicalTimeline.trackedListings} listing timelines tracked.`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.stack ?? error.message);
    process.exitCode = 1;
  });
}
