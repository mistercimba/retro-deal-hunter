import assert from 'node:assert/strict';

import {
  buildCatalogObservabilityReport,
  catalogObservabilityMarkdown,
  updateCatalogObservabilityState
} from './catalog-observability.mjs';

const now = '2026-09-07T12:00:00.000Z';
const cexCatalog = {
  version: 1,
  source: 'cex-pt-live-catalog',
  generatedAt: '2026-09-07T10:00:00.000Z',
  gameCount: 2,
  changes: {
    addedOnlineCount: 1,
    removedOnlineCount: 0,
    sellPriceChangedCount: 1,
    cashPriceChangedCount: 0,
    voucherPriceChangedCount: 0,
    availabilityChangedCount: 1,
    changedProductCount: 2
  },
  games: [
    {
      boxId: 'zelda-switch',
      boxName: 'Legend of Zelda: Skyward Sword HD',
      normalizedTitle: 'legend of zelda skyward sword hd',
      platform: 'Switch',
      categoryName: 'Switch Jogos',
      sellPrice: 52,
      cashPrice: 24,
      exchangePrice: 31,
      online: true,
      availability: ['Disponível online'],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=zelda-switch'
    },
    {
      boxId: 'ps2-game-b',
      boxName: 'Game B',
      normalizedTitle: 'game b',
      platform: 'PS2',
      categoryName: 'Playstation 2 Jogos',
      sellPrice: 20,
      cashPrice: 8,
      exchangePrice: 11,
      online: true,
      availability: ['Disponível online'],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=ps2-game-b'
    }
  ]
};

const pricechartingCatalog = {
  source: 'pricecharting-pal-local-snapshot',
  generatedAt: '2026-09-01T04:00:00.000Z',
  platformRefreshes: { Switch: '2026-09-06T04:00:00.000Z' },
  games: [
    { platform: 'Switch', title: 'A' },
    { platform: 'Switch', title: 'B' },
    { platform: 'PS2', title: 'C' }
  ]
};

const supplement = {
  generatedAt: '2026-09-07T09:00:00.000Z',
  games: [{ platform: 'PS2', title: 'Supplement D' }]
};

const missReport = {
  meta: {
    generatedAt: '2026-09-07T10:05:00.000Z',
    totalGameCount: 4,
    matchedCount: 3,
    missCount: 1,
    reasonCounts: { NOT_IN_LOCAL_CATALOG: 1 },
    perPlatform: { PS2: { missCount: 1, reasons: { NOT_IN_LOCAL_CATALOG: 1 } } }
  }
};

const cexReview = {
  meta: {
    generatedAt: '2026-09-07T11:00:00.000Z',
    queryCount: 2,
    newRequestCount: 1,
    cacheHitCount: 1,
    marketplacePricecharting: {
      candidateCount: 2,
      httpAttempts: 0,
      httpAttemptsSaved: 2,
      cacheHits: 0,
      successfulFills: 0,
      completedNegatives: 0,
      completedErrors: 0,
      deferredByBudget: 0,
      stopReason: 'network-refresh-retired'
    }
  },
  items: [
    {
      source: 'olx', id: 'A', platform: 'Switch',
      lookups: [{
        query: 'The Legend of Zelda Skyward Sword Nintendo Switch',
        platform: 'Switch',
        expectedProductKind: 'game'
      }],
      valuation: { conservativeReferenceEur: 45 },
      dealScore: { class: '👀 Watch' }
    },
    {
      source: 'olx', id: 'B', platform: 'PS2',
      lookups: [{ query: 'Some Completely Missing PS2 Game', platform: 'PS2', expectedProductKind: 'game' }],
      valuation: { conservativeReferenceEur: null },
      dealScore: { class: 'Pass' }
    }
  ]
};

const notificationState = {
  items: {
    'olx:A': {
      snapshot: { source: 'olx', listingId: 'A' },
      firstObservedAt: '2026-09-07T10:30:00.000Z',
      lastObservedAt: '2026-09-07T11:00:00.000Z',
      notifiedAt: '2026-09-07T10:45:00.000Z',
      notificationCount: 1
    },
    'olx:B': {
      snapshot: { source: 'olx', listingId: 'B' },
      firstObservedAt: '2026-09-07T10:20:00.000Z',
      lastObservedAt: '2026-09-07T11:00:00.000Z',
      notifiedAt: '2026-09-07T10:50:00.000Z',
      notificationCount: 2
    }
  }
};

const state = updateCatalogObservabilityState({ cexReview, notificationState, now });
assert.equal(state.listings['olx:A'].firstObservedAt, '2026-09-07T10:30:00.000Z');
assert.equal(state.listings['olx:A'].firstReferenceAt, '2026-09-07T11:00:00.000Z');
assert.equal(state.listings['olx:A'].firstAlertableAt, '2026-09-07T11:00:00.000Z');
assert.equal(state.listings['olx:A'].firstNotificationAt, '2026-09-07T10:45:00.000Z');
assert.equal(state.listings['olx:B'].firstNotificationAt, null,
  'older multi-notification history must not be guessed as a first notification');

const later = updateCatalogObservabilityState({
  statePayload: state,
  cexReview: { ...cexReview, meta: { ...cexReview.meta, generatedAt: '2026-09-07T11:30:00.000Z' } },
  notificationState,
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(later.listings['olx:A'].firstReferenceAt, '2026-09-07T11:00:00.000Z',
  'first reference timestamp is monotonic and never overwritten by later observations');
assert.equal(later.listings['olx:A'].firstAlertableAt, '2026-09-07T11:00:00.000Z');

const cexEvents = {
  meta: {
    generatedAt: '2026-09-07T10:01:00.000Z', freshnessState: 'live-confirmed', bootstrap: false,
    eventCount: 1, dealAlertCount: 1, countsByType: { NEW_ONLINE: 1 }
  },
  events: [{ key: 'Switch|zelda-switch', type: 'NEW_ONLINE', at: '2026-09-07T10:01:00.000Z' }],
  dealAlerts: [{ key: 'Switch|zelda-switch', at: '2026-09-07T10:01:00.000Z', reasons: ['NEW_ONLINE'] }]
};

const dealRecallAudit = {
  generatedAt: '2026-09-07T11:00:00.000Z',
  latencyDistributionsHours: {
    discovery_to_queue: { count: 2, p50: 0.1, p75: 0.2, p90: 0.2, max: 0.2 },
    queue_to_first_valuation_attempt: { count: 2, p50: 0.5, p75: 1, p90: 1, max: 1 }
  },
  records: [
    { discoveryAt: '2026-09-07T10:00:00.000Z', firstAttemptAt: '2026-09-07T10:30:00.000Z' },
    { discoveryAt: '2026-09-07T10:00:00.000Z', firstAttemptAt: '2026-09-07T11:00:00.000Z' }
  ]
};

const report = buildCatalogObservabilityReport({
  cexCatalog,
  pricechartingCatalog,
  pricechartingSupplement: supplement,
  pricechartingMissReport: missReport,
  cexEvents,
  cexReview,
  dealRecallAudit,
  timelineState: state,
  now
});

assert.equal(report.catalogs.cexPortugal.productCount, 2);
assert.deepEqual(report.catalogs.cexPortugal.perPlatformCount, { PS2: 1, Switch: 1 });
assert.equal(report.catalogs.cexPortugal.ageHours, 2);
assert.equal(report.catalogs.cexPortugal.freshnessState, 'fresh');
assert.equal(report.catalogs.cexPortugal.latestMarketplaceWorkload.liveApiRequestRate, 0.5);
assert.equal(report.catalogs.cexPortugal.latestMarketplaceWorkload.cacheHitRate, 0.5);
assert.equal(report.catalogs.cexPortugal.latestMarketplaceWorkload.localReplay.targetCount, 2);
assert.equal(report.catalogs.cexPortugal.latestMarketplaceWorkload.localReplay.localHits, 1);
assert.equal(report.catalogs.cexPortugal.latestMarketplaceWorkload.localReplay.localMisses, 1);
assert.equal(report.catalogs.pricechartingPal.productCount, 3);
assert.equal(report.catalogs.pricechartingPal.supplement.productCount, 1);
assert.equal(report.catalogs.pricechartingPal.localCoverageAgainstCexCatalog.localHitRate, 0.75);
assert.deepEqual(report.catalogs.pricechartingPal.localCoverageAgainstCexCatalog.missReasonDistribution,
  { NOT_IN_LOCAL_CATALOG: 1 });
assert.equal(report.timeToDeal.freshListingToFirstValuationAttemptHours.count, 2);
assert.equal(report.timeToDeal.freshListingToFirstValuationAttemptHours.p50, 0.5);
assert.equal(report.timeToDeal.freshListingToFirstValuationAttemptHours.max, 1);
assert.equal(report.timeToDeal.historicalTimeline.firstObservationToReferenceHours.count, 1);
assert.equal(report.timeToDeal.historicalTimeline.firstObservationToReferenceHours.p50, 0.5);
assert.equal(report.timeToDeal.historicalTimeline.firstObservationToNotificationHours.count, 1);
assert.equal(report.timeToDeal.historicalTimeline.firstObservationToNotificationHours.p50, 0.25);
assert.equal(report.timeToDeal.cexStock.detectedEventToAlertHours.count, 1);
assert.equal(report.timeToDeal.cexStock.detectedEventToAlertHours.p50, 0);
assert.equal(report.timeToDeal.cexStock.externalStockAppearanceToDetection.status, 'unknown');
assert.equal(report.safety.reportOnly, true);
assert.equal(report.safety.dealScoreChanged, false);
assert.equal(report.safety.networkBudgetChanged, false);

const markdown = catalogObservabilityMarkdown(report);
assert.match(markdown, /# Local market catalog health/);
assert.match(markdown, /CeX local-first/);
assert.match(markdown, /PriceCharting local coverage/);
assert.match(markdown, /Time to deal/);
assert.match(markdown, /Historical first-reference\/Watch\+ timing starts/);

console.log('Catalog health and time-to-deal observability tests passed.');
