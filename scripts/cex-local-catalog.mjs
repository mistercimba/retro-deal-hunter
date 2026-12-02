import fs from 'node:fs/promises';
import path from 'node:path';

import { cexCategoryProductKind, hardwareModelIdentity, normalize, PRODUCT_KINDS } from './cex-match.mjs';
import { cexVariantSignals } from './cex-variant-signals.mjs';

export const CEX_PT_LOCAL_CATALOG_VERSION = 1;
export const CEX_PT_LOCAL_CATALOG_SOURCE = 'cex-pt-live-catalog';
export const DEFAULT_CEX_PT_LOCAL_CATALOG_PATH = path.resolve('data/reference/cex-pt-catalog.json');

const finiteMoney = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(Number(value).toFixed(2))
  : null;

const uniqueStrings = (values) => [...new Set((Array.isArray(values) ? values : [])
  .map((value) => String(value ?? '').trim())
  .filter(Boolean))].sort((a, b) => a.localeCompare(b));

const productKey = (game) => `${game.platform}|${game.boxId}`;

function validIso(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function sameArray(left, right) {
  return JSON.stringify(left ?? []) === JSON.stringify(right ?? []);
}

function normalizeGame(item) {
  const boxId = String(item?.boxId ?? '').trim();
  const boxName = String(item?.boxName ?? '').trim();
  const platform = String(item?.platform ?? '').trim();
  const categoryName = String(item?.categoryName ?? '').trim() || null;
  const sellPrice = finiteMoney(item?.sellPrice);

  if (!boxId || !boxName || !platform) {
    throw new Error(`Invalid CeX catalog identity: ${platform || '(platform?)'} / ${boxId || '(boxId?)'} / ${boxName || '(boxName?)'}`);
  }
  if (sellPrice === null || sellPrice <= 0) {
    throw new Error(`Invalid CeX sell price for ${platform} / ${boxName}: ${item?.sellPrice ?? '(missing)'}`);
  }

  const productKind = cexCategoryProductKind(categoryName);
  const hardwareModel = productKind === PRODUCT_KINDS.HARDWARE
    ? hardwareModelIdentity(boxName, platform)
    : null;

  return {
    boxId,
    boxName,
    normalizedTitle: normalize(boxName),
    platform,
    categoryName,
    productKind,
    variantSignals: cexVariantSignals({ boxName, productKind, hardwareModel }),
    sellPrice,
    cashPrice: finiteMoney(item?.cashPrice),
    exchangePrice: finiteMoney(item?.exchangePrice),
    online: item?.online === true,
    inStore: item?.inStore === true,
    availability: uniqueStrings(item?.availability),
    stores: uniqueStrings(item?.stores),
    cexUrl: String(item?.cexUrl ?? '').trim() || `https://pt.webuy.com/product-detail?id=${encodeURIComponent(boxId)}`
  };
}

function mapByKey(catalog) {
  return new Map((Array.isArray(catalog?.games) ? catalog.games : []).map((game) => [productKey(game), game]));
}

export function diffCexPtLocalCatalog(previousCatalog, currentCatalog) {
  const previous = mapByKey(previousCatalog);
  const current = mapByKey(currentCatalog);
  const addedOnlineKeys = [];
  const removedOnlineKeys = [];
  const sellPriceChangedKeys = [];
  const cashPriceChangedKeys = [];
  const voucherPriceChangedKeys = [];
  const availabilityChangedKeys = [];
  const changedProducts = new Set();

  for (const [key, game] of current) {
    const before = previous.get(key);
    if (!before) {
      if (game.online === true) addedOnlineKeys.push(key);
      changedProducts.add(key);
      continue;
    }
    if (before.online !== true && game.online === true) {
      addedOnlineKeys.push(key);
      changedProducts.add(key);
    }
    if (before.online === true && game.online !== true) {
      removedOnlineKeys.push(key);
      changedProducts.add(key);
    }
    if (finiteMoney(before.sellPrice) !== finiteMoney(game.sellPrice)) {
      sellPriceChangedKeys.push(key);
      changedProducts.add(key);
    }
    if (finiteMoney(before.cashPrice) !== finiteMoney(game.cashPrice)) {
      cashPriceChangedKeys.push(key);
      changedProducts.add(key);
    }
    if (finiteMoney(before.exchangePrice) !== finiteMoney(game.exchangePrice)) {
      voucherPriceChangedKeys.push(key);
      changedProducts.add(key);
    }
    if (!sameArray(uniqueStrings(before.availability), game.availability)
      || !sameArray(uniqueStrings(before.stores), game.stores)) {
      availabilityChangedKeys.push(key);
      changedProducts.add(key);
    }
  }

  for (const [key, game] of previous) {
    if (!current.has(key)) {
      if (game.online === true) removedOnlineKeys.push(key);
      changedProducts.add(key);
    }
  }

  for (const list of [
    addedOnlineKeys, removedOnlineKeys, sellPriceChangedKeys, cashPriceChangedKeys,
    voucherPriceChangedKeys, availabilityChangedKeys
  ]) list.sort((a, b) => a.localeCompare(b));

  return {
    previousGeneratedAt: validIso(previousCatalog?.generatedAt) ? previousCatalog.generatedAt : null,
    addedOnlineCount: addedOnlineKeys.length,
    removedOnlineCount: removedOnlineKeys.length,
    sellPriceChangedCount: sellPriceChangedKeys.length,
    cashPriceChangedCount: cashPriceChangedKeys.length,
    voucherPriceChangedCount: voucherPriceChangedKeys.length,
    availabilityChangedCount: availabilityChangedKeys.length,
    changedProductCount: changedProducts.size,
    addedOnlineKeys,
    removedOnlineKeys,
    sellPriceChangedKeys,
    cashPriceChangedKeys,
    voucherPriceChangedKeys,
    availabilityChangedKeys
  };
}

export function buildCexPtLocalCatalog({
  generatedAt,
  searchIndex,
  categorySource,
  pagesFetched,
  categoryStats = [],
  items = []
}, { previousCatalog = null } = {}) {
  if (!validIso(generatedAt)) throw new Error('CeX local catalog generatedAt must be a valid ISO timestamp.');
  if (!String(searchIndex ?? '').trim()) throw new Error('CeX local catalog searchIndex is required.');
  if (!Array.isArray(items)) throw new Error('CeX local catalog items must be an array.');

  const seen = new Set();
  const games = [];
  for (const item of items) {
    const game = normalizeGame(item);
    const key = productKey(game);
    if (seen.has(key)) throw new Error(`Duplicate CeX local catalog product ${key}.`);
    seen.add(key);
    games.push(game);
  }

  games.sort((a, b) => a.platform.localeCompare(b.platform)
    || a.normalizedTitle.localeCompare(b.normalizedTitle)
    || a.boxId.localeCompare(b.boxId));

  const sortedCategoryStats = [...(Array.isArray(categoryStats) ? categoryStats : [])]
    .map((row) => ({ ...row }))
    .sort((a, b) => String(a.platform ?? '').localeCompare(String(b.platform ?? ''))
      || String(a.categoryFriendlyName ?? '').localeCompare(String(b.categoryFriendlyName ?? '')));

  const base = {
    version: CEX_PT_LOCAL_CATALOG_VERSION,
    generatedAt,
    source: CEX_PT_LOCAL_CATALOG_SOURCE,
    searchIndex: String(searchIndex).trim(),
    categorySource: String(categorySource ?? '').trim() || null,
    pagesFetched: Number.isFinite(Number(pagesFetched)) ? Number(pagesFetched) : null,
    gameCount: games.length,
    categoryStats: sortedCategoryStats,
    games
  };

  return {
    ...base,
    changes: diffCexPtLocalCatalog(previousCatalog, base)
  };
}

export function createCexPtLocalCatalogIndex(catalog) {
  if (catalog?.version !== CEX_PT_LOCAL_CATALOG_VERSION || !Array.isArray(catalog?.games)) {
    throw new Error('Unsupported or invalid CeX Portugal local catalog.');
  }
  const byPlatform = new Map();
  const byBoxId = new Map();
  for (const game of catalog.games) {
    if (!byPlatform.has(game.platform)) byPlatform.set(game.platform, []);
    byPlatform.get(game.platform).push(game);
    byBoxId.set(game.boxId, game);
  }
  return {
    source: catalog.source ?? null,
    generatedAt: catalog.generatedAt ?? null,
    gameCount: catalog.games.length,
    games: catalog.games,
    byPlatform,
    byBoxId
  };
}

export async function loadCexPtLocalCatalog(filePath = DEFAULT_CEX_PT_LOCAL_CATALOG_PATH) {
  const payload = JSON.parse(await fs.readFile(filePath, 'utf8'));
  return createCexPtLocalCatalogIndex(payload);
}
