import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  BUNDLE_PARSER_POLICY_VERSION,
  bundleLookupTargets,
  bundleParseIsValuable,
  parseBundleDescription
} from './bundle-parser.mjs';
import {
  MAX_MARKETPLACE_VALUATION_QUERY_BYTES,
  canonicalValuationTargets,
  marketplaceValuationQueryIsSafe
} from './marketplace-valuation-targets.mjs';
import { normalizeMarketplaceValuationQueue, terminalBeforeLookup } from './marketplace-valuation-queue.mjs';

assert.equal(BUNDLE_PARSER_POLICY_VERSION, 'v5');

const fixtures = JSON.parse(await fs.readFile(new URL('../test/fixtures/bundle-descriptions.json', import.meta.url)));
for (const fixture of fixtures) {
  const result = parseBundleDescription(fixture);
  assert.equal(result.saleMode, fixture.mode, fixture.name);
  assert.equal(result.format, fixture.format, fixture.name);
  assert.deepEqual(result.components.map(({ title }) => title), fixture.titles, fixture.name);
  assert.equal(result.marketplace, fixture.marketplace, fixture.name);
  assert.equal(result.effectiveListingPrice, fixture.effectiveListingPrice, fixture.name);
}

const ps2Lot = parseBundleDescription(fixtures.find(({ name }) => name === 'title-led seven-game PS2 lot'));
assert.equal(ps2Lot.evidence.positive.titleLedLot, true);
assert.equal(ps2Lot.evidence.positive.explicitQuantityInventory, 7);
assert.equal(ps2Lot.evidence.positive.componentListMatchesTitle, true);

for (const name of ['seller catalogue with individual prices', 'partly sold lot', 'mixed whole-lot and per-item contradiction']) {
  const result = parseBundleDescription(fixtures.find((fixture) => fixture.name === name));
  assert.equal(bundleParseIsValuable(result), false, `${name} cannot be valued as a whole lot`);
  assert.ok(result.evidence.negative.length > 0, `${name} records overriding negative evidence`);
}

const semicolon = parseBundleDescription(fixtures[1]);
assert.equal(semicolon.components[1].quantity, 2);
assert.equal(bundleParseIsValuable(semicolon), true);
assert.equal(bundleParseIsValuable(parseBundleDescription(fixtures[2])), false);
assert.equal(bundleParseIsValuable(parseBundleDescription({ title: 'Games for sale', description: '', effectiveListingPrice: 10, marketplace: 'vinted' })), false);

for (const catalogue of [
  'Lote completo. Venda à unidade. • Mario Kart DS • Zelda Phantom Hourglass',
  'Lote completo. Preço por jogo. • Game A • Game B',
  'Lote completo. Lista de preços. • Game A • Game B',
  'Lote completo. A partir de €5. • Game A • Game B'
]) {
  const result = parseBundleDescription({ title: 'Lote de 2 jogos', description: catalogue, effectiveListingPrice: 20, marketplace: 'olx' });
  assert.equal(result.saleMode, 'per-item', catalogue);
  assert.equal(bundleParseIsValuable(result), false, `catalogue must not be summed: ${catalogue}`);
  assert.match(result.warnings.join(' '), /overrides whole-lot/);
}

const genuineLot = parseBundleDescription({ title: 'Lote de 2 jogos', description: 'Tudo por €50 • Game A • Game B', effectiveListingPrice: 50, marketplace: 'olx' });
assert.equal(genuineLot.saleMode, 'whole-lot');
assert.equal(bundleParseIsValuable(genuineLot), true);
assert.equal(genuineLot.truncated, false);
assert.equal(genuineLot.parsedComponentCount, 2);

for (const [label, price] of [['missing', undefined], ['null', null], ['empty string', '']]) {
  const input = { title: 'Lote de 2 jogos', description: '• Game A • Game B', marketplace: 'olx' };
  if (label !== 'missing') input.effectiveListingPrice = price;
  const result = parseBundleDescription(input);
  assert.equal(result.effectiveListingPrice, null, `${label} price is not coerced to zero`);
  assert.notEqual(result.saleMode, 'whole-lot', `${label} price cannot establish a whole-lot sale`);
  assert.equal(bundleParseIsValuable(result), false, `${label} price cannot make a lot valuable`);
}

const soldTogether = parseBundleDescription({
  title: 'Games collection',
  description: 'Sold only together\n• Game A\n• Game B',
  effectiveListingPrice: 40,
  marketplace: 'vinted'
});
assert.equal(soldTogether.saleMode, 'whole-lot');
assert.equal(bundleParseIsValuable(soldTogether), true);
assert.doesNotMatch(soldTogether.evidence.negative.join(' '), /sold-component/);

const soldComponent = parseBundleDescription({
  title: 'Lote de 3 jogos',
  description: '• Game A\n• Game B - SOLD\n• Game C',
  effectiveListingPrice: 30,
  marketplace: 'vinted'
});
assert.equal(soldComponent.saleMode, 'per-item');
assert.equal(bundleParseIsValuable(soldComponent), false);
assert.ok(soldComponent.evidence.negative.includes('reserved-or-sold-component'));

const lotWithShipping = parseBundleDescription({
  title: 'Lote de 2 jogos',
  description: 'Tudo por €50\n• Game A\n• Game B\nPortes €5',
  effectiveListingPrice: 50,
  marketplace: 'olx'
});
assert.equal(lotWithShipping.saleMode, 'whole-lot');
assert.equal(bundleParseIsValuable(lotWithShipping), true);
assert.doesNotMatch(lotWithShipping.evidence.negative.join(' '), /component-specific-price/);

const oneComponentPrice = parseBundleDescription({
  title: 'Lote de 2 jogos',
  description: 'Game A €20\nGame B',
  effectiveListingPrice: 35,
  marketplace: 'olx'
});
assert.equal(oneComponentPrice.saleMode, 'per-item');
assert.equal(bundleParseIsValuable(oneComponentPrice), false);
assert.ok(oneComponentPrice.evidence.negative.includes('component-specific-price'));

const componentPrices = parseBundleDescription({
  title: 'Jogos disponíveis',
  description: 'Game A €20\nGame B €30',
  effectiveListingPrice: 20,
  marketplace: 'olx'
});
assert.equal(componentPrices.saleMode, 'per-item');
assert.equal(bundleParseIsValuable(componentPrices), false);
assert.ok(componentPrices.evidence.negative.includes('component-specific-price'));

for (const title of ['PlayStation 2 jogos', 'PlayStation 1 jogos', 'Nintendo 64 jogos']) {
  const result = parseBundleDescription({
    title,
    description: '• Game A\n• Game B',
    effectiveListingPrice: 30,
    marketplace: 'olx'
  });
  assert.equal(result.evidence.positive.explicitQuantityInventory, null, `${title} model number is not inventory quantity`);
  assert.notEqual(result.saleMode, 'whole-lot', `${title} cannot establish whole-lot status`);
  assert.equal(bundleParseIsValuable(result), false, `${title} cannot become valuable with two matching components`);
}

for (const [title, quantity] of [
  ['Lote de 7 jogos PS2', 7], ['Lote 7 jogos PS2', 7], ['Pack com 4 jogos', 4], ['Pack 4 jogos', 4],
  ['12 jogos PS1', 12], ['Coleção 12 jogos PS1', 12], ['Coleção de 12 jogos PS1', 12],
  ['Coleção Jogos PlayStation 1 Originais – 12 Jogos', 12]
]) {
  const result = parseBundleDescription({ title, description: '', effectiveListingPrice: 30, marketplace: 'olx' });
  assert.equal(result.evidence.positive.explicitQuantityInventory, quantity, `${title} retains explicit inventory evidence`);
}

const games = (count) => Array.from({ length: count }, (_, index) => `Game ${index + 1}`).join(' • ');
const incompleteTenGameLot = parseBundleDescription({ title: 'Lote 10 jogos PS2', description: games(3), effectiveListingPrice: 50, marketplace: 'olx' });
assert.equal(incompleteTenGameLot.evidence.positive.componentListMatchesTitle, false);
assert.equal(bundleParseIsValuable(incompleteTenGameLot), false);

for (const [title, count] of [['Lote 10 jogos PS2', 10], ['Coleção de 12 jogos PS1', 12]]) {
  const result = parseBundleDescription({ title, description: games(count), effectiveListingPrice: 50, marketplace: 'olx' });
  assert.equal(result.evidence.positive.componentListMatchesTitle, true, title);
  assert.equal(result.saleMode, 'whole-lot', title);
  assert.equal(bundleParseIsValuable(result), true, title);
}

const mixedFixture = parseBundleDescription(fixtures.find(({ name }) => name === 'mixed whole-lot and per-item contradiction'));
assert.equal(mixedFixture.saleMode, 'per-item');
assert.equal(bundleParseIsValuable(mixedFixture), false);

const oversizedLot = parseBundleDescription({ title: 'Lote de 21 jogos', description: `Tudo por €100 • ${Array.from({ length: 21 }, (_, index) => `Game ${index + 1}`).join(' • ')}`, effectiveListingPrice: 100, marketplace: 'olx' });
assert.equal(oversizedLot.parsedComponentCount, 21);
assert.equal(oversizedLot.components.length, 20, 'request safety limit remains 20 components');
assert.equal(oversizedLot.truncated, true, 'the omitted component is explicit in parser output');
assert.match(oversizedLot.warnings.join(' '), /truncated/i);
assert.equal(bundleParseIsValuable(oversizedLot), false, 'an incomplete component set cannot be valued as a whole lot');

// Regression: seller boilerplate must not become a third fake component and
// poison a valid declared two-game lot.
const boilerplateLot = parseBundleDescription({
  title: 'Lote de 2 jogos PS2',
  description: '• Gran Turismo 4\n• Tekken 5\n• Veja os meus outros anúncios no perfil',
  effectiveListingPrice: 20,
  marketplace: 'olx'
});
assert.deepEqual(boilerplateLot.components.map(({ title }) => title), ['Gran Turismo 4', 'Tekken 5']);
assert.equal(boilerplateLot.evidence.positive.componentListMatchesTitle, true);
assert.equal(bundleParseIsValuable(boilerplateLot), true);
assert.deepEqual(bundleLookupTargets(boilerplateLot, 'PS2').map(({ query }) => query), ['Gran Turismo 4', 'Tekken 5']);

// Regression: the CeX backend rejects query strings at 512 bytes. Long seller
// prose is not a product identity and must be removed rather than truncated.
const longSellerProse = `Descrição do lote ${'com muitos detalhes sobre entrega estado fotos e outros anúncios '.repeat(12)}`;
assert.ok(Buffer.byteLength(longSellerProse, 'utf8') >= MAX_MARKETPLACE_VALUATION_QUERY_BYTES);
assert.equal(marketplaceValuationQueryIsSafe(longSellerProse), false);
const longNoiseLot = parseBundleDescription({
  title: 'Lote de 2 jogos PS2',
  description: `• Gran Turismo 4\n• Tekken 5\n• ${longSellerProse}`,
  effectiveListingPrice: 20,
  marketplace: 'olx'
});
assert.deepEqual(longNoiseLot.components.map(({ title }) => title), ['Gran Turismo 4', 'Tekken 5']);
assert.equal(bundleParseIsValuable(longNoiseLot), true);
assert.ok(bundleLookupTargets(longNoiseLot, 'PS2')
  .every(({ query }) => Buffer.byteLength(query, 'utf8') < MAX_MARKETPLACE_VALUATION_QUERY_BYTES));

// Persisted pre-v5 debt is repaired fail-closed too. Never silently value only
// the safe subset of an old component set: retire it and let fresh discovery
// rebuild the lot under the current parser policy.
const legacyNoisyBundle = {
  key: 'olx:legacy-noisy-bundle',
  source: 'olx',
  listingId: 'legacy-noisy-bundle',
  title: 'Lote de 2 jogos PS2',
  platform: 'PS2',
  askingPrice: 20,
  isBundle: true,
  firstQueuedAt: '2026-09-07T00:00:00Z',
  observationFingerprint: 'legacy-noisy-bundle-fingerprint',
  bundleTargets: [
    { query: 'Gran Turismo 4', platform: 'PS2', quantity: 1, expectedProductKind: 'game' },
    { query: longSellerProse, platform: 'PS2', quantity: 1, expectedProductKind: 'game' }
  ],
  retry: {
    state: 'transient-http-error',
    attempts: 2,
    reasonAttempts: { 'transient-http-error': 2 },
    lastAttemptAt: '2026-09-07T12:00:00Z',
    nextEligibleRetryAt: null,
    previousCexExactCount: 0,
    coverageVectorEstablished: true
  }
};
assert.deepEqual(canonicalValuationTargets(legacyNoisyBundle, legacyNoisyBundle.bundleTargets), []);
const repairedQueue = normalizeMarketplaceValuationQueue({
  version: 5,
  items: { [legacyNoisyBundle.key]: legacyNoisyBundle },
  snapshots: {}
});
assert.deepEqual(repairedQueue.items[legacyNoisyBundle.key].bundleTargets, []);
assert.equal(repairedQueue.items[legacyNoisyBundle.key].retry.state, 'pending');
assert.equal(repairedQueue.items[legacyNoisyBundle.key].retry.attempts, 0);
assert.equal(terminalBeforeLookup(repairedQueue.items[legacyNoisyBundle.key], { listings: {} }), 'deliberately-unknown');

console.log('Bundle parser fixture tests passed.');
