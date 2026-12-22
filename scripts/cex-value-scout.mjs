import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import { normalizeTitle, platformConfig, referenceFor } from './pricecharting.mjs';
import { getDefaultPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import { buildCexPtLocalCatalog } from './cex-local-catalog.mjs';
import {
  resolveCexScoutLocalPricecharting,
  withLegacyCexScoutVolumes
} from './cex-value-scout-local.mjs';
import { isCexScoutGameCandidate } from './cex-value-scout-filter.mjs';
import { CEX_RATE_LIMITED, queryCexSearch } from './cex-search-client.mjs';
import {
  allowedCexGameCategories,
  fetchAllCexCategoryPages,
  isCompleteCexCatalogRefresh
} from './cex-value-scout-pagination.mjs';

const DATA = path.resolve('data');
const OUT_JSON = path.join(DATA, 'cex-value-scout.json');
const OUT_MD = path.join(DATA, 'cex-value-scout.md');
const CACHE_FILE = path.join(DATA, 'cex-value-cache.json');
const CEX_LOCAL_CATALOG_PATH = path.join(DATA, 'reference', 'cex-pt-catalog.json');
const CEX_API = process.env.CEX_SEARCH_API || 'https://search.webuy.io/1/indexes/*/queries';
const CEX_INDEX = process.env.CEX_SEARCH_INDEX || 'prod_cex_pt';
const CEX_HITS_PER_PAGE = Math.min(Math.max(Number(process.env.CEX_SCOUT_HITS_PER_PAGE || 100), 1), 1000);
const CEX_DELAY_MS = Math.max(Number(process.env.CEX_SCOUT_DELAY_MS || 0), 0);
const CEX_MIN_PRICE = Math.max(Number(process.env.CEX_SCOUT_MIN_PRICE || 1), 0);
const LOCAL_MATCHER_VERSION = 'local-pal-v1';
const num = (v) => Number.isFinite(Number(v)) ? Number(v) : null;
const euro = (v) => Number.isFinite(Number(v)) ? `${Number(v).toFixed(2).replace('.', ',')} €` : '—';
const md = (v) => String(v ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (e) { if (e?.code === 'ENOENT') return fallback; throw e; }
}

const FALLBACK = [
  'Playstation Jogos', 'Playstation1 Jogos', 'Playstation2 Jogos', 'NES Jogos', 'SNES Jogos',
  'Super Nintendo Jogos', 'Super NES Jogos', 'Nintendo 64 Jogos', 'GameCube Jogos', 'Wii Jogos', 'Wii Raridades', 'Wii U Jogos',
  'Switch Jogos', 'GameBoy Jogos', 'GameBoy Color Jogos', 'GameBoy Advance Jogos', 'GBA Jogos', 'DS Jogos',
  'Nintendo DS Jogos', '3DS Jogos', 'Nintendo 3DS Jogos'
];

async function cexQuery(obj) {
  return queryCexSearch(obj, { api: CEX_API, index: CEX_INDEX, delayMs: CEX_DELAY_MS });
}

async function categories() {
  try {
    const r = await cexQuery({
      query: '', page: 0, hitsPerPage: 0, filters: 'boxVisibilityOnWeb=1',
      facets: '["categoryFriendlyName"]', maxValuesPerFacet: 1000
    });
    const names = allowedCexGameCategories(Object.keys(r?.facets?.categoryFriendlyName ?? {}));
    if (names.length) return { names, source: 'live-facet' };
  } catch (e) {
    console.warn(`CeX facet discovery failed: ${e.message}`);
  }
  return { names: allowedCexGameCategories(FALLBACK), source: 'fallback' };
}

function stock(hit) {
  const availability = Array.isArray(hit?.availability) ? hit.availability.map(String) : [];
  const stores = Array.isArray(hit?.stores) ? hit.stores.map(String) : [];
  const lower = availability.join(' ').toLowerCase();
  return {
    availability,
    stores,
    online: lower.includes('online'),
    inStore: stores.length > 0 || lower.includes('loja')
  };
}

async function cexCatalog() {
  const discovered = await categories();
  const map = new Map();
  const stats = [];
  const errors = [];
  let pages = 0;

  for (const categoryFriendlyName of discovered.names) {
    const category = await fetchAllCexCategoryPages({
      categoryFriendlyName,
      hitsPerPage: CEX_HITS_PER_PAGE,
      queryPage: (page, partition) => {
        const filters = [
          'boxVisibilityOnWeb=1',
          Number.isFinite(partition?.lowerExclusive)
            ? `${partition.attribute}>${partition.lowerExclusive}`
            : null,
          Number.isFinite(partition?.upperInclusive)
            ? `${partition.attribute}<=${partition.upperInclusive}`
            : null
        ].filter(Boolean).join(' AND ');
        return cexQuery({
          query: '', page, hitsPerPage: CEX_HITS_PER_PAGE, filters,
          facets: '["categoryFriendlyName","availability"]',
          facetFilters: JSON.stringify([
            [`categoryFriendlyName:${categoryFriendlyName}`]
          ])
        });
      }
    });
    if (category.skipped || !category.platform || !platformConfig(category.platform)) continue;

    pages += category.pagesFetched;
    stats.push({
      categoryFriendlyName,
      platform: category.platform,
      nbHits: category.nbHits,
      fetchedHits: category.fetchedHits,
      uniqueHits: category.uniqueHits,
      duplicateHits: category.duplicateHits,
      firstPageHits: category.firstPageHits,
      pagesFetched: category.pagesFetched,
      totalRequests: category.totalRequests,
      partitionRequests: category.partitionRequests,
      partitionCount: category.partitionCount,
      maxPartitionDepth: category.maxPartitionDepth,
      partitionStrategy: category.partitionStrategy,
      observedNbHitsMin: category.observedNbHitsMin,
      observedNbHitsMax: category.observedNbHitsMax,
      complete: category.complete,
      incompleteReason: category.incompleteReason
    });
    if (category.error) {
      errors.push({
        categoryFriendlyName,
        page: category.error.page,
        reason: category.incompleteReason,
        error: category.error.message
      });
      // The refresh is already incomplete and CeX asked us to stop: no more requests this run.
      if (category.incompleteReason === CEX_RATE_LIMITED) break;
    }

    for (const hit of category.hits) {
      const sellPrice = num(hit?.sellPrice);
      const boxId = String(hit?.boxId ?? '').trim();
      const boxName = String(hit?.boxName ?? '').trim();
      if (!boxId || !boxName || !Number.isFinite(sellPrice) || sellPrice < CEX_MIN_PRICE) continue;
      const s = stock(hit);
      const game = {
        boxId,
        boxName,
        platform: category.platform,
        categoryName: hit?.categoryFriendlyName ?? hit?.categoryName ?? categoryFriendlyName,
        sellPrice,
        cashPrice: num(hit?.cashPriceCalculated ?? hit?.cashPrice),
        exchangePrice: num(hit?.exchangePriceCalculated ?? hit?.exchangePrice),
        ...s,
        cexUrl: `https://pt.webuy.com/product-detail?id=${encodeURIComponent(boxId)}`
      };
      if (!isCexScoutGameCandidate(game)) continue;
      map.set(`${category.platform}|${boxId}`, game);
    }
  }

  const items = [...map.values()];
  return {
    items,
    onlineItems: items.filter((item) => item.online === true),
    categories: discovered,
    stats,
    pages,
    errors,
    complete: isCompleteCexCatalogRefresh(stats, errors)
  };
}

async function fx(cached) {
  try {
    const r = await fetch('https://api.frankfurter.app/latest?from=USD&to=EUR', {
      signal: AbortSignal.timeout(15_000)
    });
    const j = await r.json();
    const rate = num(j?.rates?.EUR);
    if (r.ok && rate > 0) {
      return { rate, source: 'frankfurter.app', fetchedAt: new Date().toISOString() };
    }
  } catch (e) {
    console.warn(`FX failed: ${e.message}`);
  }
  return num(cached?.rate) > 0 ? cached : null;
}

const cacheKey = (g) => `${g.platform}|${g.boxId}|${normalizeTitle(g.boxName)}`;

function evaluate(game, pc, rate) {
  const comparison = referenceFor(game.platform, pc, rate, game.sellPrice);
  if (!comparison) return null;
  let verdict = comparison.verdict;
  if (verdict === 'BUY' && pc.matchConfidence !== 'high') verdict = 'WATCH';
  const risk = [];
  if (pc.matchConfidence !== 'high') risk.push('match PriceCharting MEDIUM');
  if (Number.isFinite(comparison.volumeAnnual) && comparison.volumeAnnual < 2) {
    risk.push('liquidez PriceCharting muito baixa');
  }
  if (!platformConfig(game.platform).cartridge && verdict !== 'BUY') {
    risk.push('gap depende de CIB; CeX não garante manual/completude total');
  }
  return { ...game, pricecharting: pc, fxUsdEur: rate, ...comparison, verdict, risk };
}

const rank = (a, b) => (
  { BUY: 2, WATCH: 1, PASS: 0 }[b.verdict] - { BUY: 2, WATCH: 1, PASS: 0 }[a.verdict]
) || b.gapEur - a.gapEur || b.discountPct - a.discountPct;

function alerts(current, previous) {
  const old = new Map((previous?.opportunities ?? []).map((x) => [`${x.platform}|${x.boxId}`, x]));
  return current
    .filter((x) => x.verdict === 'BUY')
    .filter((x) => {
      const p = old.get(`${x.platform}|${x.boxId}`);
      return !p
        || p.verdict !== 'BUY'
        || x.sellPrice <= Number(p.sellPrice) - 2
        || x.discountPct >= Number(p.discountPct) + 10;
    })
    .slice(0, 20);
}

function tableRow(x) {
  return `| ${md(x.boxName)} | ${x.platform} | ${euro(x.sellPrice)} | ${euro(x.looseEur)} | ${euro(x.cibEur)} | ${euro(x.gapEur)} | ${Number.isFinite(x.discountPct) ? `${x.discountPct.toFixed(1)}%` : '—'} | [CeX](${x.cexUrl})${x.pricecharting?.url ? ` · [PriceCharting](${x.pricecharting.url})` : ''} |`;
}

function markdown(payload) {
  const lines = [
    '# CeX Portugal vs PriceCharting value scout', '',
    `Generated: ${payload.meta.generatedAt}`,
    `CeX category source: ${payload.meta.cexCategorySource}`,
    `CeX fetch completeness: ${payload.meta.cexUniqueHits ?? payload.meta.cexFetchedHits}/${payload.meta.cexExpectedHits ?? '—'} (${payload.meta.cexCatalogComplete ? 'complete' : 'incomplete'})`,
    `CeX online-stock games: ${payload.meta.cexInStockCount}`,
    `CeX local catalog: ${payload.meta.cexLocalCatalogStatus}`,
    `CeX local catalog changes: +${payload.meta.cexLocalCatalogChanges?.addedOnlineCount ?? 0} / -${payload.meta.cexLocalCatalogChanges?.removedOnlineCount ?? 0} / ${payload.meta.cexLocalCatalogChanges?.changedProductCount ?? 0} changed products`,
    `PriceCharting source: local PAL catalog`,
    `PriceCharting local matches: ${payload.meta.pricechartingLocalMatchCount}`,
    `PriceCharting local misses: ${payload.meta.pricechartingLocalMissCount}`,
    `PriceCharting HTTP requests: ${payload.meta.pricechartingHttpRequests}`,
    `BUY: ${payload.meta.buyCount} | WATCH: ${payload.meta.watchCount}`,
    `USD→EUR: ${payload.meta.fxUsdEur ?? '—'}`, '',
    '> PriceCharting prices come from the local PAL snapshot. Cartridge platforms use loose. Disc/boxed platforms may be WATCH from CIB, but BUY requires the CeX price to be materially below PriceCharting loose too.', ''
  ];

  if (payload.alerts.length) {
    lines.push(
      '## New / improved BUY alerts', '',
      '| Game | Platform | CeX | PC loose | PC CIB | Gap | Discount | Links |',
      '|---|---|---:|---:|---:|---:|---:|---|'
    );
    for (const item of payload.alerts) lines.push(tableRow(item));
    lines.push('');
  }

  if (payload.opportunities.length) {
    lines.push(
      '## Current BUY / WATCH opportunities', '',
      '| Game | Platform | CeX | PC loose | PC CIB | Gap | Discount | Links |',
      '|---|---|---:|---:|---:|---:|---:|---|'
    );
    for (const item of payload.opportunities) lines.push(tableRow(item));
    lines.push('');
  }

  if (payload.errors.cex.length) {
    lines.push('## CeX errors', '');
    for (const error of payload.errors.cex) {
      lines.push(`- ${md(error.categoryFriendlyName)} page ${error.page}: ${md(error.error)}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

const previous = await readJson(OUT_JSON, { opportunities: [] });
const previousCexLocalCatalog = await readJson(CEX_LOCAL_CATALOG_PATH, null);
const cached = await readJson(CACHE_FILE, { version: 3, fx: null, items: {} });
const legacyCache = cached?.items && typeof cached.items === 'object' ? cached.items : {};
const rate = await fx(cached?.fx);
const cex = await cexCatalog();
const catalog = getDefaultPricechartingLocalCatalogIndex();
const evaluated = [];
const localMisses = [];
let localMatches = 0;
let legacyVolumeReused = 0;

for (const game of cex.onlineItems) {
  let local = resolveCexScoutLocalPricecharting(game, catalog);
  if (!local) {
    localMisses.push({ boxId: game.boxId, boxName: game.boxName, platform: game.platform });
    continue;
  }

  localMatches += 1;
  const legacyResult = legacyCache[cacheKey(game)]?.result ?? null;
  const withVolume = withLegacyCexScoutVolumes(local, legacyResult);
  if (Number.isFinite(withVolume?.looseVolumeAnnual) || Number.isFinite(withVolume?.cibVolumeAnnual)) {
    legacyVolumeReused += 1;
  }
  local = withVolume;

  if (rate?.rate) {
    const item = evaluate(game, local, rate.rate);
    if (item) evaluated.push(item);
  }
}

const generatedAt = new Date().toISOString();
const cexLocalCatalog = cex.complete
  ? buildCexPtLocalCatalog({
    generatedAt,
    searchIndex: CEX_INDEX,
    categorySource: cex.categories.source,
    pagesFetched: cex.pages,
    categoryStats: cex.stats,
    items: cex.items
  }, { previousCatalog: previousCexLocalCatalog })
  : null;
const cexLocalCatalogStatus = cexLocalCatalog
  ? 'refreshed'
  : previousCexLocalCatalog
    ? 'refresh-incomplete-kept-previous'
    : 'refresh-incomplete-no-previous';

const opportunities = evaluated.filter((x) => x.verdict !== 'PASS').sort(rank).slice(0, 100);
const newAlerts = alerts(opportunities, previous);
const payload = {
  meta: {
    generatedAt,
    cexSearchIndex: CEX_INDEX,
    cexCategorySource: cex.categories.source,
    cexCategoryCount: cex.categories.names.length,
    cexPagesFetched: cex.pages,
    cexExpectedHits: cex.stats.reduce((total, category) => total + (category.nbHits ?? 0), 0),
    cexFetchedHits: cex.stats.reduce((total, category) => total + category.fetchedHits, 0),
    cexUniqueHits: cex.stats.reduce((total, category) => total + (category.uniqueHits ?? category.fetchedHits), 0),
    cexDuplicateHits: cex.stats.reduce((total, category) => total + (category.duplicateHits ?? 0), 0),
    cexTotalRequests: cex.stats.reduce((total, category) => total + (category.totalRequests ?? category.pagesFetched), 0),
    cexPartitionRequests: cex.stats.reduce((total, category) => total + (category.partitionRequests ?? 0), 0),
    cexPartitionCount: cex.stats.reduce((total, category) => total + (category.partitionCount ?? 0), 0),
    cexPartitionedCategoryCount: cex.stats.filter((category) => category.partitionCount > 0).length,
    cexMaxPartitionDepth: cex.stats.reduce((max, category) => Math.max(max, category.maxPartitionDepth ?? 0), 0),
    cexCatalogComplete: cex.complete,
    cexConfiguredHitsPerPage: CEX_HITS_PER_PAGE,
    cexConfiguredDelayMs: CEX_DELAY_MS,
    cexConfiguredMinPrice: CEX_MIN_PRICE,
    cexInStockCount: cex.onlineItems.length,
    cexReferenceCatalogCount: cex.items.length,
    cexCategoryStats: cex.stats,
    cexLocalCatalogStatus,
    cexLocalCatalogGeneratedAt: cexLocalCatalog?.generatedAt ?? previousCexLocalCatalog?.generatedAt ?? null,
    cexLocalCatalogGameCount: cexLocalCatalog?.gameCount ?? previousCexLocalCatalog?.gameCount ?? null,
    cexLocalCatalogChanges: cexLocalCatalog?.changes ?? null,
    pricechartingLookups: cex.onlineItems.length,
    pricechartingHttpRequests: 0,
    pricechartingUsableCount: evaluated.length,
    pricechartingLocalMatchCount: localMatches,
    pricechartingLocalMissCount: localMisses.length,
    pricechartingLocalMatcherVersion: LOCAL_MATCHER_VERSION,
    pricechartingCatalogSource: catalog.source ?? null,
    pricechartingCatalogGeneratedAt: catalog.generatedAt ?? null,
    pricechartingCatalogGameCount: catalog.gameCount ?? null,
    pricechartingLegacyVolumeReuseCount: legacyVolumeReused,
    fxUsdEur: rate?.rate ?? null,
    fxSource: rate?.source ?? null,
    fxFetchedAt: rate?.fetchedAt ?? null,
    buyCount: opportunities.filter((x) => x.verdict === 'BUY').length,
    watchCount: opportunities.filter((x) => x.verdict === 'WATCH').length,
    alertCount: newAlerts.length,
    cexErrorCount: cex.errors.length,
    pricechartingErrorCount: 0
  },
  alerts: newAlerts,
  opportunities,
  topDiscrepancies: [...evaluated].sort((a, b) => b.gapEur - a.gapEur).slice(0, 100),
  localMisses: localMisses.slice(0, 500),
  errors: { cex: cex.errors, pricecharting: [] }
};

await fs.mkdir(DATA, { recursive: true });
await fs.mkdir(path.dirname(CEX_LOCAL_CATALOG_PATH), { recursive: true });
const writes = [
  atomicWriteJson(OUT_JSON, payload),
  atomicWriteText(OUT_MD, markdown(payload)),
  // Keep the historical PriceCharting item cache read-only for legacy volume hints
  // and compatibility. Only FX is refreshed; no PriceCharting cache entry is created.
  atomicWriteJson(CACHE_FILE, { version: cached?.version ?? 3, fx: rate, items: legacyCache })
];
if (cexLocalCatalog) writes.push(atomicWriteJson(CEX_LOCAL_CATALOG_PATH, cexLocalCatalog));
await Promise.all(writes);

console.log(
  `CeX value scout v3 local PAL: ${cex.onlineItems.length} online / ${cex.items.length} reference products, ${localMatches} local matches, `
  + `${localMisses.length} local misses, 0 PC HTTP, ${payload.meta.buyCount} BUY, ${payload.meta.watchCount} WATCH; `
  + `CeX local catalog ${cexLocalCatalogStatus}${cexLocalCatalog ? ` (${cexLocalCatalog.changes.changedProductCount} changed products)` : ''}.`
);
