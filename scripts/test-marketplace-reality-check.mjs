import assert from 'node:assert/strict';
import {
  MARKETPLACE_REALITY_POLICY_VERSION,
  applyMarketplaceRealityCheck,
  collectCurrentMarketplaceListings,
  isSafeMarketplaceComparable,
  marketplaceIdentityKey,
  marketplaceRealitySignal
} from './marketplace-reality-check.mjs';

const speedRacerBuy = {
  boxId: '5051600219175',
  boxName: 'Speed Racer',
  platform: 'PS2',
  sellPrice: 8,
  referenceEur: 21.9,
  referenceCondition: 'CIB',
  verdict: 'BUY',
  risk: []
};

const comparable = (id, price, overrides = {}) => ({
  source: 'vinted',
  id,
  title: 'Speed Racer PS2',
  price,
  currency: 'EUR',
  platform: 'PS2',
  isBundle: false,
  isConsoleLead: false,
  url: `https://example.test/${id}`,
  ...overrides
});

assert.equal(MARKETPLACE_REALITY_POLICY_VERSION, 'market-reality-v2');
assert.equal(marketplaceIdentityKey('Jogo Speed Racer para PlayStation 2', 'PS2'), 'speed racer');
assert.equal(marketplaceIdentityKey('Speed Racer PS2', 'PS2'), 'speed racer');
assert.equal(
  marketplaceIdentityKey('Forbidden Siren 2, Sem Manual, Caixa', 'PS2'),
  'forbidden siren 2',
  'CeX condition/packaging qualifiers must not pollute canonical identity'
);
assert.equal(
  marketplaceIdentityKey('Forbidden Siren 2, + Manual, Caixa', 'PS2'),
  'forbidden siren 2',
  'CeX + Manual/Caixa qualifiers must not pollute canonical identity'
);
assert.equal(
  marketplaceIdentityKey('Forbidden Siren II PS2', 'PS2'),
  'forbidden siren 2',
  'Roman numeral aliases must resolve to the same canonical identity'
);
assert.equal(
  marketplaceIdentityKey('Siren 2 PS2', 'PS2'),
  'forbidden siren 2',
  'Common Siren 2 shorthand must resolve to Forbidden Siren 2'
);

// One exact cheaper current marketplace offer is enough to suppress a CeX
// opportunity. The user should never have to discover that cheaper alternative.
const oneCheaper = applyMarketplaceRealityCheck(speedRacerBuy, [comparable('speed-5', 5)]);
assert.equal(oneCheaper.verdict, 'BUY', 'the post-check must not rewrite the underlying CeX valuation verdict');
assert.equal(oneCheaper.marketplaceActionable, false);
assert.equal(oneCheaper.blockAutomatedPromotion, true);
assert.equal(oneCheaper.marketplaceCoverageStatus, 'undercut');
assert.equal(oneCheaper.cheaperComparableCount, 1);
assert.equal(oneCheaper.marketplaceFloor, 5);
assert.equal(oneCheaper.cheaperComparableListings[0].url, 'https://example.test/speed-5');
assert.ok(oneCheaper.risk.some((reason) => reason.includes('alternativa Vinted/OLX')));

// Zero exact current comparables is insufficient coverage. PriceCharting alone
// must never make a CeX BUY/WATCH actionable.
const noCoverage = applyMarketplaceRealityCheck(speedRacerBuy, []);
assert.equal(noCoverage.marketplaceActionable, false);
assert.equal(noCoverage.blockAutomatedPromotion, true);
assert.equal(noCoverage.marketplaceCoverageStatus, 'insufficient');
assert.equal(noCoverage.activeComparableCount, 0);
assert.ok(noCoverage.risk.some((reason) => reason.includes('sem comparáveis atuais')));

// A current exact comparable at the same or a higher price validates the CeX
// opportunity without changing the underlying verdict.
const validated = applyMarketplaceRealityCheck(speedRacerBuy, [
  comparable('same', 8),
  comparable('higher', 10, { source: 'olx' })
]);
assert.equal(validated.marketplaceActionable, true);
assert.equal(validated.blockAutomatedPromotion, false);
assert.equal(validated.marketplaceCoverageStatus, 'verified');
assert.equal(validated.activeComparableCount, 2);
assert.equal(validated.marketplaceMedian, 9);

// Regression for the exact failure that motivated v2: CeX condition qualifiers
// and the "Siren 2" shorthand must still find the cheaper Vinted alternative.
const forbiddenSiren = {
  boxId: 'SLEGPS2S657C',
  boxName: 'Forbidden Siren 2, Sem Manual, Caixa',
  platform: 'PS2',
  sellPrice: 62,
  referenceEur: 157.19,
  referenceCondition: 'CIB',
  verdict: 'BUY',
  risk: []
};
const cheaperSiren = {
  source: 'vinted',
  id: 'siren-cheaper',
  title: 'Siren II PS2',
  price: 45,
  currency: 'EUR',
  platform: 'PS2',
  isBundle: false,
  isConsoleLead: false,
  url: 'https://example.test/siren-cheaper'
};
assert.equal(isSafeMarketplaceComparable(forbiddenSiren, cheaperSiren), true);
const sirenResult = applyMarketplaceRealityCheck(forbiddenSiren, [cheaperSiren]);
assert.equal(sirenResult.marketplaceActionable, false);
assert.equal(sirenResult.cheaperComparableCount, 1);
assert.equal(sirenResult.cheaperComparableListings[0].price, 45);

// Variant/platform/region/completeness controls: economically incompatible
// observations may not validate or undercut the CeX opportunity.
const incompatible = [
  comparable('wrong-platform', 3, { platform: 'Wii', title: 'Speed Racer Wii' }),
  comparable('platinum', 4, { title: 'Speed Racer Platinum PS2' }),
  comparable('ntsc-j', 5, { title: 'Speed Racer PS2 NTSC-J' }),
  comparable('bundle', 5, { title: 'Speed Racer PS2', isBundle: true }),
  comparable('disc-only', 4, { title: 'Speed Racer PS2 - só disco' }),
  comparable('empty-case', 3, { title: 'Speed Racer PS2 sem jogo' })
];
for (const item of incompatible) {
  assert.equal(isSafeMarketplaceComparable(speedRacerBuy, item), false, `${item.id} must not count as a safe comparable`);
}
const mismatchOnly = applyMarketplaceRealityCheck(speedRacerBuy, incompatible);
assert.equal(mismatchOnly.activeComparableCount, 0);
assert.equal(mismatchOnly.marketplaceActionable, false);
assert.equal(mismatchOnly.marketplaceCoverageStatus, 'insufficient');

// A listing explicitly worse than a boxed/no-manual CeX variant is not safe,
// while equal or richer completeness is acceptable.
assert.equal(isSafeMarketplaceComparable(
  forbiddenSiren,
  { ...cheaperSiren, id: 'loose-siren', title: 'Forbidden Siren 2 PS2 - só disco' }
), false);
assert.equal(isSafeMarketplaceComparable(
  forbiddenSiren,
  { ...cheaperSiren, id: 'same-siren', title: 'Forbidden Siren 2 PS2 sem manual' }
), true);
assert.equal(isSafeMarketplaceComparable(
  forbiddenSiren,
  { ...cheaperSiren, id: 'complete-siren', title: 'Forbidden Siren 2 PS2 completo com manual' }
), true);

// WATCH remains a WATCH internally, but the same fail-closed actionability gate
// applies before it can be surfaced.
const watch = applyMarketplaceRealityCheck({ ...speedRacerBuy, verdict: 'WATCH' }, [comparable('cheap-watch', 5)]);
assert.equal(watch.verdict, 'WATCH');
assert.equal(watch.marketplaceActionable, false);

// Current snapshot adapters accept the actual Vinted/OLX candidate shapes and
// dedupe by marketplace listing identity without requesting any network data.
const collected = collectCurrentMarketplaceListings({
  vinted: {
    items: [{
      id: 'v1', title: 'Speed Racer PS2', price: '5.0', currency: 'EUR', condition: 'Bom',
      triage: { platform: 'PS2', isBundle: false, isConsoleLead: false }
    }]
  },
  olx: {
    items: [{
      id: 'o1', title: 'Jogo Speed Racer PlayStation 2', price: 6, currency: 'EUR', description: 'Completo',
      triage: { platform: 'PS2', isBundle: false, isConsoleLead: false }
    }]
  }
});
assert.equal(collected.length, 2);
assert.deepEqual(collected.map((item) => item.platform), ['PS2', 'PS2']);
assert.deepEqual(collected.map((item) => item.price), [5, 6]);

const signal = marketplaceRealitySignal(speedRacerBuy, [comparable('equal', 8)]);
assert.equal(signal.marketplaceActionable, true);
assert.equal(signal.marketReferenceReason, 'current-comparable-supply-does-not-undercut-cex');

console.log('Marketplace reality check tests passed.');
