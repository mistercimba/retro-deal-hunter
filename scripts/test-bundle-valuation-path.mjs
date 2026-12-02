import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bundleLookupTargets, mergeVisualBundleComponents, parseBundleDescription } from './bundle-parser.mjs';
import { safeVisualComponentsForBundle } from './olx-listing-evidence.mjs';
import { fairCexLookupWork, queuedListing } from './marketplace-valuation-queue.mjs';
import { scoreDeal } from './deal-score.mjs';
import { buildMarketplaceValuation, pricechartingCacheKey } from './marketplace-valuation.mjs';
import { componentExpectedProductKind, pickMatch } from './cex-match.mjs';

const listing = {
  title: 'Lote 2 jogos PS2 CIB', description: '• Game A\n• Game B',
  effectiveListingPrice: 10, price: 10, currency: 'EUR', marketplace: 'olx',
  platform: 'PS2', isBundle: true, sourceTriage: { confidence: 'high' }
};
listing.bundleParse = parseBundleDescription(listing);
assert.equal(listing.bundleParse.saleMode, 'whole-lot', 'structured title and price evidence establish the whole lot');

const targets = bundleLookupTargets(listing.bundleParse, listing.platform);
assert.deepEqual(targets.map(({ query }) => query), ['Game A', 'Game B']);
const lookups = targets.map((target, index) => ({
  ...target, confidence: 'high',
  match: { boxId: String(index + 1), boxName: target.query, sellPrice: 25, cashPrice: 10, exchangePrice: 15 }
}));
listing.lookups = lookups;
const pricechartingCache = Object.fromEntries(lookups.map(({ match }) => [
  pricechartingCacheKey(listing.platform, match),
  { result: { title: match.boxName, url: `https://example.test/${match.boxId}`, matchConfidence: 'high', looseUsd: 20, cibUsd: 30, newUsd: 40 } }
]));
const valuation = buildMarketplaceValuation({ listing, lookups, pricechartingCache, fxRate: 1 });
assert.equal(valuation.coverage.targetCount, 2);
assert.equal(valuation.coverage.cexExactCount, 2);
assert.equal(valuation.coverage.pricechartingUsableCount, 2);
assert.equal(valuation.coverage.pricechartingFullCoverage, true);
assert.notEqual(valuation.conservativeReferenceEur, null);

const deal = scoreDeal({ listing, valuation });
assert.equal(deal.signals.fullyValuedBundle, true);
assert.notEqual(deal.class, 'Pass', 'the title-led whole lot reaches Deal Score without legacy description wording');

const mixedTargets = ['PlayStation 2 Slim', 'Gran Turismo 4', 'Tekken 5', 'Memory Card PS2']
  .map((query) => ({ query, kind: componentExpectedProductKind(query, 'PS2') }));
assert.deepEqual(mixedTargets.map(({ kind }) => kind), ['hardware', 'game', 'game', 'accessory']);
const mixedBoxes = [
  { boxId: 'console', boxName: 'PlayStation 2 Slim', categoryName: 'Playstation2 Consolas' },
  { boxId: 'gt4', boxName: 'Gran Turismo 4', categoryName: 'Playstation2 Jogos' },
  { boxId: 'tekken', boxName: 'Tekken 5', categoryName: 'Playstation2 Jogos' },
  { boxId: 'card', boxName: 'Memory Card PS2', categoryName: 'Playstation2 Acessórios' }
];
assert.deepEqual(mixedTargets.map(({ query, kind }) => pickMatch(query, 'PS2', mixedBoxes, kind).match?.boxId),
  ['console', 'gt4', 'tekken', 'card']);
assert.equal(pickMatch('PlayStation 2 Slim', 'PS2', [mixedBoxes[1]], 'hardware').match, null);
assert.equal(pickMatch('Gran Turismo 4 PS2', 'PS2', [{ ...mixedBoxes[0], boxName: 'PS2 Slim Gran Turismo 4 Edition' }], 'game').match, null);
assert.equal(pickMatch('Memory Card PS2', 'PS2', mixedBoxes.slice(0, 2), 'accessory').match, null);
assert.deepEqual(['Gran Turismo 4', 'Tekken 5'].map((query) => componentExpectedProductKind(query, 'PS2')), ['game', 'game'],
  'ordinary all-game bundles retain game matching');

const parsedMixed = parseBundleDescription({
  title: 'Lote PS2 completo', description: '• PlayStation 2\n• Gran Turismo 4\n• Tekken 5',
  effectiveListingPrice: 40, marketplace: 'olx'
});
const parsedMixedTargets = bundleLookupTargets(parsedMixed, 'PS2')
  .map((target) => ({ ...target, kind: componentExpectedProductKind(target.query, target.platform) }));
assert.deepEqual(parsedMixedTargets.map(({ kind }) => kind), ['hardware', 'game', 'game']);
const genericPs2Boxes = [{ ...mixedBoxes[0], boxName: 'PlayStation 2' }, ...mixedBoxes.slice(1)];
assert.deepEqual(parsedMixedTargets.map(({ query, kind }) => pickMatch(query, 'PS2', genericPs2Boxes, kind).match?.boxId),
  ['console', 'gt4', 'tekken'], 'a parsed mixed whole lot can retain full kind-compatible CeX coverage');

const parsedGbc = parseBundleDescription({
  title: 'Lote Game Boy Color completo', description: '• Game Boy Color\n• Pokémon Crystal\n• Zelda Oracle of Ages',
  effectiveListingPrice: 60, marketplace: 'olx'
});
const gbcTargets = bundleLookupTargets(parsedGbc, 'GBC')
  .map((target) => ({ ...target, kind: componentExpectedProductKind(target.query, target.platform) }));
assert.deepEqual(gbcTargets.map(({ kind }) => kind), ['hardware', 'game', 'game']);
const gbcBoxes = [
  { boxId: 'gbc', boxName: 'Game Boy Color', categoryName: 'Game Boy Color' },
  { boxId: 'crystal', boxName: 'Pokémon Crystal', categoryName: 'GameBoy Color Jogos' },
  { boxId: 'oracle', boxName: 'Zelda Oracle of Ages', categoryName: 'GameBoy Color Jogos' }
];
assert.deepEqual(gbcTargets.map(({ query, kind }) => pickMatch(query, 'GBC', gbcBoxes, kind).match?.boxId),
  ['gbc', 'crystal', 'oracle']);

// Frozen production evidence, rather than a fabricated Platinum observation.
const editionFixture = JSON.parse(await readFile(new URL('../test/fixtures/olx-budokai-platinum-transport.json', import.meta.url), 'utf8'));
const observedVisual = safeVisualComponentsForBundle(editionFixture.listingEvidence);
const budokaiTitle = 'Dragon Ball Z: Budokai Tenkaichi 3';
assert.equal(observedVisual.find((item) => item.label === budokaiTitle).edition, 'Platinum');
assert.equal(editionFixture.published.component.edition, undefined, 'published component lost the observed edition');
assert.equal(editionFixture.published.query, budokaiTitle);
assert.equal(editionFixture.published.match, null, 'the real historical lookup did not accept a match');

function editionPath(visual = observedVisual, base = parseBundleDescription({
  ...editionFixture.listing, effectiveListingPrice: editionFixture.listing.price, marketplace: 'olx'
})) {
  const bundleParse = mergeVisualBundleComponents(base, visual, editionFixture.listing.price);
  const targets = bundleLookupTargets(bundleParse, 'PS2').map((target) => ({
    ...target, expectedProductKind: componentExpectedProductKind(target.query, target.platform)
  }));
  const queueItem = queuedListing('olx', {}, {
    ...editionFixture.listing, url: 'https://example.test/edition-transport', bundleParse
  }, targets, { listings: {} }, '2026-09-10T09:33:52.547Z');
  const persisted = JSON.parse(JSON.stringify(queueItem));
  const work = fairCexLookupWork([persisted]);
  return { bundleParse, targets, queueItem: persisted, work };
}

const platinumPath = editionPath();
const platinumComponent = platinumPath.bundleParse.components.find((item) => item.title === budokaiTitle);
assert.equal(platinumComponent.edition, 'Platinum', 'visual edition must survive component normalization');
const platinumTarget = platinumPath.targets.find((item) => item.query.startsWith(budokaiTitle));
assert.equal(platinumTarget.query, `${budokaiTitle} (Platinum)`);
assert.equal(platinumTarget.expectedProductKind, 'game');
assert.ok(platinumPath.work.some(({ target }) => target.query === platinumTarget.query),
  'the real sender of CeX queries must receive the edition after queue JSON round-trip');
assert.equal(pickMatch(platinumTarget.query, 'PS2', editionFixture.catalogBoxes, 'game').match, null,
  'current catalog lacks an attested Platinum PS2 product; standard PS2/Wii products must remain rejected');

// Matcher controls are deliberately synthetic, not claimed production products.
const editionBoxes = [
  { boxId: 'synthetic-standard', boxName: budokaiTitle, categoryName: 'Playstation2 Jogos' },
  { boxId: 'synthetic-platinum', boxName: `${budokaiTitle} (Platinum)`, categoryName: 'Playstation2 Jogos' },
  { boxId: 'synthetic-essentials', boxName: `${budokaiTitle} (Essentials)`, categoryName: 'Playstation2 Jogos' }
];
assert.equal(pickMatch(platinumTarget.query, 'PS2', editionBoxes, 'game').match?.boxId, 'synthetic-platinum');
assert.equal(pickMatch(platinumTarget.query, 'PS2', editionBoxes.slice(0, 1), 'game').match, null);
for (const edition of [null, 'Unknown', 'Standard']) {
  const control = editionPath(observedVisual.map((item) => item.label === budokaiTitle ? { ...item, edition } : item));
  const target = control.targets.find((item) => item.query.startsWith(budokaiTitle));
  assert.equal(target.query, budokaiTitle, 'unknown/standard edition must not invent a branded edition');
  assert.equal(pickMatch(target.query, 'PS2', editionBoxes, 'game').match?.boxId, 'synthetic-standard');
  assert.equal(pickMatch(target.query, 'PS2', editionBoxes.slice(1), 'game').match, null);
}

const textComponentControl = editionPath(observedVisual, {
  ...platinumPath.bundleParse,
  components: platinumPath.bundleParse.components.map(({ edition, ...component }) => component)
});
assert.equal(textComponentControl.bundleParse.components.find((item) => item.title === budokaiTitle).edition, 'Platinum',
  'matching existing text components must acquire the confident visual edition too');
assert.equal(textComponentControl.targets.find((item) => item.query.startsWith(budokaiTitle)).query, platinumTarget.query);
const unknownVisual = editionPath(observedVisual.map((item) => item.label === budokaiTitle
  ? { ...item, edition: 'Unknown' } : item), platinumPath.bundleParse);
assert.equal(unknownVisual.targets.find((item) => item.query.startsWith(budokaiTitle)).query, platinumTarget.query,
  'unknown visual edition must not erase a known component edition');
const explicitEdition = bundleLookupTargets({ ...platinumPath.bundleParse,
  components: [{ ...platinumComponent, title: `${budokaiTitle} (Platinum)` }, platinumPath.bundleParse.components[0]]
}, 'PS2');
assert.equal(explicitEdition[0].query, platinumTarget.query, 'do not append an edition already in the title');
const otherEdition = bundleLookupTargets({ ...platinumPath.bundleParse,
  components: [{ ...platinumComponent, title: 'Synthetic Game', edition: "Player\'s Choice" }, platinumPath.bundleParse.components[0]]
}, 'GameCube');
assert.equal(otherEdition[0].query, "Synthetic Game (Player's Choice)", 'transport is generic across supported edition identities');
const conflictingTitle = bundleLookupTargets({ ...platinumPath.bundleParse,
  components: [{ ...platinumComponent, title: `${budokaiTitle} (Essentials)` }, platinumPath.bundleParse.components[0]]
}, 'PS2');
assert.deepEqual(conflictingTitle, [], 'title/metadata edition conflicts cannot create automatic lookup targets');

function visualEdition(edition) {
  return observedVisual.map((item) => item.label === budokaiTitle ? { ...item, edition } : item);
}
function componentEdition(edition) {
  return { ...platinumPath.bundleParse, components: platinumPath.bundleParse.components.map((item) =>
    item.title === budokaiTitle ? { ...item, edition } : item) };
}
function assertConflict(path) {
  const component = path.bundleParse.components.find((item) => item.title === budokaiTitle);
  assert.equal(component.editionConflict, true);
  assert.deepEqual(component.editionObservations, ['Essentials', 'Platinum']);
  assert.deepEqual(path.targets, [], 'unresolved conflict must block the entire bundle lookup');
  assert.deepEqual(path.work, [], 'no automatic CeX work may be scheduled for either edition');
  const restored = path.queueItem.bundleParse;
  assert.deepEqual(restored.components.find((item) => item.title === budokaiTitle).editionObservations,
    ['Essentials', 'Platinum'], 'both observations survive the actual queue JSON round-trip');
  assert.deepEqual(bundleLookupTargets(restored, 'PS2'), [], 'conflict survives persistence and lookup');
  for (const box of editionBoxes.slice(1)) {
    assert.equal(pickMatch(`${budokaiTitle} (${component.edition})`, 'PS2', [box], 'game').match, null,
      'strict matcher rejects both individual editions even with the combined evidence');
  }
  return component;
}
for (const [component, visual] of [['Platinum', 'Essentials'], ['Essentials', 'Platinum']]) {
  const path = editionPath(visualEdition(visual), componentEdition(component));
  assertConflict(path);
  assertConflict(editionPath(visualEdition('Unknown'), path.bundleParse));
}
const budokaiVisual = observedVisual.find((item) => item.label === budokaiTitle);
for (const editions of [['Platinum', 'Essentials'], ['Essentials', 'Platinum']]) {
  const observations = editions.map((edition) => ({ ...budokaiVisual, edition }));
  const direct = editionPath([...observedVisual.filter((item) => item.label !== budokaiTitle), ...observations]);
  assertConflict(direct);
  // The evidence deduplication stage must not discard the second observation.
  const original = editionFixture.listingEvidence;
  const finding = original.visualEvidence.find((item) => item.label === budokaiTitle);
  const evidence = { ...original, visualEvidence: [
    ...original.visualEvidence.filter((item) => item.label !== budokaiTitle),
    ...editions.map((edition, index) => ({ ...finding, edition, sourceImageIndex: index + 2 }))
  ] };
  const deduplicated = safeVisualComponentsForBundle(evidence);
  assertConflict(editionPath(deduplicated));
}
for (const [component, visual] of [['Platinum', 'Unknown'], ['Unknown', 'Platinum'],
  ['Platinum', 'PLATINUM'], ['PLATINUM', 'Platinum']]) {
  const path = editionPath(visualEdition(visual), componentEdition(component));
  const merged = path.bundleParse.components.find((item) => item.title === budokaiTitle);
  assert.notEqual(merged.editionConflict, true);
  const target = path.targets.find((item) => item.query.startsWith(budokaiTitle));
  assert.equal(pickMatch(target.query, 'PS2', editionBoxes, 'game').match?.boxId, 'synthetic-platinum');
}
for (const editions of [['Unknown', 'Platinum'], ['Platinum', 'Unknown'], ['Platinum', 'PLATINUM']]) {
  const original = editionFixture.listingEvidence;
  const finding = original.visualEvidence.find((item) => item.label === budokaiTitle);
  const evidence = { ...original, visualEvidence: [
    ...original.visualEvidence.filter((item) => item.label !== budokaiTitle),
    ...editions.map((edition, index) => ({ ...finding, edition, sourceImageIndex: index + 2 }))
  ] };
  const path = editionPath(safeVisualComponentsForBundle(evidence));
  const target = path.targets.find((item) => item.query.startsWith(budokaiTitle));
  assert.equal(pickMatch(target.query, 'PS2', editionBoxes, 'game').match?.boxId, 'synthetic-platinum');
}
const unsafeEdition = bundleLookupTargets({ ...platinumPath.bundleParse,
  components: [{ ...platinumComponent, edition: `Platinum ${'x'.repeat(480)}` }, platinumPath.bundleParse.components[0]]
}, 'PS2');
assert.deepEqual(unsafeEdition, [], 'the complete edition-bearing query must obey the existing query safety bound');

for (const editions of [["Player's Choice", 'Players Choice'], ['Players Choice', "Player's Choice"]]) {
  const base = { ...platinumPath.bundleParse, components: [
    { ...platinumComponent, title: 'Synthetic Game', platform: 'GameCube', edition: editions[0] },
    platinumPath.bundleParse.components[0]
  ] };
  const merged = mergeVisualBundleComponents(base, [{ label: 'Synthetic Game', platform: 'GameCube',
    edition: editions[1], confidence: 0.99 }], 60);
  const target = bundleLookupTargets(merged, 'GameCube')[0];
  assert.equal(pickMatch(target.query, 'GameCube', [{ boxId: 'equivalent-edition',
    boxName: "Synthetic Game (Player's Choice)", categoryName: 'GameCube Jogos' }], 'game').match?.boxId,
  'equivalent-edition', 'equivalent edition spellings keep automatic lookup valid');
}

console.log('Structured bundle valuation-path and real Platinum transport regression passed.');
