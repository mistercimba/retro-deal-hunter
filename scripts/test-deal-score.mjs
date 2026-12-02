import assert from 'node:assert/strict';
import { compareDeals, scoreDeal } from './deal-score.mjs';

const make = ({ title = 'Dino Crisis PS1', ask = 20, reference = 100, cash = 0, confidence = 'high', condition = 'CIB', targetCount = 1, cexCount = 1, pcCount = 1, pcConfidence = 'high', isBundle = false, description = '' } = {}) => ({
  listing: { id: title, title, description, platform: title.includes('PS1') ? 'PS1' : null, isBundle, sourceTriage: { confidence }, lookups: Array.from({ length: cexCount }, () => ({ confidence: 'high' })) },
  valuation: {
    askPrice: ask, conservativeReferenceEur: reference, conservativeReferenceSource: reference == null ? 'PriceCharting-only' : 'CeX sell',
    inferredCondition: condition, cex: { sellTotal: reference, cashTotal: cash, voucherTotal: 999 },
    pricecharting: { selectedReferenceEur: 120, references: Array.from({ length: pcCount }, () => ({ matchConfidence: pcConfidence })) }, coverage: { targetCount, cexExactCount: cexCount, pricechartingUsableCount: pcCount }
  }
});
const scored = (options) => { const value = make(options); return { ...value.listing, valuation: value.valuation, dealScore: scoreDeal(value) }; };

const twentyPercent = scored();
assert.equal(twentyPercent.dealScore.class, '🔥 GRANDA BLAST');
assert.equal(twentyPercent.dealScore.askReferenceRatio, 0.2);
assert.equal(twentyPercent.dealScore.absoluteSpreadEur, 80);

const expensivePoorRatio = scored({ title: 'Valuable PS2 game', ask: 800, reference: 1000 });
assert.ok(twentyPercent.dealScore.score > expensivePoorRatio.dealScore.score, 'ratio dominates absolute value');
const tinyExceptional = scored({ title: 'Cheap genuine game PS2', ask: 10, reference: 150 });
const mediocreExpensive = scored({ title: 'Costly GameCube game', ask: 100, reference: 170 });
assert.ok(compareDeals(tinyExceptional, mediocreExpensive) < 0, 'cheap exceptional deal ranks first');

const cheapNoise = scored({ title: 'Pokémon figures cheap noise', ask: 5, reference: null, cexCount: 0, pcCount: 1, confidence: 'low' });
assert.ok(compareDeals(twentyPercent, cheapNoise) < 0, 'Dino Crisis cheap beats Pokémon figures / cheap noise');

const zelda = scored({ title: 'The Legend of Zelda NES', ask: 25, reference: 100 });
assert.ok(zelda.dealScore.components.targetPriority > twentyPercent.dealScore.components.targetPriority);
assert.ok(compareDeals(tinyExceptional, zelda) < 0, 'target bonus cannot overturn clearly better economics');

const withoutCash = scored({ cash: 19 });
const withCash = scored({ cash: 20 });
assert.ok(withCash.dealScore.score > withoutCash.dealScore.score);
assert.equal(withCash.dealScore.components.liquidity, 5);
assert.equal(withCash.valuation.conservativeReferenceEur, 100, 'cash does not replace sell/reference');

const pcOnly = scored({ reference: null, cexCount: 0, pcCount: 1 });
assert.notEqual(pcOnly.dealScore.class, '🔥 GRANDA BLAST');
assert.equal(pcOnly.dealScore.signals.conservativeReferenceAvailable, false);
for (const risk of ['repro', 'fake', 'bootleg']) {
  const risky = scored({ title: `Dino Crisis ${risk}`, ask: 10, reference: 200 });
  assert.notEqual(risky.dealScore.class, '🔥 GRANDA BLAST');
  assert.equal(risky.dealScore.signals.explicitFakeRisk, true);
}
const legitimateCloneTitle = scored({ title: 'Star Wars: The Clone Wars PS2' });
assert.equal(legitimateCloneTitle.dealScore.signals.explicitFakeRisk, false);
const cloneConsole = scored({ title: 'Consola NES clone', ask: 10, reference: 200 });
assert.equal(cloneConsole.dealScore.signals.explicitFakeRisk, true);
assert.notEqual(cloneConsole.dealScore.class, '🔥 GRANDA BLAST');

const highPcConfidence = scored({ title: 'PC confidence high', pcConfidence: 'high' });
const mediumPcConfidence = scored({ title: 'PC confidence medium', pcConfidence: 'medium' });
assert.ok(highPcConfidence.dealScore.score > mediumPcConfidence.dealScore.score);
assert.equal(highPcConfidence.dealScore.signals.pricechartingMatchConfidence, 'high');
assert.equal(mediumPcConfidence.dealScore.signals.pricechartingMatchConfidence, 'medium/mixed');
const superiorEconomicsMediumPc = scored({ title: 'Superior economics medium PC', ask: 10, reference: 100, pcConfidence: 'medium' });
assert.ok(superiorEconomicsMediumPc.dealScore.score > highPcConfidence.dealScore.score, 'PC confidence cannot overturn clearly superior economics');

const partialBundle = scored({ title: 'PS2 bundle', ask: 20, reference: 100, isBundle: true, targetCount: 3, cexCount: 3, pcCount: 2 });
assert.ok(partialBundle.dealScore.components.bundle < 0);
assert.equal(partialBundle.dealScore.signals.fullyValuedBundle, false);
const fullBundle = scored({ title: 'PS2 bundle full', ask: 20, reference: 100, isBundle: true, targetCount: 3, cexCount: 3, pcCount: 3 });
assert.ok(fullBundle.dealScore.score > partialBundle.dealScore.score);

const nfsCarbon = scored({ title: 'Need for speed: Carbon PS 2', ask: 5, reference: 7.27, confidence: 'medium', condition: 'Unknown' });
assert.equal(nfsCarbon.dealScore.class, 'Pass', '2.27 EUR spread on a routine PS2 game is not worth surfacing');
assert.equal(nfsCarbon.dealScore.signals.tinyAbsoluteSpread, true);

const crashUnknownOptical = scoreDeal({
  listing: {
    id: 'IDJk61x', title: 'Crash Bandicoot PS1', platform: 'PS1', price: 10,
    sourceTriage: { confidence: 'medium' }, lookups: [{ confidence: 'high' }]
  },
  valuation: {
    askPrice: 10, conservativeReferenceEur: null, inferredCondition: 'Unknown',
    cex: { sellTotal: null, cashTotal: null, identitySellTotal: 38 },
    pricecharting: { selectedReferenceEur: null, references: [] },
    coverage: { targetCount: 1, cexIdentityExactCount: 1, cexExactCount: 0, cexConditionMismatchCount: 1, pricechartingUsableCount: 0 },
    safety: { mediaType: 'optical', conditionVerificationRequired: true, cexConditionMismatchCount: 1, provisionalReferenceEur: 38 }
  }
});
assert.equal(crashUnknownOptical.class, '👀 Watch', 'Crash-like unknown optical economics require condition verification, never GRANDA BLAST');
assert.equal(crashUnknownOptical.signals.conditionVerificationRequired, true);
assert.equal(crashUnknownOptical.signals.provisionalConditionWatch, true);
assert.equal(crashUnknownOptical.signals.conservativeReferenceAvailable, false);

const streetFighterLooseMismatch = scoreDeal({
  listing: {
    id: 'IDJk60K', title: 'Street Fighter Collection 2 - PS1', description: 'Disc only', platform: 'PS1', price: 20,
    sourceTriage: { confidence: 'medium' }, lookups: [{ confidence: 'high' }]
  },
  valuation: {
    askPrice: 20, conservativeReferenceEur: null, inferredCondition: 'Loose',
    cex: { sellTotal: null, cashTotal: null, identitySellTotal: 48 },
    pricecharting: { selectedReferenceEur: null, references: [] },
    coverage: { targetCount: 1, cexIdentityExactCount: 1, cexExactCount: 0, cexConditionMismatchCount: 1, pricechartingUsableCount: 0 },
    safety: { mediaType: 'optical', conditionVerificationRequired: false, cexConditionMismatchCount: 1, provisionalReferenceEur: null }
  }
});
assert.equal(streetFighterLooseMismatch.class, 'Pass', 'loose optical media cannot inherit a boxed CeX deal reference');
assert.equal(streetFighterLooseMismatch.signals.cexConditionMismatchCount, 1);

const gameCubeAtMarket = scored({ title: 'Star Fox Adventures GameCube', ask: 20, reference: 20, confidence: 'high', condition: 'CIB' });
assert.equal(gameCubeAtMarket.dealScore.class, '👀 Watch', 'clean GameCube at market may remain a weak collector Watch');
assert.equal(gameCubeAtMarket.dealScore.signals.gameCubeCollectorWatch, true);

const frenchGameCube = scored({ title: 'Resident Evil Zero GameCube PAL FR', ask: 19, reference: 20, confidence: 'high', condition: 'CIB' });
assert.equal(frenchGameCube.dealScore.class, 'Pass', 'FR GameCube at market needs a materially larger discount');
assert.equal(frenchGameCube.dealScore.signals.foreignLanguageEdition, true);

const ordinaryDiscOnly = scored({ title: 'Super Smash Bros Melee GameCube', description: 'Disc only', ask: 20, reference: 30, confidence: 'high', condition: 'Loose' });
assert.equal(ordinaryDiscOnly.dealScore.class, 'Pass', 'disc-only optical media needs an exceptional discount');
assert.equal(ordinaryDiscOnly.dealScore.signals.opticalDiscOnly, true);

const worthlessDiscOnly = scored({ title: 'FIFA 06 PS2', description: 'Disc only', ask: 0.5, reference: 3, confidence: 'high', condition: 'Loose' });
assert.equal(worthlessDiscOnly.dealScore.class, 'Pass', 'a huge percentage discount is irrelevant if the disc-only game itself has trivial value');
assert.equal(worthlessDiscOnly.dealScore.signals.opticalDiscOnlyExceptional, false);

const absurdDiscOnly = scored({ title: 'Super Smash Bros Melee GameCube', description: 'Disc only', ask: 5, reference: 30, confidence: 'high', condition: 'Loose' });
assert.notEqual(absurdDiscOnly.dealScore.class, 'Pass', 'a 5 EUR disc against a 30 EUR compatible realizable reference is exceptional enough to surface');
assert.equal(absurdDiscOnly.dealScore.signals.opticalDiscOnlyExceptional, true);

const cartridgeOnly = scored({ title: 'Metroid Fusion Game Boy Advance', description: 'Cartridge only', ask: 20, reference: 30, confidence: 'high', condition: 'Loose' });
assert.notEqual(cartridgeOnly.dealScore.class, 'Pass', 'cartridge-only media must not inherit the optical disc-only penalty');
assert.equal(cartridgeOnly.dealScore.signals.opticalDiscOnly, false);

const smashLooseCartridge = scored({ title: 'Super Smash Bros Ultimate Nintendo Switch', description: 'Cartridge only', ask: 14, reference: 28.56, confidence: 'high', condition: 'Loose' });
assert.notEqual(smashLooseCartridge.dealScore.class, 'Pass', 'loose Switch cartridge remains eligible for normal economics; optical policy must not leak into cartridge games');
assert.equal(smashLooseCartridge.dealScore.signals.mediaType, 'cartridge');

function mixedConsoleDeal({ ask = 70, hardwareSell = 70, gameSells = [5, 5], conservativeReferenceEur = null } = {}) {
  const lookups = [
    {
      query: 'Nintendo GameCube', platform: 'GameCube', expectedProductKind: 'hardware', confidence: 'high',
      match: { boxId: 'console', boxName: 'Nintendo GameCube', sellPrice: hardwareSell, cashPrice: 25, exchangePrice: 35 }
    },
    ...gameSells.map((sellPrice, index) => ({
      query: `Common Game ${index + 1}`, platform: 'GameCube', expectedProductKind: 'game', confidence: 'high',
      match: { boxId: `game-${index + 1}`, boxName: `Common Game ${index + 1}`, sellPrice, cashPrice: Math.max(1, Math.floor(sellPrice / 3)), exchangePrice: Math.max(1, Math.floor(sellPrice / 2)) }
    }))
  ];
  const reference = conservativeReferenceEur ?? hardwareSell + gameSells.reduce((sum, value) => sum + value, 0);
  const listing = {
    source: 'vinted', id: 'GC-MIXED', title: 'Console Nintendo GameCube avec 2 jeux et une manette',
    platform: 'GameCube', price: ask, currency: 'EUR', isBundle: true,
    sourceTriage: { confidence: 'high', category: 'bundle', isBundle: true }, lookups
  };
  const valuation = {
    askPrice: ask, conservativeReferenceEur: reference, conservativeReferenceSource: 'CeX sell', inferredCondition: 'CIB',
    cex: { sellTotal: reference, cashTotal: 30, voucherTotal: 45 },
    pricecharting: { selectedReferenceEur: null, references: [] },
    coverage: { targetCount: lookups.length, cexIdentityExactCount: lookups.length, cexExactCount: lookups.length, cexConditionMismatchCount: 0, pricechartingUsableCount: 0 },
    safety: {
      mediaType: 'optical', conditionVerificationRequired: false, cexConditionMismatchCount: 0, cexConditionMismatches: [],
      componentConditions: lookups.map((lookup) => ({ query: lookup.query, platform: lookup.platform, condition: 'CIB', mediaType: lookup.expectedProductKind === 'game' ? 'optical' : 'unknown', pricechartingCondition: 'CIB' }))
    }
  };
  return { listing, valuation };
}

const incidentMixedConsole = scoreDeal(mixedConsoleDeal());
assert.equal(incidentMixedConsole.class, 'Pass', 'standard GameCube + controller + two common games at about 70 EUR is suppressed for a games-only buyer');
assert.equal(incidentMixedConsole.buyerProfile.kind, 'mixed-bundle');
assert.equal(incidentMixedConsole.buyerProfile.allowAlert, false);
assert.equal(incidentMixedConsole.buyerProfile.reason, 'mixed-console-bundle-games-insufficient');

const gameDrivenMixedConsole = scoreDeal(mixedConsoleDeal({ ask: 70, hardwareSell: 30, gameSells: [90, 80], conservativeReferenceEur: 200 }));
assert.notEqual(gameDrivenMixedConsole.class, 'Pass', 'mixed console bundle remains eligible when the games alone clear the normal deal threshold');
assert.equal(gameDrivenMixedConsole.buyerProfile.allowAlert, true);
assert.notEqual(gameDrivenMixedConsole.buyerProfile.gamesOnlyClass, 'Pass');
assert.equal(gameDrivenMixedConsole.buyerProfile.reason, 'games-alone-justify-alert');

const blastMixedConsole = scoreDeal(mixedConsoleDeal({ ask: 20, hardwareSell: 190, gameSells: [5, 5], conservativeReferenceEur: 200 }));
assert.equal(blastMixedConsole.class, '🔥 GRANDA BLAST', 'an exceptional deeply underpriced mixed bundle keeps the existing GRANDA BLAST override');
assert.equal(blastMixedConsole.buyerProfile.reason, 'exceptional-mixed-bundle');

const ordinaryConsoleOnly = scoreDeal({
  listing: {
    source: 'vinted', id: 'GC-CONSOLE', title: 'Console Nintendo GameCube noire DOL-001', platform: 'GameCube', price: 20,
    sourceTriage: { confidence: 'high', category: 'console-lead', isConsoleLead: true },
    lookups: [{ query: 'Nintendo GameCube', platform: 'GameCube', expectedProductKind: 'hardware', confidence: 'high', match: { sellPrice: 120, cashPrice: 50, exchangePrice: 70 } }]
  },
  valuation: {
    askPrice: 20, conservativeReferenceEur: 120, inferredCondition: 'CIB',
    cex: { sellTotal: 120, cashTotal: 50 }, pricecharting: { references: [] },
    coverage: { targetCount: 1, cexIdentityExactCount: 1, cexExactCount: 1, cexConditionMismatchCount: 0, pricechartingUsableCount: 0 },
    safety: { mediaType: 'unknown', conditionVerificationRequired: false, cexConditionMismatchCount: 0 }
  }
});
assert.equal(ordinaryConsoleOnly.class, 'Pass', 'ordinary standalone hardware is suppressed even when headline hardware economics look strong');
assert.equal(ordinaryConsoleOnly.buyerProfile.reason, 'ordinary-console-hardware');

const collectibleConsole = scoreDeal({
  listing: {
    source: 'vinted', id: 'ZELDA-3DS', title: 'Console Nintendo 3DS Zelda Special Edition', platform: '3DS', price: 50,
    sourceTriage: { confidence: 'high', category: 'console-lead', isConsoleLead: true },
    lookups: [{ query: 'Nintendo 3DS Zelda Special Edition', platform: '3DS', expectedProductKind: 'hardware', confidence: 'high', match: { sellPrice: 250, cashPrice: 120, exchangePrice: 160 } }]
  },
  valuation: {
    askPrice: 50, conservativeReferenceEur: 250, inferredCondition: 'CIB',
    cex: { sellTotal: 250, cashTotal: 120 }, pricecharting: { references: [] },
    coverage: { targetCount: 1, cexIdentityExactCount: 1, cexExactCount: 1, cexConditionMismatchCount: 0, pricechartingUsableCount: 0 },
    safety: { mediaType: 'unknown', conditionVerificationRequired: false, cexConditionMismatchCount: 0 }
  }
});
assert.notEqual(collectibleConsole.class, 'Pass', 'clearly collectible special-edition hardware remains eligible');
assert.equal(collectibleConsole.buyerProfile.specialHardware, true);
assert.equal(collectibleConsole.buyerProfile.reason, 'collectible-special-hardware');

const equalA = scored({ title: 'Same economics A', ask: 20, reference: 100 });
const equalB = scored({ title: 'Same economics B', ask: 20, reference: 100 });
assert.deepEqual([equalB, equalA].sort(compareDeals).map((item) => item.id), ['Same economics A', 'Same economics B']);
assert.deepEqual([equalB, equalA].sort(compareDeals).map((item) => item.id), ['Same economics A', 'Same economics B'], 'ordering is stable and deterministic');

console.log('Deal Score regression tests passed.');
