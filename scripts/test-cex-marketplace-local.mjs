import assert from 'node:assert/strict';

import { createCexPtLocalCatalogIndex } from './cex-local-catalog.mjs';
import {
  CEX_REFERENCE_FRESHNESS_STATES as S,
  cexLocalCatalogFreshness,
  matchMarketplaceCexLocal
} from './cex-marketplace-local.mjs';
import { PRODUCT_KINDS, pickMatch } from './cex-match.mjs';

const index = createCexPtLocalCatalogIndex({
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
      boxId: 'zelda-limited',
      boxName: 'Legend of Zelda: Skyward Sword HD Limited Edition',
      normalizedTitle: 'legend of zelda skyward sword hd limited edition',
      platform: 'Switch',
      categoryName: 'Switch Jogos',
      sellPrice: 90,
      cashPrice: 40,
      exchangePrice: 55,
      online: true,
      availability: ['Disponível online'],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=zelda-limited'
    },
    {
      boxId: 'offline-switch',
      boxName: 'Rare Offline Switch Game',
      normalizedTitle: 'rare offline switch game',
      platform: 'Switch',
      categoryName: 'Switch Jogos',
      sellPrice: 70,
      cashPrice: 30,
      exchangePrice: 40,
      online: false,
      availability: [],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=offline-switch'
    },
    {
      boxId: 'minish-gba',
      boxName: 'Legend Of Zelda: The Minish Cap',
      normalizedTitle: 'legend of zelda the minish cap',
      platform: 'GBA',
      categoryName: 'GameBoy Advance Jogos',
      sellPrice: 65,
      cashPrice: 28,
      exchangePrice: 38,
      online: true,
      availability: ['Disponível online'],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=minish-gba'
    },
    {
      boxId: 'zelda2-nes',
      boxName: 'Zelda II: The Adventure Of Link',
      normalizedTitle: 'zelda ii the adventure of link',
      platform: 'NES',
      categoryName: 'NES Jogos',
      sellPrice: 55,
      cashPrice: 24,
      exchangePrice: 34,
      online: true,
      availability: ['Disponível online'],
      stores: [],
      cexUrl: 'https://pt.webuy.com/product-detail?id=zelda2-nes'
    }
  ]
});

const fresh = cexLocalCatalogFreshness(index, {
  now: '2026-09-07T12:30:00.000Z',
  maxAgeMinutes: 240
});
assert.equal(fresh.available, true);
assert.equal(fresh.fresh, true);
assert.equal(fresh.ageMinutes, 150);

const hit = matchMarketplaceCexLocal({
  query: 'The Legend of Zelda Skyward Sword Nintendo Switch',
  platform: 'Switch',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T12:30:00.000Z',
  maxAgeMinutes: 240
});
assert.equal(hit.status, 'hit');
assert.equal(hit.freshnessState, S.FRESH_LOCAL);
assert.equal(hit.result.confidence, 'high');
assert.equal(hit.result.match.boxId, 'zelda-switch');
assert.equal(hit.result.match.sellPrice, 52);


const offlineOnlyMiss = matchMarketplaceCexLocal({
  query: 'Rare Offline Switch Game',
  platform: 'Switch',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(offlineOnlyMiss.status, 'miss',
  'out-of-stock catalog entries are reference data only and must not become marketplace valuation matches');
assert.equal(offlineOnlyMiss.candidateCount, 2,
  'marketplace local matching must count only currently online candidates');

const editionHit = matchMarketplaceCexLocal({
  query: 'Legend of Zelda Skyward Sword HD Limited Edition',
  platform: 'Switch',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(editionHit.status, 'hit');
assert.equal(editionHit.freshnessState, S.FRESH_LOCAL);
assert.equal(editionHit.result.match.boxId, 'zelda-limited');

// Marketplace triage can retain the explicit GBA SP hardware revision even for
// a bundled/included game. CeX stores that software under the shared GBA game
// catalog, so local-first must bridge only game targets to the GBA bucket.
const gbaSpGameHit = matchMarketplaceCexLocal({
  query: 'Zelda The Minish Cap Game Boy Advance SP',
  platform: 'GBA SP',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(gbaSpGameHit.status, 'hit');
assert.equal(gbaSpGameHit.freshnessState, S.FRESH_LOCAL);
assert.equal(gbaSpGameHit.result.match.boxId, 'minish-gba');
assert.equal(gbaSpGameHit.candidateCount, 1,
  'GBA SP game targets must search the shared GBA software bucket');

const gbaSpHardwareMiss = matchMarketplaceCexLocal({
  query: 'Game Boy Advance SP',
  platform: 'GBA SP',
  expectedProductKind: PRODUCT_KINDS.HARDWARE
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(gbaSpHardwareMiss.status, 'miss');
assert.equal(gbaSpHardwareMiss.candidateCount, 0,
  'GBA SP hardware must not reuse the game-only GBA local catalog');

// Zelda NES is a project-side priority/search bucket. CeX stores the actual
// software in the normal NES catalog, so only game targets should bridge there.
const zeldaNesGameHit = matchMarketplaceCexLocal({
  query: 'Zelda II The Adventure Of Link NES',
  platform: 'Zelda NES',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(zeldaNesGameHit.status, 'hit');
assert.equal(zeldaNesGameHit.freshnessState, S.FRESH_LOCAL);
assert.equal(zeldaNesGameHit.result.match.boxId, 'zelda2-nes');
assert.equal(zeldaNesGameHit.candidateCount, 1,
  'Zelda NES game targets must search the normal NES software bucket');

const zeldaNesHardwareMiss = matchMarketplaceCexLocal({
  query: 'Nintendo Entertainment System',
  platform: 'Zelda NES',
  expectedProductKind: PRODUCT_KINDS.HARDWARE
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(zeldaNesHardwareMiss.status, 'miss');
assert.equal(zeldaNesHardwareMiss.candidateCount, 0,
  'Zelda NES hardware targets must not reuse the game-only NES local catalog');

const hardwareMiss = matchMarketplaceCexLocal({
  query: 'Nintendo Switch',
  platform: 'Switch',
  expectedProductKind: PRODUCT_KINDS.HARDWARE
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(hardwareMiss.status, 'miss', 'game-only local catalog must not satisfy hardware targets');
assert.equal(hardwareMiss.freshnessState, S.FRESH_LOCAL_MISS);
assert.equal(hardwareMiss.result.match, null);

const missingTitle = matchMarketplaceCexLocal({
  query: 'Some Completely Missing Game',
  platform: 'Switch',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T12:30:00.000Z'
});
assert.equal(missingTitle.status, 'miss');
assert.equal(missingTitle.freshnessState, S.FRESH_LOCAL_MISS);

const stale = matchMarketplaceCexLocal({
  query: 'Legend of Zelda Skyward Sword HD',
  platform: 'Switch',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T15:00:01.000Z',
  maxAgeMinutes: 240
});
assert.equal(stale.status, 'stale');
assert.equal(stale.freshnessState, S.STALE_LOCAL_MATCH);
assert.equal(stale.result, null, 'stale local CeX data must not become a valuation match');
assert.equal(stale.staleResult.match.boxId, 'zelda-switch',
  'stale identity may be retained as an observability hint but never as usable valuation data');

const staleMiss = matchMarketplaceCexLocal({
  query: 'Some Completely Missing Game',
  platform: 'Switch',
  expectedProductKind: PRODUCT_KINDS.GAME
}, index, {
  now: '2026-09-07T15:00:01.000Z',
  maxAgeMinutes: 240
});
assert.equal(staleMiss.status, 'stale');
assert.equal(staleMiss.freshnessState, S.STALE_LOCAL_MISS);
assert.equal(staleMiss.staleResult, null);

const unavailable = matchMarketplaceCexLocal({
  query: 'Legend of Zelda Skyward Sword HD',
  platform: 'Switch'
}, null, {
  now: '2026-09-07T12:00:00.000Z'
});
assert.equal(unavailable.status, 'unavailable');
assert.equal(unavailable.freshnessState, S.UNAVAILABLE);

// Production audit regression: the live-confirmed Portugal catalog labels these
// platforms with "Jogos". The previous English-only category hints made exact
// titles score 1.0 yet fail platformMatch, effectively disabling local recall.
for (const [query, platform, boxName, categoryName] of [
  ['Crash Bandicoot 3 PlayStation', 'PS1', 'Crash Bandicoot 3', 'Playstation Jogos'],
  ['Mario kart Nintendo ds', 'DS', 'Mario Kart DS', 'DS Jogos'],
  ['Lola & Virgínia Nintendo DS', 'DS', 'Lola E Virginia', 'DS Jogos'],
  ['The Sims 3 (Nintendo Wii)', 'Wii', 'Sims 3, The', 'Wii Jogos'],
  ['Red Steel (Nintendo Wii)', 'Wii', 'Red Steel', 'Wii Jogos'],
  ['Super Mario Bros NES', 'NES', 'Super Mario Bros', 'NES Jogos'],
  ['Tetris Game Boy', 'Game Boy', 'Tetris', 'Game Boy Jogos']
]) {
  const result = pickMatch(query, platform, [{
    boxId: `${platform}-${boxName}`,
    boxName,
    categoryName,
    sellPrice: 10
  }], PRODUCT_KINDS.GAME);
  assert.equal(result.confidence, 'high', `${platform} must recognize the Portugal ${categoryName} category`);
  assert.equal(result.match?.boxName, boxName);
  assert.equal(result.match?.platformMatch, true);
}

// The CeX scout explicitly allowlists these two Portugal rarity categories as
// software. The matcher must not downgrade their product kind to unknown.
for (const [platform, title, categoryName] of [
  ['PS2', 'Rule of Rose', 'Playstation2 Raridades'],
  ['GameCube', 'Gotcha Force', 'GameCube Raridades']
]) {
  const result = pickMatch(title, platform, [{ boxId: title, boxName: title, categoryName, sellPrice: 50 }], PRODUCT_KINDS.GAME);
  assert.equal(result.confidence, 'high');
  assert.equal(result.match?.productKind, PRODUCT_KINDS.GAME);
}

// Localized hints must not weaken the existing adjacent-platform exclusions.
assert.equal(pickMatch('Crash Bandicoot 3', 'PS1', [
  { boxId: 'ps2', boxName: 'Crash Bandicoot 3', categoryName: 'Playstation2 Jogos', sellPrice: 10 }
], PRODUCT_KINDS.GAME).match, null);
assert.equal(pickMatch('Mario Kart DS', 'DS', [
  { boxId: '3ds', boxName: 'Mario Kart DS', categoryName: '3DS Jogos', sellPrice: 10 }
], PRODUCT_KINDS.GAME).match, null);
assert.equal(pickMatch('Red Steel', 'Wii', [
  { boxId: 'wii-u', boxName: 'Red Steel', categoryName: 'Wii-U Jogos', sellPrice: 10 }
], PRODUCT_KINDS.GAME).match, null);
assert.equal(pickMatch('Tetris', 'Game Boy', [
  { boxId: 'gbc', boxName: 'Tetris', categoryName: 'Game Boy Color Jogos', sellPrice: 10 }
], PRODUCT_KINDS.GAME).match, null);

// Real additive-title controls from the m9 MEDIUM audit remain accepted. The
// numeric-token fix can now promote Splatoon to HIGH; Monster Hunter remains a
// legitimate MEDIUM because the OLX/location suffix is additive only.
const splatoonAdditive = pickMatch('Splatoon 2 Nintendo Switch portesIncluidos', 'Switch', [
  { boxId: 'splatoon-2', boxName: 'Splatoon 2', categoryName: 'Switch Jogos', sellPrice: 25 }
], PRODUCT_KINDS.GAME);
assert.notEqual(splatoonAdditive.confidence, 'none');
assert.equal(splatoonAdditive.match?.boxId, 'splatoon-2');
assert.equal(splatoonAdditive.match?.mediumIdentityCoherent, true);

const monsterHunterAdditive = pickMatch(
  'Monster Hunter Generations Ultimate - Jogo Nintendo Switch São Mamede De Infesta E Senhora Da Hora OLX.pt',
  'Switch',
  [{ boxId: 'mhgu', boxName: 'Monster Hunter Generations Ultimate', categoryName: 'Switch Jogos', sellPrice: 40 }],
  PRODUCT_KINDS.GAME
);
assert.equal(monsterHunterAdditive.confidence, 'medium');
assert.equal(monsterHunterAdditive.match?.boxId, 'mhgu');
assert.equal(monsterHunterAdditive.match?.mediumIdentityCoherent, true);

console.log('Fresh local CeX marketplace adapter tests passed.');
