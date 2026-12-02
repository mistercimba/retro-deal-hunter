import assert from 'node:assert/strict';
import { bundleLookupTargets, parseBundleDescription } from './bundle-parser.mjs';
import { buildMarketplaceValuation, pricechartingCacheKey } from './marketplace-valuation.mjs';
import { inferComponentCondition, normalizeComponentEvidence } from './bundle-component-condition.mjs';

assert.deepEqual(inferComponentCondition('Silent Hill 2 PS2 CIB'), {
  completeness: 'CIB', mediaCondition: 'present', condition: 'CIB', confidence: 'high'
});
assert.equal(inferComponentCondition('GTA III PS2 disc only').condition, 'Loose');
assert.equal(inferComponentCondition('Tekken 5 caixa sem manual').condition, 'BoxedNoManual');
assert.equal(inferComponentCondition('Gran Turismo 4 só caixa').mediaCondition, 'absent');

const normalized = normalizeComponentEvidence({ title: 'Silent Hill 2 PS2 CIB' });
assert.equal(normalized.title, 'Silent Hill 2 PS2');
assert.equal(normalized.platform, 'PS2');
assert.equal(normalized.completeness, 'CIB');

const parsed = parseBundleDescription({
  title: 'Lote de 4 jogos PS2',
  description: [
    'Silent Hill 2 PS2 CIB',
    'GTA III PS2 disc only',
    'Tekken 5 PS2 caixa sem manual',
    'Gran Turismo 4 PS2 CIB'
  ].join('\n'),
  effectiveListingPrice: 40,
  marketplace: 'olx'
});
assert.equal(parsed.saleMode, 'whole-lot');
assert.deepEqual(parsed.components.map((component) => component.completeness), ['CIB', 'Loose', 'BoxedNoManual', 'CIB']);
assert.equal(parsed.signals.totalUnits, 4);
assert.equal(parsed.signals.boxedUnits, 3);
assert.equal(parsed.signals.bundleUnitPrice, 10);
assert.equal(parsed.signals.boxedUnitPrice, 13.33);
assert.equal(parsed.signals.identifiedValueDensity, 0.1);
const targets = bundleLookupTargets(parsed, 'PS2');
assert.deepEqual(targets.map(({ query, platform, condition }) => ({ query, platform, condition })), [
  { query: 'Silent Hill 2 PS2', platform: 'PS2', condition: 'CIB' },
  { query: 'GTA III PS2', platform: 'PS2', condition: 'Loose' },
  { query: 'Tekken 5 PS2', platform: 'PS2', condition: 'BoxedNoManual' },
  { query: 'Gran Turismo 4 PS2', platform: 'PS2', condition: 'CIB' }
]);

const mkLookup = (query, boxId, boxName, sellPrice) => ({
  query, platform: 'PS2', confidence: 'high',
  match: { boxId, boxName, sellPrice, cashPrice: Math.round(sellPrice * 0.4), exchangePrice: Math.round(sellPrice * 0.6) }
});
const lookups = [
  mkLookup('Silent Hill 2 PS2', 'sh2', 'Silent Hill 2', 70),
  mkLookup('GTA III PS2', 'gta3', 'GTA III, Sem Caixa', 8),
  mkLookup('Tekken 5 PS2', 'tekken5', 'Tekken 5, Sem Manual, Caixa', 12),
  mkLookup('Gran Turismo 4 PS2', 'gt4', 'Gran Turismo 4', 10)
];
const pcEntry = (lookup, loose, cib, newValue) => ({
  [pricechartingCacheKey('PS2', lookup.match)]: {
    result: {
      title: lookup.match.boxName,
      url: `https://example.test/${lookup.match.boxId}`,
      matchConfidence: 'high', looseUsd: loose, cibUsd: cib, newUsd: newValue
    }
  }
});
const pricechartingCache = Object.assign({},
  pcEntry(lookups[0], 40, 60, 100),
  pcEntry(lookups[1], 5, 10, 20),
  pcEntry(lookups[2], 6, 9, 18),
  pcEntry(lookups[3], 5, 8, 15)
);

const listing = {
  title: 'Lote de 4 jogos PS2', description: 'Condições individuais na lista', platform: 'PS2',
  price: 40, currency: 'EUR', isBundle: true, bundleParse: parsed
};
const valuation = buildMarketplaceValuation({
  listing, lookups, pricechartingCache, fxRate: 1, localPricechartingCatalog: null
});
assert.equal(valuation.inferredCondition, 'Mixed');
assert.equal(valuation.pricecharting.selectedCondition, 'Mixed');
assert.equal(valuation.pricecharting.selectedReferenceEur, null,
  'BoxedNoManual has no exact PriceCharting condition row, so mixed PC coverage must remain incomplete');
assert.equal(valuation.coverage.pricechartingUsableCount, 3);
assert.equal(valuation.coverage.cexExactCount, 4, 'each CeX variant is checked against its own component condition');
assert.equal(valuation.cex.sellTotal, 100);
assert.equal(valuation.conservativeReferenceEur, 100, 'full high-confidence condition-compatible CeX coverage remains a realizable reference');
assert.equal(valuation.safety.conditionVerificationRequired, false);
assert.deepEqual(valuation.safety.componentConditions.map(({ condition }) => condition), ['CIB', 'Loose', 'BoxedNoManual', 'CIB']);

const wrongLooseVariant = buildMarketplaceValuation({
  listing,
  lookups: lookups.map((lookup, index) => index === 1
    ? { ...lookup, match: { ...lookup.match, boxName: 'GTA III', sellPrice: 20 } }
    : lookup),
  pricechartingCache,
  fxRate: 1,
  localPricechartingCatalog: null
});
assert.equal(wrongLooseVariant.coverage.cexExactCount, 3);
assert.equal(wrongLooseVariant.coverage.cexConditionMismatchCount, 1);
assert.equal(wrongLooseVariant.conservativeReferenceEur, null,
  'a boxed CeX match must not stand in for a loose optical bundle component');

const unknownParsed = parseBundleDescription({
  title: 'Lote de 2 jogos PS2',
  description: 'Silent Hill 2 PS2 CIB\nRule of Rose PS2',
  effectiveListingPrice: 30,
  marketplace: 'olx'
});
const unknownTargets = bundleLookupTargets(unknownParsed, 'PS2');
const unknownValuation = buildMarketplaceValuation({
  listing: { ...listing, title: 'Lote de 2 jogos PS2', price: 30, bundleParse: unknownParsed },
  lookups: [
    mkLookup(unknownTargets[0].query, 'sh2u', 'Silent Hill 2', 70),
    mkLookup(unknownTargets[1].query, 'ror', 'Rule of Rose', 200)
  ],
  pricechartingCache: {}, fxRate: 1, localPricechartingCatalog: null
});
assert.equal(unknownValuation.safety.conditionVerificationRequired, true,
  'one unknown optical component blocks strong automated whole-bundle valuation');
assert.equal(unknownValuation.conservativeReferenceEur, null);

console.log('Component-level bundle condition tests passed.');
