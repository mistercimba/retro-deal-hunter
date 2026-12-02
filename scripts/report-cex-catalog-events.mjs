import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import { buildCexCatalogEvents, normalizeCexCatalogEventState } from './cex-catalog-events.mjs';

const DATA = path.resolve('data');
const CATALOG_PATH = path.join(DATA, 'reference', 'cex-pt-catalog.json');
const SCOUT_PATH = path.join(DATA, 'cex-value-scout.json');
const STATE_PATH = path.join(DATA, 'cex-event-state.json');
const OUT_JSON = path.join(DATA, 'cex-catalog-events.json');
const OUT_MD = path.join(DATA, 'cex-catalog-events.md');

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error?.code === 'ENOENT') return fallback; throw error; }
}

const euro = (value) => Number.isFinite(Number(value))
  ? `${Number(value).toFixed(2).replace('.', ',')} €`
  : '—';
const md = (value) => String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function eventSummary(event) {
  if (event.type === 'SELL_PRICE_DROP') {
    return `${euro(event.previousPrice)} → ${euro(event.currentPrice)} (-${event.dropPercent}%)`;
  }
  if (event.type === 'CASH_PRICE_INCREASE' || event.type === 'VOUCHER_PRICE_INCREASE') {
    return `${euro(event.previousPrice)} → ${euro(event.currentPrice)} (+${event.increasePercent}%)`;
  }
  return event.type;
}

function markdown(report) {
  const lines = [
    '# CeX Portugal live catalog events', '',
    `Generated: ${report.meta.generatedAt}`,
    `Status: ${report.meta.status}`,
    `Freshness: ${report.meta.freshnessState ?? '—'}`,
    `Catalog: ${report.meta.catalogGeneratedAt ?? '—'}`,
    `Bootstrap: ${report.meta.bootstrap ? 'yes' : 'no'}`,
    `Current online: ${report.meta.currentOnlineCount ?? '—'}`,
    `Tracked products: ${report.meta.trackedProductCount ?? '—'}`,
    `Events: ${report.meta.eventCount ?? 0}`,
    `Deal alerts: ${report.meta.dealAlertCount ?? 0}`, ''
  ];

  if (report.meta.skipReason) lines.push(`> Skipped state advancement: ${report.meta.skipReason}`, '');

  if (report.meta.countsByType) {
    lines.push('## Event counts', '', '| Type | Count |', '|---|---:|');
    for (const [type, count] of Object.entries(report.meta.countsByType)) lines.push(`| ${type} | ${count} |`);
    lines.push('');
  }

  if (report.dealAlerts?.length) {
    lines.push(
      '## Live-confirmed deal alerts', '',
      '| Game | Platform | Verdict | CeX | Gap | Discount | Reasons | Link |',
      '|---|---|---|---:|---:|---:|---|---|'
    );
    for (const alert of report.dealAlerts) {
      lines.push(`| ${md(alert.boxName)} | ${md(alert.platform)} | ${alert.verdict} | ${euro(alert.sellPrice)} | ${euro(alert.gapEur)} | ${Number.isFinite(alert.discountPct) ? `${alert.discountPct.toFixed(1)}%` : '—'} | ${md(alert.reasons.join(', '))} | ${alert.cexUrl ? `[CeX](${alert.cexUrl})` : '—'} |`);
    }
    lines.push('');
  }

  if (report.events?.length) {
    lines.push(
      '## Current scan events', '',
      '| Type | Game | Platform | Change | Freshness | Link |',
      '|---|---|---|---|---|---|'
    );
    for (const event of report.events) {
      lines.push(`| ${event.type} | ${md(event.boxName)} | ${md(event.platform)} | ${md(eventSummary(event))} | ${event.freshnessState} | ${event.cexUrl ? `[CeX](${event.cexUrl})` : '—'} |`);
    }
    lines.push('');
  }

  return `${lines.join('\n')}\n`;
}

const [catalog, scout, statePayload] = await Promise.all([
  readJson(CATALOG_PATH, null),
  readJson(SCOUT_PATH, null),
  readJson(STATE_PATH, {})
]);

const now = new Date().toISOString();
const catalogGeneratedAt = catalog?.generatedAt ?? null;
const scoutCatalogGeneratedAt = scout?.meta?.cexLocalCatalogGeneratedAt ?? null;
const scoutRefreshStatus = scout?.meta?.cexLocalCatalogStatus ?? null;
const validLiveSnapshot = Boolean(
  catalog
  && scout
  && scoutRefreshStatus === 'refreshed'
  && catalogGeneratedAt
  && catalogGeneratedAt === scoutCatalogGeneratedAt
);

if (!validLiveSnapshot) {
  const existing = normalizeCexCatalogEventState(statePayload);
  const skipReason = !catalog
    ? 'CeX local catalog unavailable'
    : !scout
      ? 'CeX Value Scout output unavailable'
      : scoutRefreshStatus !== 'refreshed'
        ? `CeX catalog refresh status is ${scoutRefreshStatus ?? 'unknown'}`
        : 'CeX catalog and scout generations do not match';
  const report = {
    version: 1,
    meta: {
      generatedAt: now,
      status: 'skipped',
      skipReason,
      freshnessState: 'unavailable',
      catalogGeneratedAt,
      bootstrap: !existing.initialized,
      currentOnlineCount: Array.isArray(catalog?.games) ? catalog.games.filter((game) => game?.online === true).length : null,
      trackedProductCount: Object.keys(existing.products).length,
      eventCount: 0,
      dealAlertCount: 0,
      countsByType: null
    },
    dealAlerts: [],
    events: []
  };
  await Promise.all([
    atomicWriteJson(OUT_JSON, report),
    atomicWriteText(OUT_MD, markdown(report))
  ]);
  console.log(`CeX catalog events skipped: ${skipReason}. Existing event state preserved.`);
  process.exit(0);
}

const built = buildCexCatalogEvents({
  statePayload,
  currentCatalog: catalog,
  currentOpportunities: scout?.opportunities ?? [],
  now
});
built.report.meta.status = 'ok';

await Promise.all([
  atomicWriteJson(STATE_PATH, built.state),
  atomicWriteJson(OUT_JSON, built.report),
  atomicWriteText(OUT_MD, markdown(built.report))
]);

console.log(
  `CeX catalog events: ${built.report.meta.bootstrap ? 'bootstrap' : 'incremental'}, `
  + `${built.report.meta.eventCount} events, ${built.report.meta.dealAlertCount} live-confirmed deal alerts; `
  + JSON.stringify(built.report.meta.countsByType)
);
