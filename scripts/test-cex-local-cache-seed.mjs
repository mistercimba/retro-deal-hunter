import assert from 'node:assert/strict';

import { createCexPtLocalCatalogIndex } from './cex-local-catalog.mjs';
import {
  collectCexLocalSeedTargets,
  seedCexCacheFromLocalCatalog
} from './cex-local-cache-seed.mjs';
import { CEX_MATCHER_POLICY_VERSION, normalize } from './cex-match.mjs';

const catalog = createCexPtLocalCatalogIndex({
  version: 1,
  generatedAt: '2026-09-07T10:00:00.000Z',
  source: 'cex-pt-live-catalog',
  games: [
    {
      boxId: 'zelda-switch',
      boxName: 'Legend of Zelda: Skyward Sword HD',
      normalizedTitle: 'legend of zelda skyward sword hd',
      platform: 'Switch',
      categoryName: 'Switch Jogos',
      sellPrice: 52,
      cashPrice: 24,
      exchangePrice: 31,
      online: true,
      availability: ['Disponível online'],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=zelda-switch'
    },
    {
      boxId: 'sonic-ps2',
      boxName: 'Sonic Heroes',
      normalizedTitle: 'sonic heroes',
      platform: 'PS2',
      categoryName: 'Playstation2 Jogos',
      sellPrice: 6,
      cashPrice: 1,
      exchangePrice: 2,
      online: true,
      availability: ['Disponível online'],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=sonic-ps2'
    }
  ]
});

const targets = collectCexLocalSeedTargets({
  olxPayload: {
    items: [
      {
        title: 'The Legend of Zelda Skyward Sword para a Nintendo Switch',
        description: '',
        platform: 'Switch',
        dealType: 'Single',
        price: 30
      },
      {
        title: 'Nintendo Switch console',
        description: '',
        platform: 'Switch',
        dealType: 'Console lead',
        price: 120
      },
      {
        title: 'Lote PS2 Sonic Heroes + jogo inexistente',
        description: 'Sonic Heroes\nJogo Inexistente',
        platform: 'PS2',
        dealType: 'Bundle',
        price: 20
      }
    ]
  },
  vintedPayload: {
    items: [
      {
        candidate: {
          title: 'Sonic Heroes PS2',
          price: 5,
          triage: { platform: 'PS2', category: 'game', isBundle: false, isConsoleLead: false }
        },
        detail: { title: 'Sonic Heroes PS2', description: '' }
      }
    ]
  }
});

assert.ok(targets.some((target) => target.query.includes('Zelda')));
assert.ok(targets.some((target) => target.query.includes('Sonic Heroes')));
assert.ok(targets.some((target) => target.expectedProductKind === 'hardware'),
  'console targets must retain hardware identity so a game-only local catalog cannot seed them');

const zeldaTarget = targets.find((target) => target.query.includes('Zelda'));
const sonicTarget = targets.find((target) => target.query === 'Sonic Heroes PS2');
const hardwareTarget = targets.find((target) => target.expectedProductKind === 'hardware');
const keyFor = (target) => `${CEX_MATCHER_POLICY_VERSION}|prod_cex_pt|${normalize(target.platform)}|${normalize(target.expectedProductKind)}|${normalize(target.query)}`;

const priorLive = {
  version: 3,
  items: {
    [keyFor(zeldaTarget)]: {
      fetchedAt: '2026-09-07T09:55:00.000Z',
      query: zeldaTarget.query,
      platform: zeldaTarget.platform,
      source: 'live-api',
      confidence: 'high',
      match: { boxId: 'old-live', boxName: 'Old live value', sellPrice: 99 },
      error: null,
      deferred: false
    },
    [keyFor(hardwareTarget)]: {
      fetchedAt: '2026-09-07T09:55:00.000Z',
      query: hardwareTarget.query,
      platform: hardwareTarget.platform,
      source: 'live-api',
      confidence: 'high',
      match: { boxId: 'switch-console', boxName: 'Nintendo Switch Console', sellPrice: 180 },
      error: null,
      deferred: false
    },
    staleLocal: {
      fetchedAt: '2026-09-07T08:00:00.000Z',
      source: 'local-catalog',
      freshnessState: 'fresh-local',
      catalogGeneratedAt: '2026-09-07T08:00:00.000Z'
    }
  }
};

const seeded = seedCexCacheFromLocalCatalog({
  cachePayload: priorLive,
  catalogIndex: catalog,
  targets: [zeldaTarget, sonicTarget, hardwareTarget],
  now: '2026-09-07T12:00:00.000Z',
  maxAgeMinutes: 240,
  searchIndex: 'prod_cex_pt'
});

assert.equal(seeded.meta.catalogStatus, 'fresh');
assert.equal(seeded.meta.catalogFreshnessState, 'fresh-local');
assert.equal(seeded.meta.catalogAgeMinutes, 120);
assert.equal(seeded.meta.localHits, 2);
assert.equal(seeded.meta.localMisses, 1);
assert.equal(seeded.meta.staleLocalMatches, 0);
assert.equal(seeded.meta.liveFallbackCandidates, 1);
assert.equal(seeded.meta.purgedLocalEntries, 1);
assert.equal(seeded.cachePayload.items[keyFor(zeldaTarget)].source, 'local-catalog',
  'fresh local hit must supersede an older live-cache value for the same target');
assert.equal(seeded.cachePayload.items[keyFor(zeldaTarget)].freshnessState, 'fresh-local');
assert.equal(seeded.cachePayload.items[keyFor(zeldaTarget)].catalogAgeMinutesAtSeed, 120);
assert.equal(seeded.cachePayload.items[keyFor(zeldaTarget)].catalogMaxAgeMinutes, 240);
assert.equal(seeded.cachePayload.items[keyFor(zeldaTarget)].match.boxId, 'zelda-switch');
assert.equal(seeded.cachePayload.items[keyFor(sonicTarget)].match.boxId, 'sonic-ps2');
assert.equal(seeded.cachePayload.items[keyFor(hardwareTarget)].source, 'live-api',
  'local miss must preserve the existing live fallback cache entry');

const staleSeed = seedCexCacheFromLocalCatalog({
  cachePayload: seeded.cachePayload,
  catalogIndex: catalog,
  targets: [zeldaTarget],
  now: '2026-09-07T15:00:01.000Z',
  maxAgeMinutes: 240
});
assert.equal(staleSeed.meta.catalogStatus, 'stale');
assert.equal(staleSeed.meta.catalogFreshnessState, 'stale-local');
assert.equal(staleSeed.meta.localHits, 0);
assert.equal(staleSeed.meta.staleLocalMatches, 1,
  'stale identity hits remain visible as hints for fallback telemetry');
assert.equal(staleSeed.meta.liveFallbackCandidates, 1);
assert.equal(staleSeed.cachePayload.items[keyFor(zeldaTarget)], undefined,
  'stale local-derived cache entries must be purged before enrich-cex can consume them');
assert.equal(staleSeed.cachePayload.items[keyFor(hardwareTarget)].source, 'live-api',
  'stale local purge must not delete genuine live-cache entries');

const unavailableSeed = seedCexCacheFromLocalCatalog({
  cachePayload: staleSeed.cachePayload,
  catalogIndex: null,
  targets: [zeldaTarget],
  now: '2026-09-07T12:00:00.000Z'
});
assert.equal(unavailableSeed.meta.catalogStatus, 'unavailable');
assert.equal(unavailableSeed.meta.catalogFreshnessState, 'unavailable');
assert.equal(unavailableSeed.meta.unavailableTargets, 1);
assert.equal(unavailableSeed.meta.liveFallbackCandidates, 1);

console.log('CeX fresh-local cache preseed and live-fallback tests passed.');
