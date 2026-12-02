import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  OLX_FRESH_EVIDENCE_VERSION,
  cachedFreshFx,
  olxFreshCardEvidence,
  publishOlxFreshListings,
  publishVintedFreshListings
} from './publish-fresh-listings.mjs';

const localCatalog = buildPricechartingLocalCatalogIndex({
  version: 1,
  currency: 'USD',
  games: [
    {
      platform: 'PS2', region: 'PAL', title: 'Suikoden V', normalizedTitle: 'suikoden v', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/suikoden-v', loose: 50, cib: 80, new: 120
    },
    {
      platform: 'NES', region: 'PAL', title: 'Legend of Zelda', normalizedTitle: 'legend of zelda', aliases: ['Zelda'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nes/legend-of-zelda', loose: 25, cib: 70, new: 140
    }
  ]
});

assert.deepEqual(cachedFreshFx({ fx: { rate: 0.9, source: 'test-fx', fetchedAt: '2026-09-04T18:00:00Z' } }), {
  rate: 0.9, source: 'test-fx', fetchedAt: '2026-09-04T18:00:00Z'
});
assert.equal(cachedFreshFx({ fx: { rate: 0 } }), null);
assert.equal(cachedFreshFx({}), null);

const falsePositiveCards = [
  {
    id: 'SHOES', title: 'Sapatos Novos - Modelo Anna, cor: Preto (marca: airline shoes)', price: 40,
    matches: [{ label: 'Console Lead', query: 'consola ps2', priority: 110 }]
  },
  {
    id: 'YOKAI', title: 'Yo kai watch nintendo', price: 15,
    matches: [{ label: 'Zelda', query: 'zelda jogo nintendo', priority: 100 }]
  },
  {
    id: 'BICYCLE', title: 'Baralho de Cartas Bicycle Karnival Deat Heads ou Bicycle Insignia', price: 9.5,
    matches: [{ label: 'Magic Bulk', query: 'lote cartas magic', priority: 125 }]
  },
  {
    id: 'DVDS', title: "Lote 239 DVD's originais (Lote 4)", price: 239,
    matches: [{ label: 'Bundle', query: 'lote jogos retro', priority: 130 }]
  },
  {
    id: 'VMOTION', title: 'Consola v motion', price: 45,
    matches: [{ label: 'Bundle', query: 'consola ps2 com jogos', priority: 130 }]
  }
];
for (const card of falsePositiveCards) {
  assert.equal(olxFreshCardEvidence(card).accepted, false, `${card.id} must not enter the fast feed from search provenance alone`);
}

assert.deepEqual(
  olxFreshCardEvidence({
    id: 'TITLEPLATFORM', title: 'Suikoden V PS2', price: 10,
    matches: [{ label: 'PS2', query: 'jogos ps2', priority: 70 }]
  }),
  { accepted: true, type: 'title-platform', platform: 'PS2', confidence: 'title' }
);
assert.deepEqual(
  olxFreshCardEvidence({
    id: 'CARDPLATFORM', title: 'Suikoden V', category: 'Jogos PS2', price: 10,
    matches: [{ label: 'PS2', query: 'jogos ps2', priority: 70 }]
  }),
  { accepted: true, type: 'structured-card-platform', platform: 'PS2', confidence: 'structured-card' }
);
const zeldaEvidence = olxFreshCardEvidence({
  id: 'ZELDA', title: 'Zelda Ocarina of Time', price: 25,
  matches: [{ label: 'Zelda', query: 'zelda jogo nintendo', priority: 100 }]
});
assert.equal(zeldaEvidence.accepted, true);
assert.equal(zeldaEvidence.type, 'title-platform');
assert.equal(zeldaEvidence.platform, 'Zelda');
const queryEvidence = olxFreshCardEvidence({
  id: 'QUERYTITLE', title: 'Chrono Trigger', price: 40,
  matches: [{ label: 'SNES', query: 'chrono trigger', priority: 60 }]
});
assert.equal(queryEvidence.accepted, true);
assert.equal(queryEvidence.type, 'query-title');
assert.deepEqual(queryEvidence.overlap, ['chrono', 'trigger']);
assert.equal(
  olxFreshCardEvidence({
    id: 'BUNDLE', title: 'Lote 12 jogos retro', price: 20,
    matches: [{ label: 'Bundle', query: 'lote jogos retro', priority: 130 }]
  }).type,
  'bundle-title'
);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fresh-publishers-'));
try {
  const data = path.join(root, 'data');
  const config = path.join(root, 'config');
  await fs.mkdir(data, { recursive: true });
  await fs.mkdir(config, { recursive: true });
  const feedPath = path.join(data, 'fresh-listings.json');
  const feedbackPath = path.join(config, 'feedback.json');
  const olxConfigPath = path.join(config, 'olx-searches.json');
  const seenPath = path.join(data, 'olx-seen.json');
  const fxCachePath = path.join(data, 'cex-value-cache.json');
  const notificationStatePath = path.join(data, 'notification-state.json');
  await fs.writeFile(feedbackPath, JSON.stringify({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  await fs.writeFile(seenPath, JSON.stringify({ ids: {} }));
  await fs.writeFile(fxCachePath, JSON.stringify({
    version: 3,
    fx: { rate: 0.9, source: 'test-fx', fetchedAt: '2026-09-04T18:00:00Z' },
    items: {}
  }));
  await fs.writeFile(olxConfigPath, JSON.stringify({
    baseUrl: 'https://www.olx.pt/ads/',
    searches: [{ label: 'PS2', query: 'ps2', priority: 70 }]
  }));

  const page = '<html><body><article data-cy="l-card"><a href="/d/anuncio/suikoden-v-ps2-IDFAST1.html"><h2 data-testid="ad-title">Suikoden V PS2</h2><p data-testid="ad-price">10 €</p></a></article></body></html>';
  let olxRequests = 0;
  const olx = await publishOlxFreshListings({
    notificationStatePath,
    configPath: olxConfigPath,
    feedbackPath,
    seenPath,
    feedPath,
    fxCachePath,
    localCatalog,
    now: '2026-09-04T20:00:00Z',
    requestBudget: 1,
    fetchClient: async () => { olxRequests += 1; return page; },
    sleepClient: async () => {}
  });
  assert.equal(olxRequests, 1, 'OLX fast lane only needs search-card HTML');
  assert.equal(olx.additions.length, 1);
  assert.equal(olx.additions[0].platform, 'PS2');
  assert.equal(olx.additions[0].evidenceVersion, OLX_FRESH_EVIDENCE_VERSION);
  assert.equal(olx.additions[0].evidence, 'title-platform');
  assert.equal(olx.feed.items[0].source, 'olx');
  assert.equal(olx.feed.items[0].listingId, 'IDFAST1');
  assert.equal(olx.feed.items[0].evidenceVersion, OLX_FRESH_EVIDENCE_VERSION);
  assert.equal(olx.feed.items[0].localCurrency, 'USD');
  assert.equal(olx.feed.items[0].localLoose, 50);
  assert.equal(olx.feed.items[0].localLooseEur, 45, 'publisher converts local USD using only cached FX');

  const feedBeforeOutage = await fs.readFile(feedPath, 'utf8');
  const outageNotificationStatePath = path.join(data, 'outage-notification-state.json');
  await assert.rejects(
    publishOlxFreshListings({
      configPath: olxConfigPath,
      feedbackPath,
      seenPath,
      feedPath,
      fxCachePath,
      notificationStatePath: outageNotificationStatePath,
      localCatalog,
      now: '2026-09-04T20:00:30Z',
      requestBudget: 1,
      fetchClient: async () => {
        const error = new Error('403 Forbidden');
        error.status = 403;
        error.retryable = false;
        throw error;
      },
      sleepClient: async () => {}
    }),
    (error) => error?.code === 'OLX_SEARCH_SOURCE_UNAVAILABLE',
    'a total OLX Fresh search outage must fail the publisher rather than publish an empty market'
  );
  assert.equal(
    await fs.readFile(feedPath, 'utf8'),
    feedBeforeOutage,
    'a total OLX Fresh source outage must leave the shared feed untouched'
  );
  await assert.rejects(
    () => fs.access(outageNotificationStatePath),
    (error) => error?.code === 'ENOENT',
    'a total OLX Fresh source outage must not create notification-ledger state'
  );

  const candidatesPath = path.join(data, 'new-candidates.json');
  await fs.writeFile(candidatesPath, JSON.stringify({
    meta: { generatedAt: '2026-09-04T20:01:00Z' },
    items: [{
      id: 'VFAST1', title: 'Zelda NES', price: '20.0', currency: 'EUR',
      url: 'https://www.vinted.pt/items/VFAST1-test',
      photoUrl: 'https://images1.vinted.net/t/v/310x430/fast.webp?s=1',
      triage: { platform: 'NES', label: 'Zelda NES', score: 170, confidence: 'high', isBundle: false }
    }]
  }));
  const vinted = await publishVintedFreshListings({
    notificationStatePath,
    candidatesPath,
    feedPath,
    fxCachePath,
    localCatalog,
    now: '2026-09-04T20:01:05Z'
  });
  assert.equal(vinted.additions.length, 1);
  assert.equal(vinted.feed.items.length, 2, 'Vinted publication preserves the OLX side of the shared feed');
  const vintedItem = vinted.feed.items.find((item) => item.key === 'vinted:VFAST1');
  assert.ok(vintedItem);
  assert.equal(vintedItem.localCurrency, 'USD');
  assert.equal(vintedItem.localLooseEur, 22.5);
  assert.equal(vintedItem.photoUrl, 'https://images1.vinted.net/t/v/310x430/fast.webp?s=1', 'Vinted fresh listings carry the search photo');
  assert.ok(vinted.feed.items.some((item) => item.key === 'olx:IDFAST1'));

  const migrationFeedPath = path.join(data, 'fresh-listings-migration.json');
  await fs.writeFile(migrationFeedPath, JSON.stringify({
    version: 1,
    meta: {},
    items: [
      {
        key: 'olx:LEGACY', source: 'olx', listingId: 'LEGACY', title: 'Sapatos Novos', price: 40,
        currency: 'EUR', url: 'https://www.olx.pt/d/anuncio/legacy-LEGACY.html',
        firstSeenAt: '2026-09-04T19:00:00Z', lastSeenAt: '2026-09-04T19:00:00Z', confidence: 'search-only'
      },
      {
        key: 'vinted:KEEP', source: 'vinted', listingId: 'KEEP', title: 'GameCube game', price: 20,
        currency: 'EUR', url: 'https://www.vinted.pt/items/KEEP', platform: 'GameCube',
        firstSeenAt: '2026-09-04T19:00:00Z', lastSeenAt: '2026-09-04T19:00:00Z'
      }
    ]
  }));
  const migrated = await publishOlxFreshListings({
    notificationStatePath,
    configPath: olxConfigPath,
    feedbackPath,
    seenPath,
    feedPath: migrationFeedPath,
    fxCachePath,
    localCatalog,
    now: '2026-09-04T20:02:00Z',
    requestBudget: 1,
    fetchClient: async () => page,
    sleepClient: async () => {}
  });
  assert.equal(migrated.legacyOlxPruned, 1, 'the pre-evidence OLX bootstrap batch is purged once');
  assert.equal(migrated.feed.items.some((item) => item.key === 'olx:LEGACY'), false);
  assert.equal(migrated.feed.items.some((item) => item.key === 'vinted:KEEP'), true, 'legacy OLX cleanup must preserve Vinted history');
  assert.equal(migrated.feed.items.some((item) => item.key === 'olx:IDFAST1'), true);
  const notifications = JSON.parse(await fs.readFile(notificationStatePath, 'utf8'));
  assert.deepEqual(Object.keys(notifications.items).sort(), ['olx:IDFAST1', 'vinted:VFAST1']);
  assert.equal(notifications.items['olx:IDFAST1'].notificationCount, 1,
    'repeated OLX publication must dedupe against the isolated shared ledger');
  assert.equal(notifications.items['vinted:VFAST1'].notificationCount, 1);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Fresh listings publisher tests passed.');

