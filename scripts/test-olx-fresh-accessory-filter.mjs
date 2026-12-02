import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  OLX_FRESH_EVIDENCE_VERSION,
  obviousOlxFreshAccessoryOnly,
  olxFreshCardEvidence,
  publishOlxFreshListings
} from './publish-fresh-listings.mjs';

const noise = [
  'Retro Receiver para Nintendo Classic Mini NES e Mini SNES',
  'Chave tri wing três-fendas para Nintendo GBA, Game Boy, Gamecube e Wii',
  'Conversor HDMI para PlayStation 2',
  'Wireless receiver para Nintendo GameCube',
  'Adaptadores vídeo Scart Ps2 / Xbox',
  'Sensor movimento nitendo Wii',
  'nintendo wii manual da consola multilíngua',
  'Teclado ps1 - troco Palmela',
  'Keyboard para PlayStation 2'
];

for (const title of noise) {
  assert.equal(obviousOlxFreshAccessoryOnly(title), true, `Expected obvious accessory-only title: ${title}`);
  const evidence = olxFreshCardEvidence({
    id: title,
    title,
    price: 10,
    matches: [{ label: 'Retro', query: 'jogos retro nintendo ps2', priority: 50 }]
  });
  assert.equal(evidence.accepted, false, `Accessory-only card must not enter fresh feed: ${title}`);
  assert.equal(evidence.reason, 'accessory-only-title');
}

const legitimate = [
  {
    title: 'Consola PlayStation 2 com conversor HDMI e comando',
    matches: [{ label: 'Console Lead', query: 'consola ps2', priority: 110 }]
  },
  {
    title: 'Lote PS2 com 3 jogos + conversor HDMI',
    matches: [{ label: 'Bundle', query: 'lote jogos ps2', priority: 130 }]
  },
  {
    title: 'Nintendo GameCube + receiver wireless + 2 jogos',
    matches: [{ label: 'Bundle', query: 'gamecube jogos', priority: 120 }]
  },
  {
    title: 'Consola PlayStation 2 com adaptador SCART e 3 jogos',
    matches: [{ label: 'Console Lead', query: 'consola ps2', priority: 110 }]
  },
  {
    title: 'Nintendo Wii + sensor de movimento + 2 jogos',
    matches: [{ label: 'Bundle', query: 'wii jogos', priority: 120 }]
  },
  {
    title: 'Nintendo Wii + manual da consola + Wii Sports',
    matches: [{ label: 'Console Lead', query: 'consola wii', priority: 110 }]
  },
  {
    title: 'Consola PS1 com teclado e 2 jogos',
    matches: [{ label: 'Console Lead', query: 'consola ps1', priority: 110 }]
  },
  {
    title: 'Jogo PS1 compatível com teclado',
    matches: [{ label: 'PS1', query: 'jogos ps1', priority: 80 }]
  },
  {
    title: 'Jogo Manual Samuel Nintendo Switch',
    matches: [{ label: 'Nintendo', query: 'jogos nintendo switch', priority: 80 }]
  }
];

for (const item of legitimate) {
  assert.equal(obviousOlxFreshAccessoryOnly(item), false, `Actual game/console offer must survive: ${item.title}`);
  assert.equal(olxFreshCardEvidence({ id: item.title, price: 50, ...item }).accepted, true, `Expected fresh evidence for: ${item.title}`);
}

const localCatalog = buildPricechartingLocalCatalogIndex({ version: 1, currency: 'USD', games: [] });
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-fresh-accessory-'));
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
    searches: [{ label: 'GameCube', query: 'gamecube', priority: 80 }]
  }));
  await fs.writeFile(fxCachePath, JSON.stringify({ version: 3, fx: null, items: {} }));
  await fs.writeFile(feedPath, JSON.stringify({
    version: 1,
    meta: {},
    items: [
      {
        key: 'olx:RECEIVER', source: 'olx', listingId: 'RECEIVER',
        title: 'Retro Receiver para Nintendo Classic Mini NES e Mini SNES',
        price: 15, currency: 'EUR', platform: 'SNES', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/receiver-RECEIVER.html',
        firstSeenAt: '2026-09-04T23:00:00Z', lastSeenAt: '2026-09-04T23:00:00Z'
      },
      {
        key: 'olx:SCART', source: 'olx', listingId: 'SCART',
        title: 'Adaptadores vídeo Scart Ps2 / Xbox',
        price: 8, currency: 'EUR', platform: 'PS2', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/scart-SCART.html',
        firstSeenAt: '2026-09-04T23:00:00Z', lastSeenAt: '2026-09-04T23:00:00Z'
      },
      {
        key: 'olx:SENSOR', source: 'olx', listingId: 'SENSOR',
        title: 'Sensor movimento nitendo Wii',
        price: 10, currency: 'EUR', platform: 'Wii', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/sensor-SENSOR.html',
        firstSeenAt: '2026-09-04T23:00:00Z', lastSeenAt: '2026-09-04T23:00:00Z'
      },
      {
        key: 'olx:MANUAL', source: 'olx', listingId: 'MANUAL',
        title: 'nintendo wii manual da consola multilíngua',
        price: 5, currency: 'EUR', platform: 'Wii', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/manual-MANUAL.html',
        firstSeenAt: '2026-09-04T23:00:00Z', lastSeenAt: '2026-09-04T23:00:00Z'
      },
      {
        key: 'olx:IDyQ6QX', source: 'olx', listingId: 'IDyQ6QX',
        title: 'Teclado ps1 - troco Palmela',
        price: 15, currency: 'EUR', platform: 'PS1', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/teclado-ps1-troco-palmela-IDyQ6QX.html',
        firstSeenAt: '2026-09-11T18:19:53.623Z', lastSeenAt: '2026-09-11T18:19:53.623Z'
      },
      {
        key: 'olx:GAME', source: 'olx', listingId: 'GAME', title: 'Eternal Darkness GameCube',
        price: 70, currency: 'EUR', platform: 'GameCube', evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
        url: 'https://www.olx.pt/d/anuncio/eternal-darkness-GAME.html',
        firstSeenAt: '2026-09-04T23:00:00Z', lastSeenAt: '2026-09-04T23:00:00Z'
      },
      {
        key: 'vinted:KEEP', source: 'vinted', listingId: 'KEEP', title: 'SSX Tricky GameCube',
        price: 30, currency: 'EUR', platform: 'GameCube',
        url: 'https://www.vinted.pt/items/KEEP',
        firstSeenAt: '2026-09-04T23:00:00Z', lastSeenAt: '2026-09-04T23:00:00Z'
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
    now: '2026-09-11T18:25:00Z',
    requestBudget: 1,
    fetchClient: async () => '<html><body></body></html>',
    sleepClient: async () => {}
  });

  assert.equal(result.accessoryOlxPruned, 5, 'retained OLX accessory noise is purged without an evidence-version reset');
  for (const key of ['olx:RECEIVER', 'olx:SCART', 'olx:SENSOR', 'olx:MANUAL', 'olx:IDyQ6QX']) {
    assert.equal(result.feed.items.some((item) => item.key === key), false, `retained accessory row must be pruned: ${key}`);
  }
  assert.equal(result.feed.items.some((item) => item.key === 'olx:GAME'), true, 'legitimate retained OLX game survives');
  assert.equal(result.feed.items.some((item) => item.key === 'vinted:KEEP'), true, 'OLX cleanup preserves Vinted history');
  assert.equal(result.additions.length, 0, 'accessory-only regression must not produce a Fresh addition');
  assert.equal(result.notifications.notificationCount, 0, 'accessory-only regression must not produce a notification');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('OLX fresh accessory filter tests passed.');