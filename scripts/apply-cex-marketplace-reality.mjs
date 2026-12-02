import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import {
  MARKETPLACE_REALITY_POLICY_VERSION,
  applyMarketplaceRealityCheck,
  collectCurrentMarketplaceListings
} from './marketplace-reality-check.mjs';

const DATA = path.resolve(process.env.RETRO_DATA_DIR || 'data');
const SCOUT_JSON = path.join(DATA, 'cex-value-scout.json');
const SCOUT_MD = path.join(DATA, 'cex-value-scout.md');
const VINTED_SNAPSHOT = path.join(DATA, 'candidates.json');
const VINTED_FRESH_DELTA = path.join(DATA, 'fresh-delta-vinted.json');
const OLX_SNAPSHOT = path.join(DATA, 'olx-candidates.json');
const OLX_FRESH_DELTA = path.join(DATA, 'fresh-delta-olx.json');
const MAX_SNAPSHOT_AGE_MS = 36 * 60 * 60 * 1000;

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error?.code === 'ENOENT') return fallback; throw error; }
}

function snapshotIsFresh(snapshot, now = Date.now()) {
  const generatedAt = Date.parse(snapshot?.meta?.generatedAt ?? snapshot?.generatedAt ?? '');
  return Number.isFinite(generatedAt) && generatedAt <= now + (15 * 60 * 1000)
    && now - generatedAt <= MAX_SNAPSHOT_AGE_MS;
}

function euro(value) {
  return Number.isFinite(Number(value)) ? `${Number(value).toFixed(2).replace('.', ',')} €` : '—';
}

function md(value) {
  return String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function tableRow(item) {
  return `| ${md(item.boxName)} | ${item.platform} | ${item.verdict} | ${euro(item.sellPrice)} | ${euro(item.looseEur)} | ${euro(item.cibEur)} | ${euro(item.marketplaceMedian)} | ${item.activeComparableCount ?? 0} | ${euro(item.gapEur)} | ${Number.isFinite(item.discountPct) ? `${item.discountPct.toFixed(1)}%` : '—'} | [CeX](${item.cexUrl})${item.pricecharting?.url ? ` · [PriceCharting](${item.pricecharting.url})` : ''} |`;
}

function alternativeRow(item) {
  const listingLink = item.url ? `[${md(item.title)}](${item.url})` : md(item.title);
  return `| ${md(item.cexTarget)} | ${item.platform} | ${euro(item.cexPrice)} | ${md(item.source)} | ${euro(item.price)} | ${listingLink} |`;
}

function renderMarkdown(payload) {
  const reality = payload.meta.marketplaceRealityCheck ?? {};
  const lines = [
    '# CeX Portugal vs PriceCharting value scout', '',
    `Generated: ${payload.meta.generatedAt}`,
    `CeX category source: ${payload.meta.cexCategorySource}`,
    `CeX fetch completeness: ${payload.meta.cexUniqueHits ?? payload.meta.cexFetchedHits}/${payload.meta.cexExpectedHits ?? '—'} (${payload.meta.cexCatalogComplete ? 'complete' : 'incomplete'})`,
    `CeX online-stock games: ${payload.meta.cexInStockCount}`,
    `CeX local catalog: ${payload.meta.cexLocalCatalogStatus}`,
    `CeX local catalog changes: +${payload.meta.cexLocalCatalogChanges?.addedOnlineCount ?? 0} / -${payload.meta.cexLocalCatalogChanges?.removedOnlineCount ?? 0} / ${payload.meta.cexLocalCatalogChanges?.changedProductCount ?? 0} changed products`,
    'PriceCharting source: local PAL catalog',
    `PriceCharting local matches: ${payload.meta.pricechartingLocalMatchCount}`,
    `PriceCharting local misses: ${payload.meta.pricechartingLocalMissCount}`,
    `PriceCharting HTTP requests: ${payload.meta.pricechartingHttpRequests}`,
    `Marketplace reality policy: ${reality.policyVersion ?? '—'}`,
    `Marketplace current observations: ${reality.observationCount ?? 0}`,
    `Marketplace suppressed CeX opportunities: ${reality.suppressedCount ?? 0}`,
    `Marketplace suppressed for missing comparable coverage: ${reality.suppressedNoComparableCount ?? 0}`,
    `Marketplace suppressed because a cheaper Vinted/OLX alternative exists: ${reality.suppressedCheaperMarketplaceCount ?? 0}`,
    `Marketplace HTTP requests: ${reality.httpRequests ?? 0}`,
    `BUY: ${payload.meta.buyCount} | WATCH: ${payload.meta.watchCount}`,
    `USD→EUR: ${payload.meta.fxUsdEur ?? '—'}`, '',
    '> PriceCharting is only a theoretical PAL reference. A CeX BUY/WATCH is actionable only after at least one current exact, variant-safe Vinted/OLX comparable is validated. Zero comparables fail closed, and any cheaper comparable suppresses the CeX opportunity.', ''
  ];

  if (payload.alerts.length) {
    lines.push(
      '## New / improved BUY alerts', '',
      '| Game | Platform | Verdict | CeX | PC loose | PC CIB | Market median | Comps | Gap | Discount | Links |',
      '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|'
    );
    for (const item of payload.alerts) lines.push(tableRow(item));
    lines.push('');
  }

  if (payload.opportunities.length) {
    lines.push(
      '## Current BUY / WATCH opportunities', '',
      '| Game | Platform | Verdict | CeX | PC loose | PC CIB | Market median | Comps | Gap | Discount | Links |',
      '|---|---|---|---:|---:|---:|---:|---:|---:|---:|---|'
    );
    for (const item of payload.opportunities) lines.push(tableRow(item));
    lines.push('');
  }

  if (payload.marketplaceAlternatives?.length) {
    lines.push(
      '## Cheaper marketplace alternatives to suppressed CeX candidates', '',
      '| CeX target | Platform | CeX | Source | Marketplace price | Listing |',
      '|---|---|---:|---|---:|---|'
    );
    for (const item of payload.marketplaceAlternatives) lines.push(alternativeRow(item));
    lines.push('');
  }

  if (payload.errors?.cex?.length) {
    lines.push('## CeX errors', '');
    for (const error of payload.errors.cex) {
      lines.push(`- ${md(error.categoryFriendlyName)} page ${error.page}: ${md(error.error)}`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

const payload = await readJson(SCOUT_JSON, null);
if (!payload?.meta || !Array.isArray(payload.opportunities)) {
  throw new Error('CeX scout output missing or malformed; refusing marketplace reality post-processing');
}

const now = Date.now();
const rawVinted = await readJson(VINTED_SNAPSHOT, null);
const rawVintedFresh = await readJson(VINTED_FRESH_DELTA, null);
const rawOlx = await readJson(OLX_SNAPSHOT, null);
const rawOlxFresh = await readJson(OLX_FRESH_DELTA, null);
const vintedSnapshots = [rawVinted, rawVintedFresh].filter((snapshot) => snapshotIsFresh(snapshot, now));
const olxSnapshots = [rawOlx, rawOlxFresh].filter((snapshot) => snapshotIsFresh(snapshot, now));
const vinted = { items: vintedSnapshots.flatMap((snapshot) => Array.isArray(snapshot?.items) ? snapshot.items : []) };
const olx = { items: olxSnapshots.flatMap((snapshot) => Array.isArray(snapshot?.items) ? snapshot.items : []) };
const marketplaceListings = collectCurrentMarketplaceListings({ vinted, olx });

function apply(item) {
  return applyMarketplaceRealityCheck(item, marketplaceListings);
}

const checkedOpportunities = payload.opportunities.map((item) => apply(item));
const updatedByKey = new Map(checkedOpportunities.map((item) => [`${item.platform}|${item.boxId}`, item]));
const suppressedOpportunities = checkedOpportunities.filter((item) => !item.marketplaceActionable);
const opportunities = checkedOpportunities.filter((item) => item.marketplaceActionable);
const alerts = (payload.alerts ?? [])
  .map((item) => updatedByKey.get(`${item.platform}|${item.boxId}`) ?? apply(item))
  .filter((item) => item.marketplaceActionable && item.verdict === 'BUY');
const topDiscrepancies = (payload.topDiscrepancies ?? []).map((item) => (
  updatedByKey.get(`${item.platform}|${item.boxId}`) ?? apply(item)
));

const marketplaceAlternatives = [];
const alternativeKeys = new Set();
for (const item of suppressedOpportunities) {
  for (const alternative of item.cheaperComparableListings ?? []) {
    const key = `${item.platform}|${item.boxId}|${alternative.source}:${alternative.id ?? alternative.url ?? alternative.title}`;
    if (alternativeKeys.has(key)) continue;
    alternativeKeys.add(key);
    marketplaceAlternatives.push({
      cexBoxId: item.boxId,
      cexTarget: item.boxName,
      platform: item.platform,
      cexPrice: item.sellPrice,
      ...alternative
    });
  }
}
marketplaceAlternatives.sort((a, b) => (a.price - b.price) || String(a.cexTarget).localeCompare(String(b.cexTarget)));

const output = {
  ...payload,
  meta: {
    ...payload.meta,
    buyCount: opportunities.filter((item) => item.verdict === 'BUY').length,
    watchCount: opportunities.filter((item) => item.verdict === 'WATCH').length,
    alertCount: alerts.length,
    marketplaceRealityCheck: {
      policyVersion: MARKETPLACE_REALITY_POLICY_VERSION,
      observationCount: marketplaceListings.length,
      suppressionCount: suppressedOpportunities.length,
      suppressedCount: suppressedOpportunities.length,
      suppressedNoComparableCount: suppressedOpportunities.filter((item) => item.marketplaceCoverageStatus === 'insufficient').length,
      suppressedCheaperMarketplaceCount: suppressedOpportunities.filter((item) => item.marketplaceCoverageStatus === 'undercut').length,
      downgradeCount: 0,
      httpRequests: 0,
      maxSnapshotAgeHours: MAX_SNAPSHOT_AGE_MS / (60 * 60 * 1000),
      vintedSnapshotGeneratedAt: vintedSnapshots.map((snapshot) => snapshot?.meta?.generatedAt ?? snapshot?.generatedAt ?? null).filter(Boolean),
      olxSnapshotGeneratedAt: olxSnapshots.map((snapshot) => snapshot?.meta?.generatedAt ?? snapshot?.generatedAt ?? null).filter(Boolean),
      vintedSnapshotUsable: vintedSnapshots.length > 0,
      olxSnapshotUsable: olxSnapshots.length > 0
    }
  },
  alerts,
  opportunities,
  suppressedOpportunities,
  marketplaceAlternatives,
  topDiscrepancies
};

await Promise.all([
  atomicWriteJson(SCOUT_JSON, output),
  atomicWriteText(SCOUT_MD, renderMarkdown(output))
]);

console.log(
  `Marketplace reality ${MARKETPLACE_REALITY_POLICY_VERSION}: ${marketplaceListings.length} current observations, `
  + `${suppressedOpportunities.length} CeX opportunity suppression(s), `
  + `${marketplaceAlternatives.length} cheaper marketplace alternative(s), 0 HTTP requests.`
);
