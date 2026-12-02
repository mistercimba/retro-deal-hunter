import assert from 'node:assert/strict';

import {
  CEX_CATALOG_EVENT_TYPES as T,
  buildCexCatalogEvents,
  detectMeaningfulPriceIncrease
} from './cex-catalog-events.mjs';

const game = (overrides = {}) => ({
  platform: 'Switch',
  boxId: 'zelda',
  boxName: 'The Legend of Zelda',
  sellPrice: 50,
  cashPrice: 20,
  exchangePrice: 28,
  online: true,
  cexUrl: 'https://pt.webuy.com/product-detail?id=zelda',
  ...overrides
});
const catalog = (games, generatedAt) => ({ version: 1, generatedAt, games });
const opportunity = (overrides = {}) => ({
  platform: 'Switch',
  boxId: 'zelda',
  boxName: 'The Legend of Zelda',
  sellPrice: 50,
  verdict: 'BUY',
  gapEur: 25,
  discountPct: 50,
  cexUrl: 'https://pt.webuy.com/product-detail?id=zelda',
  ...overrides
});

assert.equal(detectMeaningfulPriceIncrease({ previousPrice: 20, currentPrice: 25 })?.increasePercent, 25);
assert.equal(detectMeaningfulPriceIncrease({ previousPrice: 20, currentPrice: 24 }), null,
  'economic improvements below the €5 threshold stay telemetry-noise, not events');
assert.equal(detectMeaningfulPriceIncrease({ previousPrice: 100, currentPrice: 105 }), null,
  '€5 alone is insufficient when the percentage move is small');

const bootstrap = buildCexCatalogEvents({
  statePayload: {},
  currentCatalog: catalog([game()], '2026-09-07T10:00:00Z'),
  currentOpportunities: [opportunity()],
  now: '2026-09-07T10:00:01Z'
});
assert.equal(bootstrap.report.meta.bootstrap, true);
assert.equal(bootstrap.report.meta.eventCount, 0, 'first deployment must not emit thousands of NEW_ONLINE events');
assert.equal(bootstrap.report.dealAlerts.length, 0);
assert.equal(bootstrap.state.initialized, true);
assert.equal(bootstrap.state.products['Switch|zelda'].online, true);

const migratedAvailabilityBaseline = buildCexCatalogEvents({
  statePayload: {
    version: 1,
    initialized: true,
    bootstrappedAt: '2026-09-07T09:00:00Z',
    updatedAt: '2026-09-07T09:30:00Z',
    products: {
      'Switch|zelda': {
        platform: 'Switch',
        boxId: 'zelda',
        boxName: 'The Legend of Zelda',
        cexUrl: 'https://pt.webuy.com/product-detail?id=zelda',
        online: true,
        sellPrice: 50,
        cashPrice: 20,
        exchangePrice: 28,
        firstSeenAt: '2026-09-07T09:00:00Z',
        stateChangedAt: '2026-09-07T09:00:00Z'
      }
    }
  },
  currentCatalog: catalog([game({ online: false })], '2026-09-07T10:30:00Z'),
  currentOpportunities: [],
  now: '2026-09-07T10:30:01Z'
});
assert.equal(migratedAvailabilityBaseline.report.meta.availabilityBaselineReset, true);
assert.equal(migratedAvailabilityBaseline.report.meta.countsByType.OUT_OF_STOCK, 0,
  'the first availability-aware run must repair legacy state without emitting synthetic stock events');
assert.equal(migratedAvailabilityBaseline.state.availabilityAware, true);
assert.equal(migratedAvailabilityBaseline.state.products['Switch|zelda'].online, false);

const migratedRestock = buildCexCatalogEvents({
  statePayload: migratedAvailabilityBaseline.state,
  currentCatalog: catalog([game({ online: true })], '2026-09-07T10:45:00Z'),
  currentOpportunities: [opportunity()],
  now: '2026-09-07T10:45:01Z'
});
assert.equal(migratedRestock.report.meta.countsByType.RESTOCK, 1,
  'after the baseline reset, genuine stock transitions must be observable again');

const unchanged = buildCexCatalogEvents({
  statePayload: bootstrap.state,
  currentCatalog: catalog([game()], '2026-09-07T11:00:00Z'),
  currentOpportunities: [opportunity()],
  now: '2026-09-07T11:00:01Z'
});
assert.equal(unchanged.report.meta.eventCount, 0);
assert.equal(unchanged.state.products['Switch|zelda'].stateChangedAt,
  bootstrap.state.products['Switch|zelda'].stateChangedAt,
  'unchanged products should not churn state timestamps every scan');

const withNew = buildCexCatalogEvents({
  statePayload: unchanged.state,
  currentCatalog: catalog([
    game(),
    game({ platform: 'PS2', boxId: 'new-game', boxName: 'New Game', sellPrice: 10, cashPrice: 2, exchangePrice: 3 })
  ], '2026-09-07T12:00:00Z'),
  currentOpportunities: [
    opportunity(),
    opportunity({ platform: 'PS2', boxId: 'new-game', boxName: 'New Game', sellPrice: 10, verdict: 'WATCH', gapEur: 12, discountPct: 40 })
  ],
  now: '2026-09-07T12:00:01Z'
});
assert.equal(withNew.report.meta.countsByType.NEW_ONLINE, 1);
assert.equal(withNew.report.dealAlerts.length, 1);
assert.equal(withNew.report.dealAlerts[0].key, 'PS2|new-game');
assert.deepEqual(withNew.report.dealAlerts[0].reasons, [T.NEW_ONLINE]);
assert.equal(withNew.report.dealAlerts[0].freshnessState, 'live-confirmed');

const removed = buildCexCatalogEvents({
  statePayload: withNew.state,
  currentCatalog: catalog([
    game(),
    game({ platform: 'PS2', boxId: 'new-game', boxName: 'New Game', sellPrice: 10, cashPrice: 2, exchangePrice: 3, online: false })
  ], '2026-09-07T13:00:00Z'),
  currentOpportunities: [opportunity()],
  now: '2026-09-07T13:00:01Z'
});
assert.equal(removed.report.meta.countsByType.OUT_OF_STOCK, 1);
assert.equal(removed.state.products['PS2|new-game'].online, false);
assert.equal(removed.state.products['PS2|new-game'].stateChangedAt, '2026-09-07T13:00:01.000Z');
assert.equal(removed.state.products['PS2|new-game'].lastOfflineAt, '2026-09-07T13:00:01.000Z');
assert.equal(removed.report.dealAlerts.length, 0, 'out-of-stock is reportable but never a deal alert');

const restocked = buildCexCatalogEvents({
  statePayload: removed.state,
  currentCatalog: catalog([
    game({ sellPrice: 38, cashPrice: 26, exchangePrice: 35 }),
    game({ platform: 'PS2', boxId: 'new-game', boxName: 'New Game', sellPrice: 8, cashPrice: 2, exchangePrice: 3 })
  ], '2026-09-07T14:00:00Z'),
  currentOpportunities: [opportunity({ sellPrice: 38, gapEur: 37, discountPct: 62 })],
  now: '2026-09-07T14:00:01Z'
});
assert.equal(restocked.report.meta.countsByType.RESTOCK, 1);
assert.equal(restocked.report.meta.countsByType.SELL_PRICE_DROP, 1);
assert.equal(restocked.report.meta.countsByType.CASH_PRICE_INCREASE, 1);
assert.equal(restocked.report.meta.countsByType.VOUCHER_PRICE_INCREASE, 1);
const zeldaEvents = restocked.report.events.filter((event) => event.key === 'Switch|zelda');
assert.deepEqual(new Set(zeldaEvents.map((event) => event.type)),
  new Set([T.SELL_PRICE_DROP, T.CASH_PRICE_INCREASE, T.VOUCHER_PRICE_INCREASE]));
assert.equal(restocked.report.events.some((event) => event.type === 'PRICE_DROP'), false,
  'generic marketplace price-drop type must never overwrite the CeX event taxonomy');
assert.equal(zeldaEvents.find((event) => event.type === T.SELL_PRICE_DROP).dropAmount, 12);
assert.equal(zeldaEvents.find((event) => event.type === T.CASH_PRICE_INCREASE).increaseAmount, 6);
assert.equal(restocked.report.dealAlerts.length, 1,
  'only current BUY/WATCH products get deal alerts; an unmatched restock remains an event only');
assert.deepEqual(restocked.report.dealAlerts[0].reasons, [T.SELL_PRICE_DROP]);

const noDuplicate = buildCexCatalogEvents({
  statePayload: restocked.state,
  currentCatalog: catalog([
    game({ sellPrice: 38, cashPrice: 26, exchangePrice: 35 }),
    game({ platform: 'PS2', boxId: 'new-game', boxName: 'New Game', sellPrice: 8, cashPrice: 2, exchangePrice: 3 })
  ], '2026-09-07T15:00:00Z'),
  currentOpportunities: [opportunity({ sellPrice: 38, gapEur: 37, discountPct: 62 })],
  now: '2026-09-07T15:00:01Z'
});
assert.equal(noDuplicate.report.meta.eventCount, 0, 'unchanged stock/economics must not re-alert on every scan');
assert.equal(noDuplicate.report.dealAlerts.length, 0);

console.log('CeX live catalog event state and dedupe tests passed.');
