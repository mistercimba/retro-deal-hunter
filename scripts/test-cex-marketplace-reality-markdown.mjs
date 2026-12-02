import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cex-reality-md-'));
const scoutPath = path.join(tempDir, 'cex-value-scout.json');
const freshVintedPath = path.join(tempDir, 'fresh-delta-vinted.json');

const forbiddenSiren = {
  boxId: 'SLEGPS2S657C',
  boxName: 'Forbidden Siren 2, Sem Manual, Caixa',
  platform: 'PS2',
  sellPrice: 62,
  referenceEur: 157.19,
  referenceCondition: 'CIB',
  looseEur: 82.7,
  cibEur: 157.19,
  gapEur: 95.19,
  discountPct: 60.6,
  verdict: 'BUY',
  risk: [],
  cexUrl: 'https://pt.webuy.com/product-detail?id=SLEGPS2S657C',
  pricecharting: { url: 'https://www.pricecharting.com/game/pal-playstation-2/forbidden-siren-2' }
};

const payload = {
  meta: {
    generatedAt: '2026-09-16T10:00:00.000Z',
    cexCategorySource: 'live-facet',
    cexExpectedHits: 1457,
    cexFetchedHits: 1463,
    cexUniqueHits: 1457,
    cexCatalogComplete: true,
    cexInStockCount: 1457,
    cexLocalCatalogStatus: 'refreshed',
    cexLocalCatalogChanges: null,
    pricechartingLocalMatchCount: 1,
    pricechartingLocalMissCount: 0,
    pricechartingHttpRequests: 0,
    buyCount: 1,
    watchCount: 0,
    alertCount: 1,
    fxUsdEur: 0.86
  },
  alerts: [forbiddenSiren],
  opportunities: [forbiddenSiren],
  topDiscrepancies: [forbiddenSiren],
  errors: { cex: [], pricecharting: [] }
};

const now = new Date().toISOString();
const freshVinted = {
  version: 1,
  meta: {
    generatedAt: now,
    itemCount: 1,
    sourceCounts: { olx: 0, vinted: 1 },
    changeCounts: { new: 1, updated: 0 },
    changeSemantics: 'new-additions-only'
  },
  items: [{
    key: 'vinted:siren-cheaper',
    source: 'vinted',
    listingId: 'siren-cheaper',
    title: 'Siren II PS2',
    price: 45,
    currency: 'EUR',
    platform: 'PS2',
    url: 'https://www.vinted.pt/items/siren-cheaper',
    isBundle: false
  }]
};

await fs.writeFile(scoutPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
await fs.writeFile(freshVintedPath, `${JSON.stringify(freshVinted, null, 2)}\n`, 'utf8');

const run = spawnSync(process.execPath, ['scripts/apply-cex-marketplace-reality.mjs'], {
  cwd: process.cwd(),
  env: { ...process.env, RETRO_DATA_DIR: tempDir },
  encoding: 'utf8'
});

assert.equal(run.status, 0, `Marketplace reality post-processing failed:\n${run.stderr || run.stdout}`);

const output = JSON.parse(await fs.readFile(scoutPath, 'utf8'));
assert.equal(output.opportunities.length, 0,
  'A cheaper exact Vinted alternative must suppress the CeX BUY/WATCH surface.');
assert.equal(output.alerts.length, 0,
  'A suppressed CeX opportunity must never survive in new/improved BUY alerts.');
assert.equal(output.suppressedOpportunities.length, 1);
assert.equal(output.suppressedOpportunities[0].marketplaceCoverageStatus, 'undercut');
assert.equal(output.marketplaceAlternatives.length, 1);
assert.equal(output.marketplaceAlternatives[0].source, 'vinted');
assert.equal(output.marketplaceAlternatives[0].price, 45);
assert.equal(output.meta.marketplaceRealityCheck.suppressedCheaperMarketplaceCount, 1);

const markdown = await fs.readFile(path.join(tempDir, 'cex-value-scout.md'), 'utf8');
assert.match(markdown, /CeX fetch completeness: 1457\/1457 \(complete\)/,
  'Final Markdown must preserve aggregate CeX completeness after marketplace reality post-processing.');
assert.match(markdown, /Marketplace suppressed CeX opportunities: 1/);
assert.match(markdown, /Cheaper marketplace alternatives to suppressed CeX candidates/);
assert.match(markdown, /Siren II PS2/);

await fs.rm(tempDir, { recursive: true, force: true });
console.log('CeX marketplace reality Markdown/cross-market regression passed.');
