import { detectMeaningfulPriceDrop } from './marketplace-price-drop.mjs';

export const CEX_CATALOG_EVENT_STATE_VERSION = 2;
export const CEX_CATALOG_EVENT_TYPES = Object.freeze({
  NEW_ONLINE: 'NEW_ONLINE',
  RESTOCK: 'RESTOCK',
  OUT_OF_STOCK: 'OUT_OF_STOCK',
  SELL_PRICE_DROP: 'SELL_PRICE_DROP',
  CASH_PRICE_INCREASE: 'CASH_PRICE_INCREASE',
  VOUCHER_PRICE_INCREASE: 'VOUCHER_PRICE_INCREASE'
});

const money = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(Number(value).toFixed(2))
  : null;
const iso = (value, fallback = null) => Number.isFinite(Date.parse(value ?? ''))
  ? new Date(value).toISOString()
  : fallback;
const clean = (value) => String(value ?? '').trim();
const productKey = (game) => `${clean(game?.platform)}|${clean(game?.boxId)}`;

function percentIncrease(previous, current) {
  if (!(previous > 0) || !(current > previous)) return null;
  return ((current - previous) / previous) * 100;
}

export function detectMeaningfulPriceIncrease({
  previousPrice,
  currentPrice,
  minIncreaseAmount = 5,
  minIncreasePercent = 20
} = {}) {
  const previous = money(previousPrice);
  const current = money(currentPrice);
  if (previous === null || current === null || current <= previous) return null;
  const increaseAmount = Number((current - previous).toFixed(2));
  const increasePercent = percentIncrease(previous, current);
  if (increaseAmount + Number.EPSILON < Math.max(Number(minIncreaseAmount) || 0, 0)
      || increasePercent + Number.EPSILON < Math.max(Number(minIncreasePercent) || 0, 0)) return null;
  return {
    previousPrice: previous,
    currentPrice: current,
    increaseAmount,
    increasePercent: Number(increasePercent.toFixed(1))
  };
}

function normalizeRecord(raw = {}) {
  const platform = clean(raw.platform);
  const boxId = clean(raw.boxId);
  if (!platform || !boxId) return null;
  return {
    platform,
    boxId,
    boxName: clean(raw.boxName) || null,
    cexUrl: clean(raw.cexUrl) || null,
    online: raw.online !== false,
    sellPrice: money(raw.sellPrice),
    cashPrice: money(raw.cashPrice),
    exchangePrice: money(raw.exchangePrice),
    firstSeenAt: iso(raw.firstSeenAt),
    stateChangedAt: iso(raw.stateChangedAt),
    economicChangedAt: iso(raw.economicChangedAt),
    lastOfflineAt: iso(raw.lastOfflineAt)
  };
}

export function normalizeCexCatalogEventState(payload = {}) {
  const products = payload?.products && typeof payload.products === 'object' && !Array.isArray(payload.products)
    ? payload.products
    : {};
  return {
    version: CEX_CATALOG_EVENT_STATE_VERSION,
    initialized: payload?.initialized === true,
    availabilityAware: payload?.version === CEX_CATALOG_EVENT_STATE_VERSION && payload?.availabilityAware === true,
    bootstrappedAt: iso(payload?.bootstrappedAt),
    updatedAt: iso(payload?.updatedAt),
    products: Object.fromEntries(Object.entries(products).flatMap(([key, raw]) => {
      const record = normalizeRecord(raw);
      return record ? [[key, record]] : [];
    }))
  };
}

function currentRecord(game, previous, nowIso) {
  const online = game?.online === true;
  const stateChanged = previous ? previous.online !== online : false;
  return {
    platform: clean(game.platform),
    boxId: clean(game.boxId),
    boxName: clean(game.boxName) || previous?.boxName || null,
    cexUrl: clean(game.cexUrl) || previous?.cexUrl || null,
    online,
    sellPrice: money(game.sellPrice),
    cashPrice: money(game.cashPrice),
    exchangePrice: money(game.exchangePrice),
    firstSeenAt: previous?.firstSeenAt ?? nowIso,
    stateChangedAt: stateChanged ? nowIso : previous?.stateChangedAt ?? nowIso,
    economicChangedAt: previous?.economicChangedAt ?? null,
    lastOfflineAt: !online && previous?.online !== false ? nowIso : previous?.lastOfflineAt ?? (!online ? nowIso : null)
  };
}

function eventBase(type, key, before, after, nowIso) {
  return {
    type,
    key,
    at: nowIso,
    freshnessState: 'live-confirmed',
    platform: after?.platform ?? before?.platform ?? null,
    boxId: after?.boxId ?? before?.boxId ?? null,
    boxName: after?.boxName ?? before?.boxName ?? null,
    cexUrl: after?.cexUrl ?? before?.cexUrl ?? null
  };
}

function economicEvents(key, before, after, nowIso) {
  const events = [];
  const sellDrop = detectMeaningfulPriceDrop({
    previousPrice: before?.sellPrice,
    currentPrice: after?.sellPrice
  });
  if (sellDrop) events.push({
    ...sellDrop,
    ...eventBase(CEX_CATALOG_EVENT_TYPES.SELL_PRICE_DROP, key, before, after, nowIso)
  });

  const cashIncrease = detectMeaningfulPriceIncrease({
    previousPrice: before?.cashPrice,
    currentPrice: after?.cashPrice
  });
  if (cashIncrease) events.push({
    ...eventBase(CEX_CATALOG_EVENT_TYPES.CASH_PRICE_INCREASE, key, before, after, nowIso),
    ...cashIncrease
  });

  const voucherIncrease = detectMeaningfulPriceIncrease({
    previousPrice: before?.exchangePrice,
    currentPrice: after?.exchangePrice
  });
  if (voucherIncrease) events.push({
    ...eventBase(CEX_CATALOG_EVENT_TYPES.VOUCHER_PRICE_INCREASE, key, before, after, nowIso),
    ...voucherIncrease
  });
  return events;
}

function opportunityMap(opportunities = []) {
  return new Map((Array.isArray(opportunities) ? opportunities : [])
    .filter((item) => item?.platform && item?.boxId)
    .map((item) => [productKey(item), item]));
}

function dealAlertReasons(events) {
  const eligible = new Set([
    CEX_CATALOG_EVENT_TYPES.NEW_ONLINE,
    CEX_CATALOG_EVENT_TYPES.RESTOCK,
    CEX_CATALOG_EVENT_TYPES.SELL_PRICE_DROP
  ]);
  return events.filter((event) => eligible.has(event.type)).map((event) => event.type);
}

export function buildCexCatalogEvents({
  statePayload = {},
  currentCatalog = {},
  currentOpportunities = [],
  now = new Date().toISOString()
} = {}) {
  const previousState = normalizeCexCatalogEventState(statePayload);
  const nowIso = iso(now, new Date().toISOString());
  const currentGames = Array.isArray(currentCatalog?.games) ? currentCatalog.games : [];
  const initializedBefore = previousState.initialized;
  const availabilityBaselineReady = previousState.availabilityAware === true;
  const products = { ...previousState.products };
  const currentKeys = new Set();
  const events = [];

  for (const game of currentGames) {
    const key = productKey(game);
    if (!key || key === '|') continue;
    currentKeys.add(key);
    const before = products[key] ?? null;
    const after = currentRecord(game, before, nowIso);

    if (initializedBefore) {
      if (availabilityBaselineReady) {
        if (!before && after.online) {
          events.push(eventBase(CEX_CATALOG_EVENT_TYPES.NEW_ONLINE, key, null, after, nowIso));
        } else if (before?.online === false && after.online) {
          events.push(eventBase(CEX_CATALOG_EVENT_TYPES.RESTOCK, key, before, after, nowIso));
        } else if (before?.online === true && !after.online) {
          events.push(eventBase(CEX_CATALOG_EVENT_TYPES.OUT_OF_STOCK, key, before, after, nowIso));
        }
      }
      if (before) events.push(...economicEvents(key, before, after, nowIso));
    }

    const changedEconomics = before && (
      before.sellPrice !== after.sellPrice
      || before.cashPrice !== after.cashPrice
      || before.exchangePrice !== after.exchangePrice
    );
    if (changedEconomics) after.economicChangedAt = nowIso;
    products[key] = after;
  }

  if (initializedBefore && availabilityBaselineReady) {
    for (const [key, before] of Object.entries(previousState.products)) {
      if (!before.online || currentKeys.has(key)) continue;
      const after = {
        ...before,
        online: false,
        stateChangedAt: nowIso,
        lastOfflineAt: nowIso
      };
      products[key] = after;
      events.push(eventBase(CEX_CATALOG_EVENT_TYPES.OUT_OF_STOCK, key, before, after, nowIso));
    }
  }

  events.sort((a, b) => a.key.localeCompare(b.key) || a.type.localeCompare(b.type));
  const byProduct = new Map();
  for (const event of events) {
    if (!byProduct.has(event.key)) byProduct.set(event.key, []);
    byProduct.get(event.key).push(event);
  }

  const opportunities = opportunityMap(currentOpportunities);
  const dealAlerts = [];
  for (const [key, productEvents] of byProduct) {
    const opportunity = opportunities.get(key);
    if (!opportunity || !['BUY', 'WATCH'].includes(String(opportunity.verdict ?? '').toUpperCase())) continue;
    const reasons = dealAlertReasons(productEvents);
    if (!reasons.length) continue;
    dealAlerts.push({
      key,
      platform: opportunity.platform,
      boxId: opportunity.boxId,
      boxName: opportunity.boxName,
      cexUrl: opportunity.cexUrl ?? productEvents[0]?.cexUrl ?? null,
      verdict: String(opportunity.verdict).toUpperCase(),
      sellPrice: money(opportunity.sellPrice),
      gapEur: money(opportunity.gapEur),
      discountPct: Number.isFinite(Number(opportunity.discountPct)) ? Number(opportunity.discountPct) : null,
      reasons,
      freshnessState: 'live-confirmed',
      at: nowIso
    });
  }
  dealAlerts.sort((a, b) => ({ BUY: 2, WATCH: 1 }[b.verdict] - ({ BUY: 2, WATCH: 1 }[a.verdict] || 0))
    || Number(b.gapEur ?? -Infinity) - Number(a.gapEur ?? -Infinity)
    || a.key.localeCompare(b.key));

  const state = {
    version: CEX_CATALOG_EVENT_STATE_VERSION,
    initialized: true,
    availabilityAware: true,
    bootstrappedAt: previousState.bootstrappedAt ?? nowIso,
    updatedAt: nowIso,
    products
  };

  return {
    state,
    report: {
      version: 1,
      meta: {
        generatedAt: nowIso,
        catalogGeneratedAt: iso(currentCatalog?.generatedAt),
        freshnessState: 'live-confirmed',
        bootstrap: !initializedBefore,
        availabilityBaselineReset: initializedBefore && !availabilityBaselineReady,
        currentOnlineCount: currentGames.filter((game) => game?.online === true).length,
        trackedProductCount: Object.keys(products).length,
        eventCount: events.length,
        dealAlertCount: dealAlerts.length,
        countsByType: Object.fromEntries(Object.values(CEX_CATALOG_EVENT_TYPES)
          .map((type) => [type, events.filter((event) => event.type === type).length]))
      },
      dealAlerts,
      events
    }
  };
}
