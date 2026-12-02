import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  OLX_FRESH_EVIDENCE_VERSION,
  obviousOlxFreshMassMulticart,
  olxFreshCardEvidence,
  publishOlxFreshListings
} from './publish-fresh-listings.mjs';

const massMulticarts = [
  'Cartucho de jogo Nintendo DS 4300 em 1',
  'Cartucho 2000 em 1 para Game Boy Color',
  '500-in-1 cartridge Nintendo DS',
  'Game Boy Color Multicart Flash Cartridge V4'
];

for (const title of massMulticarts) {
  assert.equal(obviousOlxFreshMassMulticart(title), true, `Expected mass multicart: ${title}`);
  const evidence = olxFreshCardEvidence({
    id: title,
    title,
    price: 15,
    matches: [{ label: 'Nintendo', query: 'jogos nintendo ds', priority: 80 }]
  });
  assert.equal(evidence.accepted, false, `Mass multicart must not enter fresh feed: ${title}`);
  assert.equal(evidence.reason, 'mass-multicart-title');
}

const legitimate = [
  '2 Games in 1: Sonic Advance + ChuChu Rocket Game Boy Advance',
  'Cartucho 4 em 1 Konami Collector Series Game Boy',
  'Cartucho 10 em 1 Nintendo Game Boy',
  'Lote de 100 jogos Nintendo DS',
  'Nintendo DS + cartucho 4300 em 1',
  'Lote de 20 jogos Nintendo DS + cartucho 4300 em 1'
];

for (const title of legitimate) {
  assert.equal(obviousOlxFreshMassMulticart(title), false, `Legitimate game/console offer must survive: ${title}`);
}

const consoleBundle = olxFreshCardEvidence({
  id: 'console-bundle',
  title: 'Nintendo DS + cartucho 4300 em 1',
  price: 45,
  matches: [{ label: 'Console Lead', query: 'consola nintendo ds', priority: 110 }]
});
assert.equal(consoleBundle.accepted, true, 'an actual console offer must survive even when a multicart is included');

const localCatalog = buildPricechartingLocalCatalogIndex({ version: 1, currency: 'USD', games: [] });
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-fresh-multicart-'));
try {
  const data = path.join(root, 'data');
  const config = path.join(root, 'config');
  await fs.mkdir(data, { recursive: true });
  await fs.mkdir(config, { recursive: true });

  const feedPath = path.join(data, 'fresh-listings.json');
  const seenPath = path.join(data, 'olx-seen.json');
  const feedbackPath = path.join(config, 'feedback.json');
  const configPath = path.join(config, 'olx-searches.json');
  const fxCachePath = path.join(data, 'cex-value-cache.json');
  const notificationStatePath = path.join(data, 'notification-state.json');

  await fs.writeFile(seenPath, JSON.stringify({ ids: {} }));
  await fs.writeFile(feedbackPath, JSON.stringify({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  await fs.writeFile(configPath, JSON.stringify({
    baseUrl: 'https://www.olx.pt/ads/',
    searches: [{ label: 'Nintendo DS', query: 'nintendo ds jogos', priority: 80 }]
  }));
  await fs.writeFile(fxCachePath, JSON.stringify({ version: 3, fx: null, items: {} }));
  await fs.writeFile(notificationStatePath, JSON.stringify({ version: 1, items: {} }));
  await fs.writeFile(feedPath, JSON.stringify({
    version: 1,
    meta: {},
    items: [
      {
        key: 'olx:MULTI', source: 'olx', listingId: 'MULTI',
        title: 'Cartucho de jogo Nintendo DS 4300 em 1',
        price: 15, currency: 'EUR', platform: 'DS', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/multicart-MULTI.html',
        firstSeenAt: '2026-09-08T09:00:00Z', lastSeenAt: '2026-09-08T09:00:00Z'
      },
      {
        key: 'olx:GAME', source: 'olx', listingId: 'GAME',
        title: 'Mario Kart DS Nintendo DS',
        price: 20, currency: 'EUR', platform: 'DS', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/mario-kart-GAME.html',
        firstSeenAt: '2026-09-08T09:00:00Z', lastSeenAt: '2026-09-08T09:00:00Z'
      },
      {
        key: 'vinted:KEEP', source: 'vinted', listingId: 'KEEP',
        title: 'Mario Kart DS', price: 18, currency: 'EUR', platform: 'DS',
        url: 'https://www.vinted.pt/items/KEEP',
        firstSeenAt: '2026-09-08T09:00:00Z', lastSeenAt: '2026-09-08T09:00:00Z'
      }
    ]
  }));

  const result = await publishOlxFreshListings({
    configPath,
    feedbackPath,
    seenPath,
    feedPath,
    fxCachePath,
    notificationStatePath,
    localCatalog,
    now: '2026-09-08T09:05:00Z',
    requestBudget: 1,
    fetchClient: async () => '<html><body></body></html>',
    sleepClient: async () => {}
  });

  assert.equal(result.multicartOlxPruned, 1, 'retained mass multicart is pruned without resetting fresh evidence history');
  assert.equal(result.feed.items.some((item) => item.key === 'olx:MULTI'), false);
  assert.equal(result.feed.items.some((item) => item.key === 'olx:GAME'), true, 'legitimate OLX game survives');
  assert.equal(result.feed.items.some((item) => item.key === 'vinted:KEEP'), true, 'Vinted history survives OLX cleanup');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('OLX fresh mass-multicart filter tests passed.');
