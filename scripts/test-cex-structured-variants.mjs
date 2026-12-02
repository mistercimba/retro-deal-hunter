import assert from 'node:assert/strict';

import { buildCexPtLocalCatalog } from './cex-local-catalog.mjs';
import { pickMatch, PRODUCT_KINDS } from './cex-match.mjs';
import {
  CEX_CAMERA_VARIANTS,
  cexAccessoryVariantSignals,
  cexCameraVariantCompatibility,
  cexEditionFlags,
  cexGameEditionCompatibility,
  cexPackagingVariantFromName,
  cexVariantSignals,
  normalizeCexVariantText
} from './cex-variant-signals.mjs';

assert.equal(normalizeCexVariantText("Luigi's Mansion [Player's Choice]"), 'luigi s mansion players choice');
assert.equal(cexEditionFlags("Luigi's Mansion [Player's Choice]").playersChoice, true);
assert.equal(cexEditionFlags('God of War Platinum').platinum, true);
assert.equal(cexEditionFlags('Nintendo Land [Nintendo Selects]').nintendoSelects, true);
assert.equal(cexEditionFlags('Zelda II [NES Classics]').nesClassics, true);
assert.equal(cexEditionFlags('Example Steel Book Limited Edition').steel, true);

assert.equal(cexPackagingVariantFromName('Manhunt 2, Sem Manual, Caixa'), 'boxed-no-manual');
assert.equal(cexPackagingVariantFromName('Silent Hill, Sem Caixa'), 'loose');
assert.equal(cexPackagingVariantFromName('Pokemon Red, Caixa'), 'boxed');
assert.equal(cexPackagingVariantFromName('Pokemon Red'), 'standard');

assert.equal(cexAccessoryVariantSignals('EyeToy: Kinetic (Sem Câmara)').camera, CEX_CAMERA_VARIANTS.WITHOUT);
assert.equal(cexAccessoryVariantSignals('EyeToy Play Astro Zoo [With Camera]').camera, CEX_CAMERA_VARIANTS.WITH);
assert.equal(cexAccessoryVariantSignals('3DS XL Zelda Ed. (Sem Jogo)').withoutGame, true);
assert.equal(cexCameraVariantCompatibility('EyeToy: Kinetic', 'EyeToy: Kinetic (Sem Câmara)').exact, true,
  'generic game identity may use the conservative no-camera variant');
assert.equal(cexCameraVariantCompatibility('EyeToy: Kinetic', 'EyeToy: Kinetic With Camera').exact, false,
  'generic game identity must not inherit a camera-bundle price');
assert.equal(cexCameraVariantCompatibility('EyeToy: Kinetic With Camera', 'EyeToy: Kinetic (Sem Câmara)').exact, false);
assert.equal(cexCameraVariantCompatibility('EyeToy: Kinetic With Camera', 'EyeToy: Kinetic Camera Bundle').exact, true);

assert.equal(cexGameEditionCompatibility('God of War', 'God of War Platinum').exact, false,
  'standard games must not inherit branded-reprint CeX values');
assert.equal(cexGameEditionCompatibility('God of War Platinum', 'God of War').exact, false,
  'branded reprints must not inherit standard CeX values');
assert.equal(cexGameEditionCompatibility('God of War Platinum', 'God of War Platinum').exact, true);
assert.equal(cexGameEditionCompatibility("Luigi's Mansion Player's Choice", "Luigi's Mansion [Player's Choice]").exact, true);
assert.equal(cexGameEditionCompatibility("Luigi's Mansion", "Luigi's Mansion [Player's Choice]").exact, false);
assert.equal(cexGameEditionCompatibility('Nintendo Land Nintendo Selects', 'Nintendo Land').exact, false);

const collectorFloor = cexGameEditionCompatibility('Example Game Limited Collector Edition Steelbook', 'Example Game');
assert.equal(collectorFloor.exact, false);
assert.equal(collectorFloor.baselineOnly, true, 'plain standard game remains a baseline floor for requested premium edition');
assert.equal(cexGameEditionCompatibility('Example Game', 'Example Game Collector Edition').exact, false,
  'plain listings must not exact-value a premium collector edition');
assert.equal(cexGameEditionCompatibility('Example Game Limited Edition', 'Example Game Collector Edition').exact, true,
  'existing Limited -> Collector superset compatibility remains intact');

const gameSignals = cexVariantSignals({ boxName: 'God of War Platinum', productKind: PRODUCT_KINDS.GAME });
assert.equal(gameSignals.edition.flags.platinum, true);
const hardwareSignals = cexVariantSignals({
  boxName: 'Platinum Nintendo GameCube System',
  productKind: PRODUCT_KINDS.HARDWARE,
  hardwareModel: 'gamecube'
});
assert.equal(hardwareSignals.edition.isStandard, true, 'hardware colour wording must not become a game edition signal');
assert.equal(hardwareSignals.hardwareModel, 'gamecube');

const gamecubeCandidates = [
  { boxId: 'standard', boxName: "Luigi's Mansion", categoryName: 'GameCube Jogos', sellPrice: 35 },
  { boxId: 'players-choice', boxName: "Luigi's Mansion [Player's Choice]", categoryName: 'GameCube Jogos', sellPrice: 25 }
];
assert.equal(pickMatch("Luigi's Mansion", 'GameCube', gamecubeCandidates, PRODUCT_KINDS.GAME).match?.boxId, 'standard');
assert.equal(pickMatch("Luigi's Mansion", 'GameCube', [gamecubeCandidates[1]], PRODUCT_KINDS.GAME).match, null,
  'standard listing with only Player\'s Choice candidate must fail closed');
assert.equal(
  pickMatch("Luigi's Mansion Player's Choice", 'GameCube', gamecubeCandidates, PRODUCT_KINDS.GAME).match?.boxId,
  'players-choice'
);
assert.equal(pickMatch("Luigi's Mansion Player's Choice", 'GameCube', [gamecubeCandidates[0]], PRODUCT_KINDS.GAME).match, null);

const eyeToyCandidates = [
  { boxId: 'with-camera', boxName: 'EyeToy: Kinetic With Camera', categoryName: 'Playstation2 Jogos', sellPrice: 15 },
  { boxId: 'no-camera', boxName: 'EyeToy: Kinetic (Sem Câmara)', categoryName: 'Playstation2 Jogos', sellPrice: 2 }
];
assert.equal(pickMatch('Eye Toy Kinetic', 'PS2', eyeToyCandidates, PRODUCT_KINDS.GAME).match?.boxId, 'no-camera');
assert.equal(pickMatch('Eye Toy Kinetic', 'PS2', [eyeToyCandidates[0]], PRODUCT_KINDS.GAME).match, null);
assert.equal(pickMatch('Eye Toy Kinetic With Camera', 'PS2', eyeToyCandidates, PRODUCT_KINDS.GAME).match?.boxId, 'with-camera');

const catalog = buildCexPtLocalCatalog({
  generatedAt: '2026-09-07T12:00:00.000Z',
  searchIndex: 'prod_cex_pt',
  categorySource: 'fixture',
  pagesFetched: 1,
  items: [
    {
      boxId: 'gow-platinum', boxName: 'God of War Platinum', platform: 'PS2',
      categoryName: 'Playstation2 Jogos', sellPrice: 12, cashPrice: 3, exchangePrice: 5,
      online: true, availability: [], stores: []
    },
    {
      boxId: 'switch-lite', boxName: 'Nintendo Switch Lite', platform: 'Switch',
      categoryName: 'Switch Consolas', sellPrice: 150, cashPrice: 80, exchangePrice: 100,
      online: true, availability: [], stores: []
    }
  ]
});
const platinumGame = catalog.games.find((game) => game.boxId === 'gow-platinum');
assert.equal(platinumGame.productKind, PRODUCT_KINDS.GAME);
assert.equal(platinumGame.variantSignals.edition.flags.platinum, true);
assert.equal(platinumGame.variantSignals.packaging, 'standard');
const switchLite = catalog.games.find((game) => game.boxId === 'switch-lite');
assert.equal(switchLite.productKind, PRODUCT_KINDS.HARDWARE);
assert.equal(switchLite.variantSignals.hardwareModel, 'switch-lite');

console.log('Structured CeX variant/completeness tests passed.');
