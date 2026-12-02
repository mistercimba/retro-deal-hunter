import './test-real-case-feedback-regressions.mjs';
import assert from 'node:assert/strict';
import { DEAL_CLASS_THRESHOLDS, scoreDeal } from './deal-score.mjs';

function fixture({
  title = 'Dino Crisis PS1',
  ask = 20,
  reference = 100,
  confidence = 'high',
  cexConfidence = 'high',
  condition = 'CIB',
  description = '',
  listingEvidence = null,
  cexCount = 1,
  targetCount = 1,
  conditionMismatchCount = 0,
  conditionVerificationRequired = false
} = {}) {
  const platform = /game\s*cube/i.test(title) ? 'GameCube'
    : /ps1|playstation\s*(?:1|one)/i.test(title) ? 'PS1'
      : /ps2|playstation\s*2/i.test(title) ? 'PS2'
        : /switch/i.test(title) ? 'Switch'
          : null;
  const listing = {
    id: title,
    title,
    description,
    platform,
    price: ask,
    sourceTriage: { confidence },
    lookups: Array.from({ length: cexCount }, () => ({ confidence: cexConfidence })),
    ...(listingEvidence && { listingEvidence })
  };
  const valuation = {
    askPrice: ask,
    conservativeReferenceEur: reference,
    conservativeReferenceSource: reference == null ? null : 'CeX sell',
    inferredCondition: condition,
    cex: { sellTotal: reference, cashTotal: 0, voucherTotal: 0 },
    pricecharting: {
      selectedReferenceEur: reference,
      references: Array.from({ length: targetCount }, () => ({ matchConfidence: 'high' }))
    },
    coverage: {
      targetCount,
      cexIdentityExactCount: cexCount,
      cexExactCount: cexCount,
      cexConditionMismatchCount: conditionMismatchCount,
      pricechartingUsableCount: targetCount
    },
    safety: { conditionVerificationRequired, cexConditionMismatchCount: conditionMismatchCount }
  };
  return scoreDeal({ listing, valuation });
}

assert.deepEqual(DEAL_CLASS_THRESHOLDS, {
  blastMaxRatio: 0.25,
  blastMinSpreadEur: 25,
  strongMaxRatio: 0.6,
  strongMinSpreadEur: 10
});

const cleanBlast = fixture({ ask: 20, reference: 100 });
assert.equal(cleanBlast.class, '🔥 GRANDA BLAST');
assert.equal(cleanBlast.signals.identityConfirmed, true);
assert.equal(cleanBlast.signals.identityConfirmationSource, 'triage+high-cex');
assert.equal(cleanBlast.signals.blastEconomics, true);

const hugePercentTinyEuros = fixture({ title: 'Cheap PS2 game', ask: 4, reference: 20 });
assert.notEqual(hugePercentTinyEuros.class, '🔥 GRANDA BLAST', '80% discount with only 16 EUR upside is not GRANDA BLAST');
assert.equal(hugePercentTinyEuros.signals.blastEconomics, false);
assert.equal(hugePercentTinyEuros.class, '🔥 Strong Deal', 'a real 16 EUR upside can still be Strong');

const thirtyPercent = fixture({ title: 'Valuable PS2 game', ask: 30, reference: 100 });
assert.notEqual(thirtyPercent.class, '🔥 GRANDA BLAST', '30% ask/reference is no longer a very-large-discount Blast threshold');
assert.equal(thirtyPercent.class, '🔥 Strong Deal');

const edgeStrong = fixture({ title: 'Valuable PS2 game', ask: 60, reference: 100 });
assert.equal(edgeStrong.class, '🔥 Strong Deal');
const justOutsideStrong = fixture({ title: 'Valuable PS2 game', ask: 61, reference: 100 });
assert.equal(justOutsideStrong.class, '👀 Watch', 'score bonuses cannot turn >60% economics into Strong');
assert.equal(justOutsideStrong.signals.strongEconomics, false);

const tinyStrongSpread = fixture({ title: 'Routine PS2 game', ask: 8, reference: 16 });
assert.notEqual(tinyStrongSpread.class, '🔥 Strong Deal', 'Strong requires at least 10 EUR absolute upside');
assert.equal(tinyStrongSpread.signals.strongEconomics, false);

const mismatchedIdentity = fixture({
  ask: 10,
  reference: 100,
  listingEvidence: { identityStatus: 'mismatch', visualTitle: 'Dead Island Riptide', visualPlatform: 'Xbox 360' }
});
assert.equal(mismatchedIdentity.class, 'Pass');
assert.equal(mismatchedIdentity.signals.identityMismatch, true);
assert.equal(mismatchedIdentity.signals.hardConstraintBlocked, true);

const explicitFake = fixture({ title: 'Dino Crisis PS1 repro', ask: 5, reference: 100 });
assert.equal(explicitFake.class, 'Pass', 'fake/repro is a hard constraint, not merely a score penalty');
assert.equal(explicitFake.signals.explicitFakeRisk, true);

const looseOptical = fixture({
  title: 'Super Smash Bros Melee GameCube', description: 'Disc only', ask: 5, reference: 30, condition: 'Loose'
});
assert.equal(looseOptical.class, '🔥 Strong Deal', 'exceptional compatible optical loose may surface strongly');
assert.notEqual(looseOptical.class, '🔥 GRANDA BLAST', 'optical loose never receives the highest automatic class');
assert.equal(looseOptical.signals.opticalDiscOnlyExceptional, true);

const gameCubeMarket = fixture({ title: 'Star Fox Adventures GameCube', ask: 20, reference: 20 });
assert.equal(gameCubeMarket.class, '👀 Watch', 'moderate GameCube collector bonus remains intact near market');
assert.equal(gameCubeMarket.signals.gameCubeCollectorWatch, true);

const noRealizableCoverage = fixture({ title: 'Rare PS2 game', ask: 10, reference: 100, cexCount: 0 });
assert.notEqual(noRealizableCoverage.class, '🔥 Strong Deal');
assert.notEqual(noRealizableCoverage.class, '🔥 GRANDA BLAST');
assert.equal(noRealizableCoverage.signals.realizableReference, false);

console.log('Deal class calibration regressions passed.');
