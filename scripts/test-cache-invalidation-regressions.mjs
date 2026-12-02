import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

import {
  LEGACY_MARKETPLACE_PC_CACHE_KEY_VERSION,
  MARKETPLACE_PC_MATCHER_VERSION,
  fillMarketplacePricechartingCache,
  marketplacePricechartingCacheKey
} from './marketplace-pricecharting-cache.mjs';
import { buildMarketplaceValuation } from './marketplace-valuation.mjs';
import { CEX_MATCHER_POLICY_VERSION, pickMatch } from './cex-match.mjs';

const enrichSource = await fs.readFile(new URL('./enrich-cex.mjs', import.meta.url), 'utf8');
assert.match(
  enrichSource,
  /const MATCHER_VERSION = CEX_MATCHER_POLICY_VERSION;/,
  'CeX enrichment cache key must move with matcher policy changes'
);
assert.equal(CEX_MATCHER_POLICY_VERSION, 'm23');
assert.equal(MARKETPLACE_PC_MATCHER_VERSION, 'pc3-local-first');
assert.equal(LEGACY_MARKETPLACE_PC_CACHE_KEY_VERSION, 'pc2');

// Production regression: this real Switch listing used the long-form release
// year while the live-confirmed CeX Portugal catalog stores the same game as
// "FIFA 20". Keep the alias title-specific so sequel/year safety remains intact.
const fifa2020Alias = pickMatch('FIFA 2020 Nintendo Switch - Legacy Edition', 'Switch', [
  {
    boxId: 'fifa-19',
    boxName: 'FIFA 19',
    categoryName: 'Switch Jogos',
    sellPrice: 15
  },
  {
    boxId: 'fifa-20',
    boxName: 'FIFA 20',
    categoryName: 'Switch Jogos',
    sellPrice: 18
  },
  {
    boxId: 'fifa-21',
    boxName: 'FIFA 21',
    categoryName: 'Switch Jogos',
    sellPrice: 20
  }
], 'game');
assert.equal(fifa2020Alias.confidence, 'high');
assert.equal(fifa2020Alias.match?.boxId, 'fifa-20');
assert.equal(fifa2020Alias.match?.numberingExact, true);
assert.deepEqual(fifa2020Alias.match?.wantedNumbering, ['20']);
assert.deepEqual(fifa2020Alias.match?.resultNumbering, ['20']);
assert.ok(fifa2020Alias.alternatives.some((candidate) => candidate.boxId === 'fifa-19'
  && candidate.numberingExact === false), 'FIFA 2020 must remain distinct from FIFA 19');
assert.ok(fifa2020Alias.alternatives.some((candidate) => candidate.boxId === 'fifa-21'
  && candidate.numberingExact === false), 'FIFA 2020 must remain distinct from FIFA 21');

const unrelated2020 = pickMatch('Formula 2020', 'Switch', [
  {
    boxId: 'formula-20',
    boxName: 'Formula 20',
    categoryName: 'Switch Jogos',
    sellPrice: 20
  }
], 'game');
assert.equal(unrelated2020.confidence, 'none', '2020 -> 20 must not become a generic numeric alias');
assert.equal(unrelated2020.match, null);
assert.equal(unrelated2020.alternatives[0]?.numberingExact, false);

// Production regression: Master System is an actively inferred platform, but m13
// had no CeX category hint for it. The real Lucky Dime Caper candidate therefore
// scored strongly on title identity while being rejected solely on platformMatch.
const masterSystemCategory = pickMatch('The Lucky Dime Caper Starring Donald Duck', 'Master System', [
  {
    boxId: 'SSEGMASG232',
    boxName: 'The Lucky Dime Caper Starring Donald Duck',
    categoryName: 'Master System Jogos',
    sellPrice: 22
  }
], 'game');
assert.equal(masterSystemCategory.confidence, 'high');
assert.equal(masterSystemCategory.match?.boxId, 'SSEGMASG232');
assert.equal(masterSystemCategory.match?.platformMatch, true);

const masterSystemWrongPlatform = pickMatch('The Lucky Dime Caper Starring Donald Duck', 'Master System', [
  {
    boxId: 'mega-drive-copy',
    boxName: 'The Lucky Dime Caper Starring Donald Duck',
    categoryName: 'Mega Drive Jogos',
    sellPrice: 22
  }
], 'game');
assert.equal(masterSystemWrongPlatform.confidence, 'none', 'Master System must not accept another Sega platform category');
assert.equal(masterSystemWrongPlatform.match, null);
assert.equal(masterSystemWrongPlatform.alternatives[0]?.platformMatch, false);

// Production cache evidence contains this real CeX Portugal Mega Drive product.
// Before m15 the title identity was sufficient, but Mega Drive had no category
// hint so the candidate was rejected solely on platformMatch.
const megaDriveCategory = pickMatch('Sonic The Hedgehog', 'Mega Drive', [
  {
    boxId: 'SMEGG301AB',
    boxName: 'Sonic The Hedgehog, + Manual, Caixa',
    categoryName: 'Mega Drive Jogos',
    sellPrice: 28
  }
], 'game');
assert.equal(megaDriveCategory.confidence, 'high');
assert.equal(megaDriveCategory.match?.boxId, 'SMEGG301AB');
assert.equal(megaDriveCategory.match?.platformMatch, true);

const megaDriveWrongPlatform = pickMatch('Sonic The Hedgehog', 'Mega Drive', [
  {
    boxId: 'master-system-copy',
    boxName: 'Sonic The Hedgehog, + Manual, Caixa',
    categoryName: 'Master System Jogos',
    sellPrice: 28
  }
], 'game');
assert.equal(megaDriveWrongPlatform.confidence, 'none', 'Mega Drive must not accept Master System categories');
assert.equal(megaDriveWrongPlatform.match, null);
assert.equal(megaDriveWrongPlatform.alternatives[0]?.platformMatch, false);

// Production cache evidence: this real GBA listing found the exact CeX Portugal
// game, but m15 rejected it because the live category is "GBA Jogos" while GBA
// only recognised long-form Game Boy Advance category text.
const gbaCategory = pickMatch('Mario & Luigi Superstar Saga Gameboy Advance', 'GBA', [
  {
    boxId: 'SNINGBAG060C',
    boxName: 'Mario & Luigi Superstar Saga, Sem Caixa',
    categoryName: 'GBA Jogos',
    sellPrice: 25
  }
], 'game');
assert.equal(gbaCategory.confidence, 'high');
assert.equal(gbaCategory.match?.boxId, 'SNINGBAG060C');
assert.equal(gbaCategory.match?.platformMatch, true);

const gbaWrongPlatform = pickMatch('Mario & Luigi Superstar Saga Gameboy Advance', 'GBA', [
  {
    boxId: 'gbc-copy',
    boxName: 'Mario & Luigi Superstar Saga, Sem Caixa',
    categoryName: 'Game Boy Color Jogos',
    sellPrice: 25
  }
], 'game');
assert.equal(gbaWrongPlatform.confidence, 'none', 'GBA must not accept Game Boy Color categories');
assert.equal(gbaWrongPlatform.match, null);
assert.equal(gbaWrongPlatform.alternatives[0]?.platformMatch, false);

// Production cache evidence: the exact Super Castlevania IV result is catalogued
// by CeX Portugal under "Super NES Jogos". m16 rejected it solely because SNES
// only recognised "SNES" and "Super Nintendo" category text.
const snesCategory = pickMatch('Jogo Super Nintendo / SNES Super Castlevania IV', 'SNES', [
  {
    boxId: '083717150015C',
    boxName: 'Super Castlevania IV, Sem Caixa',
    categoryName: 'Super NES Jogos',
    sellPrice: 65
  }
], 'game');
assert.equal(snesCategory.confidence, 'high');
assert.equal(snesCategory.match?.boxId, '083717150015C');
assert.equal(snesCategory.match?.platformMatch, true);

const snesWrongPlatform = pickMatch('Jogo Super Nintendo / SNES Super Castlevania IV', 'SNES', [
  {
    boxId: 'nes-copy',
    boxName: 'Super Castlevania IV, Sem Caixa',
    categoryName: 'NES Jogos',
    sellPrice: 65
  }
], 'game');
assert.equal(snesWrongPlatform.confidence, 'none', 'SNES must not accept NES categories');
assert.equal(snesWrongPlatform.match, null);
assert.equal(snesWrongPlatform.alternatives[0]?.platformMatch, false);

// Production cache evidence: the exact original blue DS hardware is catalogued
// by CeX Portugal under "DS Consolas". Current triage recognises this title shape
// as a console, so m17 still failed solely because the DS category hints covered
// software categories but not CeX's hardware category.
const dsConsoleCategory = pickMatch('Nintendo DS Azul', 'DS', [
  {
    boxId: 'SNINDSAZU002',
    boxName: 'DS (Original) Azul, Sem Caixa',
    categoryName: 'DS Consolas',
    sellPrice: 110
  }
], 'hardware');
assert.equal(dsConsoleCategory.confidence, 'high');
assert.equal(dsConsoleCategory.match?.boxId, 'SNINDSAZU002');
assert.equal(dsConsoleCategory.match?.platformMatch, true);
assert.equal(dsConsoleCategory.match?.productKind, 'hardware');
assert.equal(dsConsoleCategory.match?.productKindMatch, true);
assert.equal(dsConsoleCategory.match?.hardwareModelMatch, true);

const dsConsoleWrongPlatform = pickMatch('Nintendo DS Azul', 'DS', [
  {
    boxId: '3ds-copy',
    boxName: 'DS (Original) Azul, Sem Caixa',
    categoryName: '3DS Consolas',
    sellPrice: 110
  }
], 'hardware');
assert.equal(dsConsoleWrongPlatform.confidence, 'none', 'DS must not accept 3DS console categories');
assert.equal(dsConsoleWrongPlatform.match, null);
assert.equal(dsConsoleWrongPlatform.alternatives[0]?.platformMatch, false);

// Production reproduction: OLX "Sega Saturn Daytona USA" resolves to the exact
// CeX Portugal product SATSEGD00127 / "Daytona USA" in "Sega Saturn Jogos".
// m18 rejected this otherwise compatible candidate solely on platformMatch.
const saturnCategory = pickMatch('Sega Saturn Daytona USA', 'Saturn', [
  {
    boxId: 'SATSEGD00127',
    boxName: 'Daytona USA',
    categoryName: 'Sega Saturn Jogos'
  }
], 'game');
assert.equal(saturnCategory.confidence, 'medium');
assert.equal(saturnCategory.match?.boxId, 'SATSEGD00127');
assert.equal(saturnCategory.match?.platformMatch, true);
assert.equal(saturnCategory.match?.productKind, 'game');
assert.equal(saturnCategory.match?.productKindMatch, true);
assert.equal(saturnCategory.match?.hardwareModelMatch, true);

const saturnWrongPlatform = pickMatch('Sega Saturn Daytona USA', 'Saturn', [
  {
    boxId: 'mega-drive-copy',
    boxName: 'Daytona USA',
    categoryName: 'Mega Drive Jogos'
  }
], 'game');
assert.equal(saturnWrongPlatform.confidence, 'none', 'Saturn must not accept Mega Drive categories');
assert.equal(saturnWrongPlatform.match, null);
assert.equal(saturnWrongPlatform.alternatives[0]?.platformMatch, false);

// Production reproduction: Vinted 9886973692 is titled "Zelda 2 Nes" while the
// exact CeX Portugal identity is written with the equivalent multi-character
// Roman numeral "II". m19 already accepted 2 <-> II for numberingExact, but its
// lexical title score remained below the unchanged 0.35 acceptance gate.
const zeldaRomanNumbering = pickMatch('Zelda 2 Nes', 'NES', [
  {
    boxId: '045496630331C',
    boxName: 'Zelda II: The Adventures of Link, Sem Caixa',
    categoryName: 'NES Jogos',
    sellPrice: 50
  }
], 'game');
assert.equal(zeldaRomanNumbering.confidence, 'medium');
assert.equal(zeldaRomanNumbering.match?.boxId, '045496630331C');
assert.equal(zeldaRomanNumbering.match?.platformMatch, true);
assert.equal(zeldaRomanNumbering.match?.productKindMatch, true);
assert.equal(zeldaRomanNumbering.match?.hardwareModelMatch, true);
assert.equal(zeldaRomanNumbering.match?.numberingExact, true);
assert.deepEqual(zeldaRomanNumbering.match?.wantedNumbering, ['2']);
assert.deepEqual(zeldaRomanNumbering.match?.resultNumbering, ['ii']);
assert.ok((zeldaRomanNumbering.match?.titleScore ?? 0) >= 0.35,
  '2 <-> II must contribute the same safe title-number identity used by numberingExact');

const zeldaWrongSequel = pickMatch('Zelda 2 Nes', 'NES', [
  {
    boxId: 'zelda-iii',
    boxName: 'Zelda III: The Adventures of Link, Sem Caixa',
    categoryName: 'NES Jogos',
    sellPrice: 50
  }
], 'game');
assert.equal(zeldaWrongSequel.confidence, 'none', 'Arabic/Roman canonicalization must not collapse different sequel numbers');
assert.equal(zeldaWrongSequel.match, null);
assert.equal(zeldaWrongSequel.alternatives[0]?.numberingExact, false);
assert.deepEqual(zeldaWrongSequel.alternatives[0]?.wantedNumbering, ['2']);
assert.deepEqual(zeldaWrongSequel.alternatives[0]?.resultNumbering, ['iii']);

const candidate = {
  platform: 'Switch',
  boxId: 'SW-SAMURAI',
  boxName: 'Samurai Shodown'
};
const listing = {
  source: 'olx',
  title: 'Samurai Shodown',
  description: '',
  platform: 'Switch',
  price: 35,
  currency: 'EUR',
  lookups: [{
    query: 'Samurai Shodown',
    platform: 'Switch',
    confidence: 'high',
    match: { ...candidate, sellPrice: 35, cashPrice: 10, exchangePrice: 15 }
  }]
};

const unversionedLegacyKey = `${candidate.platform}|${candidate.boxId}|samurai shodown`;
const frozenFallbackKey = marketplacePricechartingCacheKey(candidate);
assert.notEqual(frozenFallbackKey, unversionedLegacyKey, 'unsafe pre-pc2 cache entries remain unreachable');
assert.equal(frozenFallbackKey, 'pc2|Switch|SW-SAMURAI|samurai shodown');

const unsafeLegacyCache = {
  version: 2,
  fx: { rate: 1 },
  items: {
    [unversionedLegacyKey]: {
      fetchedAt: '2026-08-24T00:00:00.000Z',
      result: {
        title: 'Samurai Shodown',
        url: 'https://www.pricecharting.com/game/nintendo-switch/samurai-shodown',
        matchConfidence: 'high',
        looseUsd: 80,
        cibUsd: 100
      },
      error: null
    }
  }
};

let calls = 0;
const retiredRefresh = await fillMarketplacePricechartingCache({
  listings: [listing],
  cachePayload: structuredClone(unsafeLegacyCache),
  budget: 999,
  fetchImpl: async () => {
    calls += 1;
    throw new Error('network refresh is retired');
  }
});
assert.equal(calls, 0);
assert.equal(retiredRefresh.meta.httpAttempts, 0);
assert.equal(retiredRefresh.meta.deferredByBudget, 0);
assert.deepEqual(retiredRefresh.deferredKeys, []);
assert.equal(retiredRefresh.cachePayload.items[frozenFallbackKey], undefined,
  'the compatibility shim must never manufacture or refresh a PriceCharting entry');

const valuation = buildMarketplaceValuation({
  listing,
  lookups: listing.lookups,
  pricechartingCache: unsafeLegacyCache.items,
  fxRate: 1,
  localPricechartingCatalog: null
});
assert.equal(valuation.pricecharting.selectedReferenceEur, null, 'unsafe unversioned PriceCharting value must not be consumed');
assert.equal(valuation.pricecharting.references.length, 0);
assert.equal(valuation.conservativeReferenceEur, 35, 'safe HIGH CeX value may remain; stale PriceCharting cannot influence it');

console.log('Cache invalidation regression tests passed.');
