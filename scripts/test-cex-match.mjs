import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { listingExpectedProductKind, pickMatch } from './cex-match.mjs';

const ps2 = 'PS2';

const eyeToy = pickMatch('Eye Toy Kinetic', ps2, [
  {
    boxId: '711719141310',
    boxName: 'EyeToy: Kinetic (Sem Câmara)',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 1.5,
    cashPriceCalculated: 0.01,
    exchangePriceCalculated: 0.1
  }
]);
assert.equal(eyeToy.confidence, 'high');
assert.equal(eyeToy.match?.boxId, '711719141310');
assert.equal(eyeToy.baseline, null);

const kingKongStandardOnly = pickMatch(
  "Peter Jackson's King Kong The Official Game Of The Movie Limited Collector's Edition Steel Box",
  ps2,
  [
    {
      boxId: '3307210201539',
      boxName: "Peter Jackson's King Kong",
      categoryName: 'Playstation2 Jogos',
      sellPrice: 8,
      cashPriceCalculated: 1.9,
      exchangePriceCalculated: 3
    }
  ]
);
assert.equal(kingKongStandardOnly.confidence, 'none');
assert.equal(kingKongStandardOnly.match, null);
assert.equal(kingKongStandardOnly.baseline?.boxId, '3307210201539');
assert.equal(kingKongStandardOnly.baseline?.baselineOnly, true);
assert.equal(kingKongStandardOnly.baseline?.sellPrice, 8);

const kingKongWithCollector = pickMatch(
  "Peter Jackson's King Kong Limited Collector's Edition Steelbook",
  ps2,
  [
    {
      boxId: 'standard',
      boxName: "Peter Jackson's King Kong",
      categoryName: 'Playstation2 Jogos',
      sellPrice: 8
    },
    {
      boxId: 'collector',
      boxName: "Peter Jackson's King Kong Collector's Edition",
      categoryName: 'Playstation2 Jogos',
      sellPrice: 15
    }
  ]
);
assert.equal(kingKongWithCollector.confidence, 'high');
assert.equal(kingKongWithCollector.match?.boxId, 'collector');
assert.equal(kingKongWithCollector.baseline?.boxId, 'standard');

const steelbookOnly = pickMatch('Example Game Steelbook', ps2, [
  {
    boxId: 'standard-example',
    boxName: 'Example Game',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 5
  }
]);
assert.equal(steelbookOnly.confidence, 'none');
assert.equal(steelbookOnly.match, null);
assert.equal(steelbookOnly.baseline?.boxId, 'standard-example');

const wrongPlatform = pickMatch('Burnout 3 Takedown', ps2, [
  {
    boxId: 'xbox',
    boxName: 'Burnout 3 Takedown',
    categoryName: 'Xbox Jogos',
    sellPrice: 5
  }
]);
assert.equal(wrongPlatform.confidence, 'none');
assert.equal(wrongPlatform.match, null);

// Production recall regressions from the live CeX Portugal catalog. These are
// bounded surface aliases for the same title, not semantic/franchise aliases.
const fc24SurfaceAlias = pickMatch('FC24 para Nintendo Switch', 'Switch', [
  {
    boxId: 'ea-fc24',
    boxName: 'EA Sports FC 24',
    categoryName: 'Switch Jogos',
    sellPrice: 28
  },
  {
    boxId: 'ea-fc25',
    boxName: 'EA Sports FC 25',
    categoryName: 'Switch Jogos',
    sellPrice: 35
  }
], 'game');
assert.equal(fc24SurfaceAlias.confidence, 'high');
assert.equal(fc24SurfaceAlias.match?.boxId, 'ea-fc24');
assert.equal(fc24SurfaceAlias.match?.titleScore, 1);
assert.deepEqual(fc24SurfaceAlias.match?.wantedNumbering, ['24']);
assert.deepEqual(fc24SurfaceAlias.match?.resultNumbering, ['24']);
assert.ok(fc24SurfaceAlias.alternatives.some((candidate) => candidate.boxId === 'ea-fc25'
  && candidate.numberingExact === false), 'FC24 must remain protected from the adjacent FC25 release');

for (const query of ['Jogo Wii-u ZumbiU', 'Jogo Wii-u ZombiU', 'Jogo Wii-u Zombie U']) {
  const zombiSurfaceAlias = pickMatch(query, 'Wii U', [
    {
      boxId: 'zombie-u',
      boxName: 'Zombie U',
      categoryName: 'Wii-U Jogos',
      sellPrice: 12
    },
    {
      boxId: 'zombie-army',
      boxName: 'Zombie Army Trilogy',
      categoryName: 'Wii-U Jogos',
      sellPrice: 20
    }
  ], 'game');
  assert.equal(zombiSurfaceAlias.confidence, 'high', `${query} should resolve to the same ZombiU identity`);
  assert.equal(zombiSurfaceAlias.match?.boxId, 'zombie-u');
  assert.equal(zombiSurfaceAlias.match?.titleScore, 1);
}

// Regression: single-digit sequel numbers must remain part of game identity.
// Previously both titles collapsed to the single token "shrek", producing
// titleScore=1.0 and a HIGH false valuation for Shrek 3 -> Shrek 2.
const shrekWrongSequel = pickMatch('Jogo PS2 Shrek 3', ps2, [
  {
    boxId: 'shrek-2',
    boxName: 'Shrek 2',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 5
  }
], 'game');
assert.equal(shrekWrongSequel.confidence, 'none');
assert.equal(shrekWrongSequel.match, null);
assert.equal(shrekWrongSequel.alternatives[0]?.numberingExact, false);
assert.deepEqual(shrekWrongSequel.alternatives[0]?.wantedNumbering, ['3']);
assert.deepEqual(shrekWrongSequel.alternatives[0]?.resultNumbering, ['2']);

const shrekExactSequel = pickMatch('Jogo PS2 Shrek 3', ps2, [
  {
    boxId: 'shrek-2',
    boxName: 'Shrek 2',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 5
  },
  {
    boxId: 'shrek-3',
    boxName: 'Shrek 3',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 8
  }
], 'game');
assert.equal(shrekExactSequel.confidence, 'high');
assert.equal(shrekExactSequel.match?.boxId, 'shrek-3');
assert.equal(shrekExactSequel.match?.numberingExact, true);

const shrekPlatformWording = pickMatch('PlayStation 2 Shrek 3', ps2, [
  {
    boxId: 'shrek-3',
    boxName: 'Shrek 3',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 8
  }
], 'game');
assert.equal(shrekPlatformWording.confidence, 'high');
assert.equal(shrekPlatformWording.match?.boxId, 'shrek-3');
assert.deepEqual(shrekPlatformWording.match?.wantedNumbering, ['3'],
  'the PlayStation 2 platform numeral must not become sequel identity');

const wrongRomanSequel = pickMatch('Final Fantasy III', ps2, [
  {
    boxId: 'ff-ii',
    boxName: 'Final Fantasy II',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 10
  }
], 'game');
assert.equal(wrongRomanSequel.confidence, 'none');
assert.equal(wrongRomanSequel.match, null);
assert.equal(wrongRomanSequel.alternatives[0]?.numberingExact, false);

const romanArabicEquivalent = pickMatch('Resident Evil 4', ps2, [
  {
    boxId: 're-iv',
    boxName: 'Resident Evil IV',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 12
  }
], 'game');
assert.equal(romanArabicEquivalent.confidence, 'medium',
  'unambiguous multi-character Roman numerals may bridge Arabic/Roman naming differences');
assert.equal(romanArabicEquivalent.match?.boxId, 're-iv');
assert.equal(romanArabicEquivalent.match?.numberingExact, true);
assert.equal(romanArabicEquivalent.match?.mediumIdentityCoherent, true,
  'Roman/Arabic aliases remain coherent in the MEDIUM lexical gate');

// Real production regressions: shared franchise words are not enough when both
// titles introduce different product identity. These were the only MEDIUM CeX
// matches in the audited run and both were false positives.
const mysteryDungeonRumble = pickMatch('Pokémon Super Mistery Dungeon Nintendo 3DS', '3DS', [
  {
    boxId: 'super-pokemon-rumble',
    boxName: 'Super Pokemon Rumble',
    categoryName: '3DS Jogos',
    sellPrice: 20
  }
], 'game');
assert.equal(mysteryDungeonRumble.confidence, 'none');
assert.equal(mysteryDungeonRumble.match, null);
assert.equal(mysteryDungeonRumble.alternatives[0]?.mediumIdentityCoherent, false);
assert.ok(mysteryDungeonRumble.alternatives[0]?.titleScore >= 0.52
  && mysteryDungeonRumble.alternatives[0]?.titleScore < 0.72,
'production regression remains specifically in the MEDIUM similarity band');

const grandBazaarDoraemon = pickMatch('Story of Seasons: Grand Bazaar para Nintendo Switch.', 'Switch', [
  {
    boxId: 'doraemon-story-of-seasons',
    boxName: 'Doraemon: Story of Seasons',
    categoryName: 'Switch Jogos',
    sellPrice: 28
  }
], 'game');
assert.equal(grandBazaarDoraemon.confidence, 'none');
assert.equal(grandBazaarDoraemon.match, null);
assert.equal(grandBazaarDoraemon.alternatives[0]?.mediumIdentityCoherent, false);
assert.ok(grandBazaarDoraemon.alternatives[0]?.titleScore >= 0.52
  && grandBazaarDoraemon.alternatives[0]?.titleScore < 0.72);

// CeX sometimes writes the same sequel twice as a Roman/Arabic alias (III/3).
// Collapse only adjacent cross-format duplicates so this stays the same identity.
const duplicateRomanArabicAlias = pickMatch("Assassin's Creed III Remastered", 'Switch', [
  {
    boxId: 'ac3-remastered',
    boxName: "Assassin's Creed III/3 Remastered",
    categoryName: 'Switch Jogos',
    sellPrice: 25
  }
], 'game');
assert.equal(duplicateRomanArabicAlias.confidence, 'high');
assert.equal(duplicateRomanArabicAlias.match?.boxId, 'ac3-remastered');
assert.equal(duplicateRomanArabicAlias.match?.numberingExact, true);
assert.deepEqual(duplicateRomanArabicAlias.match?.wantedNumbering, ['iii']);
assert.deepEqual(duplicateRomanArabicAlias.match?.resultNumbering, ['iii']);

const distinctCompoundNumber = pickMatch('Final Fantasy X-2', ps2, [
  {
    boxId: 'ff-x',
    boxName: 'Final Fantasy X',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 8
  }
], 'game');
assert.equal(distinctCompoundNumber.confidence, 'none',
  'compound sequel identity such as X-2 must not collapse to X');
assert.equal(distinctCompoundNumber.match, null);

const missingSequelNumber = pickMatch('Shrek 3', ps2, [
  {
    boxId: 'shrek-base',
    boxName: 'Shrek',
    categoryName: 'Playstation2 Jogos',
    sellPrice: 4
  }
], 'game');
assert.equal(missingSequelNumber.confidence, 'none');
assert.equal(missingSequelNumber.match, null);

// Regression: the marketplace game 720º GBC must never match a boxed Game Boy
// Color console merely because the platform words overlap.
const gbcConsoleOnly = pickMatch('720º – Game Boy Color (Original, Com Caixa)', 'GBC', [
  {
    boxId: 'gbc-yellow-console',
    boxName: 'Game Boy Color, Amarillo, Caixa',
    categoryName: 'Game Boy Color',
    sellPrice: 205,
    cashPriceCalculated: 129,
    exchangePriceCalculated: 149
  }
]);
assert.equal(gbcConsoleOnly.confidence, 'none');
assert.equal(gbcConsoleOnly.match, null);

const gbcGamePreferred = pickMatch('720º – Game Boy Color (Original, Com Caixa)', 'GBC', [
  {
    boxId: 'gbc-yellow-console',
    boxName: 'Game Boy Color, Amarillo, Caixa',
    categoryName: 'Game Boy Color',
    sellPrice: 205
  },
  {
    boxId: '720-game',
    boxName: '720º',
    categoryName: 'GameBoy Color Jogos',
    sellPrice: 10
  }
]);
assert.equal(gbcGamePreferred.confidence, 'high');
assert.equal(gbcGamePreferred.match?.boxId, '720-game');

const smashCandidates = [
  {
    boxId: 'smash-console',
    boxName: '3DS XL Super Smash Bros. Ed. (Sem Jogo), Sem Caixa',
    categoryName: '3DS Consolas',
    sellPrice: 230
  },
  {
    boxId: 'smash-game',
    boxName: 'Super Smash Bros for Nintendo 3DS',
    categoryName: '3DS Jogos',
    sellPrice: 18
  },
  {
    boxId: 'smash-controller',
    boxName: 'Super Smash Bros Controller Nintendo 3DS',
    categoryName: '3DS Acessórios',
    sellPrice: 35
  }
];
const smashGame = pickMatch('Super Smash Bros Nintendo 3DS', '3DS', smashCandidates, 'game');
assert.equal(smashGame.match?.boxId, 'smash-game');
assert.ok(smashGame.alternatives.some((candidate) => candidate.boxId === 'smash-console' && candidate.productKindMatch === false));
assert.equal(
  pickMatch('Super Smash Bros Nintendo 3DS', '3DS', [smashCandidates[0]], 'game').match,
  null,
  'a game must hard-reject a same-franchise console'
);
assert.equal(
  pickMatch('Super Smash Bros Nintendo 3DS', '3DS', [smashCandidates[2]], 'game').match,
  null,
  'a game must hard-reject a same-franchise accessory'
);
const smashConsole = pickMatch('Nintendo 3DS XL Super Smash Bros Edition', '3DS', smashCandidates, 'hardware');
assert.equal(smashConsole.match?.boxId, 'smash-console', 'a console lead can still match a console category');

const vintedGameKind = listingExpectedProductKind({
  source: 'vinted', platform: '3DS', isBundle: false,
  sourceTriage: { category: 'target-game', isBundle: false, isConsoleLead: false }
});
assert.equal(vintedGameKind, 'game');
assert.equal(pickMatch('Super Smash Bros Nintendo 3DS', '3DS', [smashCandidates[0]], vintedGameKind).match, null,
  'an ordinary Vinted game must reject same-franchise hardware');

const hardwareMatch = (query, candidate, platform) => pickMatch(query, platform, [{
  boxId: candidate, boxName: candidate, categoryName: `${platform} Consolas`
}], 'hardware');
assert.equal(hardwareMatch('Nintendo Switch Lite', 'Nintendo Switch Lite', 'Switch').match?.boxId, 'Nintendo Switch Lite');
assert.equal(hardwareMatch('Nintendo Switch Lite', 'Nintendo Switch OLED', 'Switch').match, null);
assert.equal(hardwareMatch('Nintendo Switch OLED', 'Nintendo Switch OLED', 'Switch').match?.boxId, 'Nintendo Switch OLED');
assert.equal(hardwareMatch('Nintendo 3DS XL', 'Nintendo 3DS XL', '3DS').match?.boxId, 'Nintendo 3DS XL');
assert.equal(hardwareMatch('Nintendo 3DS XL', 'Nintendo 2DS XL', '3DS').match, null);
assert.equal(hardwareMatch('PlayStation 2 Slim', 'PlayStation 2 Slim', 'PS2').match?.boxId, 'PlayStation 2 Slim');
assert.equal(hardwareMatch('PlayStation 2 Slim', 'PlayStation 2 Fat', 'PS2').match, null);
assert.equal(hardwareMatch('PlayStation 2 Fat', 'PlayStation 2 Slim', 'PS2').match, null);
assert.equal(hardwareMatch('PlayStation 2', 'PlayStation 2 Slim', 'PS2').match, null,
  'a generic PS2 must not exact-value an explicit revision');
assert.equal(hardwareMatch('Nintendo 3DS XL', '3DS XL Super Smash Bros. Ed.', '3DS').match, null);
assert.equal(hardwareMatch('Nintendo 3DS XL Super Smash Bros Edition', '3DS XL Super Smash Bros. Ed.', '3DS').match?.boxId,
  '3DS XL Super Smash Bros. Ed.');
assert.equal(hardwareMatch('Nintendo Switch Lite', 'Nintendo Switch Lite Pokémon Edition', 'Switch').match, null);

// Production m20 regression from OLX IDGJjHy: visual evidence labels the unit
// "PlayStation 2 Slim Console", while CeX Portugal names the same revision
// "PS2 Slim, Sem Caixa". The generic hardware noun must not become model identity.
const ps2SlimConsoleLabel = pickMatch('PlayStation 2 Slim Console', 'PS2', [
  {
    boxId: 'SPS2PS2E001',
    boxName: 'PS2 Slim, Sem Caixa',
    categoryName: 'Playstation2 Consolas',
    sellPrice: 120
  }
], 'hardware');
assert.equal(ps2SlimConsoleLabel.confidence, 'high');
assert.equal(ps2SlimConsoleLabel.match?.boxId, 'SPS2PS2E001');
assert.equal(ps2SlimConsoleLabel.match?.hardwareModelMatch, true);
assert.equal(hardwareMatch('PlayStation 2 Fat Console', 'PS2 Slim, Sem Caixa', 'PS2').match, null,
  'ignoring generic console nouns must not weaken Slim vs Fat model identity');

console.log('CeX matcher regression tests passed.');


// Frozen real rejected target and the exact product returned by the lookup.
const and1Fixture = JSON.parse(await readFile(new URL('../test/fixtures/olx-and1-streetball-no-match.json', import.meta.url), 'utf8'));
assert.equal(and1Fixture.lookup.match, null);
assert.equal(and1Fixture.lookup.alternative.numberingExact, false);
assert.deepEqual(and1Fixture.lookup.alternative.wantedNumbering, []);
assert.deepEqual(and1Fixture.lookup.alternative.resultNumbering, ['1']);
assert.equal(and1Fixture.component.condition, 'Unknown', 'do not invent completeness from the fixture');
const and1 = pickMatch(and1Fixture.lookup.query, and1Fixture.lookup.platform,
  [and1Fixture.catalogProduct], and1Fixture.lookup.expectedProductKind);
assert.equal(and1.confidence, 'high');
assert.equal(and1.match?.boxId, and1Fixture.lookup.alternative.boxId);
assert.equal(and1.match.numberingExact, true);
assert.deepEqual(and1.match.wantedNumbering, ['1']);
assert.deepEqual(and1.match.resultNumbering, ['1']);
assert.equal(and1.match.editionExact, true);
for (const [query, name] of [['AND1 Streetball', 'And 1 Streetball'], ['And 1 Streetball', 'AND1 Streetball']]) {
  const match = pickMatch(query, 'PS2', [{ ...and1Fixture.catalogProduct, boxName: name }], 'game');
  assert.equal(match.confidence, 'high', 'surface spelling is equivalent in both directions');
}
for (const query of ['AND1 Streetball 2', 'And 2 Streetball', 'AND2 Streetball',
  'AND1 Streetball (Platinum)', 'AND1 Streetball (Essentials)']) {
  assert.equal(pickMatch(query, 'PS2', [and1Fixture.catalogProduct], 'game').match, null,
    `${query} must not acquire an incompatible standard product`);
}
for (const box of [
  { ...and1Fixture.catalogProduct, boxName: 'And 1 Streetball 2' },
  { ...and1Fixture.catalogProduct, boxName: 'And 1 Streetball (Platinum)' },
  { ...and1Fixture.catalogProduct, boxName: 'And 1 Streetball (Essentials)' },
  { ...and1Fixture.catalogProduct, categoryName: 'Wii Jogos', platform: 'Wii' },
  { ...and1Fixture.catalogProduct, categoryName: 'Playstation2 Consolas', productKind: 'hardware' }
]) {
  assert.equal(pickMatch(and1Fixture.lookup.query, 'PS2', [box], 'game').match, null,
    'numbering, edition, platform and product-kind gates remain strict');
}
console.log('Real AND1/And 1 lexical identity regression passed.');

// A release year in explicitly platform-labelled metadata is not a sequel.
const yearFixture = JSON.parse(await readFile(new URL('../test/fixtures/olx-wario-land-4-metadata-year.json', import.meta.url), 'utf8'));
assert.equal(yearFixture.listing.condition, 'Loose');
assert.equal(yearFixture.catalogProduct.variantSignals.packaging, 'loose');
assert.equal(yearFixture.lookup.match, null);
assert.deepEqual(yearFixture.catalogProduct.wantedNumbering, ['4', '2001']);
assert.deepEqual(yearFixture.catalogProduct.resultNumbering, ['4']);
const metadataYear = pickMatch(yearFixture.lookup.query, yearFixture.lookup.platform,
  [yearFixture.catalogProduct], yearFixture.lookup.expectedProductKind);
assert.equal(metadataYear.match?.boxId, yearFixture.catalogProduct.boxId);
assert.equal(metadataYear.confidence, 'medium', 'existing title confidence thresholds stay unchanged');
assert.equal(metadataYear.match.numberingExact, true);
assert.deepEqual(metadataYear.match.wantedNumbering, ['4']);
assert.deepEqual(metadataYear.match.resultNumbering, ['4']);
for (const label of ['GBA', 'Game Boy Advance', 'Nintendo Game Boy Advance']) {
  const result = pickMatch(`Wario Land 4 [${label}, 2001]`, 'GBA', [yearFixture.catalogProduct], 'game');
  assert.equal(result.match?.boxId, yearFixture.catalogProduct.boxId);
}
assert.equal(pickMatch('Wario Land 4', 'GBA', [{ ...yearFixture.catalogProduct,
  boxName: 'Wario Land 4 [Nintendo Game Boy Advance, 2001], Sem Caixa' }], 'game').match?.boxId,
  yearFixture.catalogProduct.boxId, 'metadata interpretation is symmetric');
for (const query of ['Wario Land 3 [GBA, 2001]', 'Wario Land 4 2001',
  'Wario Land 4 [Nintendo DS, 2001]', 'Wario Land 4 [Retro bundle, 2001]', 'Wario Land 4 [GBA, 4]',
  'Wario Land 4 [GBA, 2001, extra]', 'Wario Land 4 [GBA 2001]',
  'Wario Land 4 [GBA, 2001] (Platinum)', 'Wario Land 4 [GBA, 2001] (Essentials)']) {
  assert.equal(pickMatch(query, 'GBA', [yearFixture.catalogProduct], 'game').match, null,
    `${query} must retain significant numbers, malformed metadata and edition gates`);
}
assert.equal(pickMatch('FIFA [GBA, 2001]', 'GBA', [{ ...yearFixture.catalogProduct,
  boxName: 'FIFA 2001, Sem Caixa' }], 'game').match, null, 'metadata cannot supply a missing identity year');
assert.equal(pickMatch('FIFA 2001 [GBA, 2002]', 'GBA', [{ ...yearFixture.catalogProduct,
  boxName: 'FIFA 2002, Sem Caixa' }], 'game').match, null, 'FIFA release identity years remain strict');
assert.equal(pickMatch('FIFA 2001 [GBA, 2002]', 'GBA', [{ ...yearFixture.catalogProduct,
  boxName: 'FIFA 2001, Sem Caixa' }], 'game').match?.boxId, yearFixture.catalogProduct.boxId,
  'a genuine identity year remains usable independently of release metadata');
assert.equal(pickMatch('Wario Land 4 [GBA, 2001]', 'GBA', [{ ...yearFixture.catalogProduct,
  categoryName: 'DS Jogos' }], 'game').match, null, 'wrong platform remains rejected');
assert.equal(pickMatch('Wario Land 4 [GBA, 2001]', 'GBA', [{ ...yearFixture.catalogProduct,
  categoryName: 'GBA Consolas' }], 'game').match, null, 'wrong product kind remains rejected');
console.log('Real Wario Land 4 metadata-year regression passed.');
