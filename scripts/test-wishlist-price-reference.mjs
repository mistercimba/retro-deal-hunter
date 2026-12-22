import assert from 'node:assert/strict';
import { buildOlxDigest, buildVintedDigest, compileWishlist } from './discord-digest.mjs';
import { cexPrices, createCexReference, loadCexReference, priceForState } from './wishlist-price-reference.mjs';

const box = (boxName, platform, sellPrice, productKind = 'game') => ({ boxId: boxName, boxName, platform, sellPrice, productKind, categoryName: `${platform} Jogos` });
const catalog = { byPlatform: new Map([
  ['NES', [box('Battletoads, + Manual, Caixa', 'NES', 115), box('Battletoads, Sem Caixa', 'NES', 42), box('Battletoads, Sem Manual, Caixa', 'NES', 98), box('Castlevania, Sem Caixa', 'NES', 55)]],
  ['Switch', [box('Splatoon 3', 'Switch', 38)]],
]) };
const [toads, splatoon, unlisted, capped] = compileWishlist([
  { title: 'Battletoads (PAL)', platform: 'NES', ceilingEur: null }, { title: 'Splatoon 3', platform: 'Nintendo Switch', ceilingEur: null },
  { title: 'Gimmick', platform: 'NES', ceilingEur: null }, { title: 'Castlevania', platform: 'NES', ceilingEur: 30 },
]);

// Prices by state, and the lowest when the listing does not say.
assert.deepEqual(cexPrices(toads, catalog), { CIB: 115, Loose: 42, BoxedNoManual: 98 });
assert.deepEqual(cexPrices(splatoon, catalog), { any: 38 });
assert.equal(cexPrices(unlisted, catalog), null);
assert.equal(cexPrices({ title: 'Battletoads', platform: 'md' }, catalog), null, 'CeX PT catalog has no Mega Drive');
const prices = cexPrices(toads, catalog);
assert.deepEqual([priceForState(prices, 'CIB'), priceForState(prices, 'New'), priceForState(prices, 'BoxedNoManual'), priceForState(prices, 'Loose'), priceForState(prices, null), priceForState(null, 'CIB')], [115, 115, 98, 42, 42, null]);
assert.equal(await loadCexReference('/nonexistent/catalog.json'), null);

// Digest: owner's ceiling first, else CeX, else shown and marked.
const runStartedAt = '2026-12-22T09:30:00.000Z', generatedAt = '2026-12-22T09:31:00.000Z';
const wishlist = [toads, splatoon, unlisted, capped];
const reference = createCexReference(catalog);
const rows = [
  ['Battletoads NES', 'NES', 40], ['Battletoads NES cartucho', 'NES', 60], ['Battletoads NES completo com caixa e manual', 'NES', 90],
  ['Splatoon 3 Switch', 'Switch', 45], ['Gimmick NES', 'NES', 300], ['Castlevania NES', 'NES', 50],
];
const delta = { meta: { generatedAt }, items: rows.map(([title, platform, price], i) => ({ changeType: 'new', listingId: `${i}`, url: `https://www.vinted.pt/items/${i}`, title, platform, price })) };
const digest = buildVintedDigest({ delta, priceDrops: null, runStartedAt, wishlist, reference });
assert.equal(digest.split('\n').length, 4);
assert.match(digest, /\*\*40 €\*\* \(CeX 42 €\)/);
assert.match(digest, /\*\*90 €\*\* \(CeX 115 €\)/);
assert.match(digest, /\*\*300 €\*\* \(sem preço CeX\)/);
assert.doesNotMatch(digest, /60 €|45 €|50 €/, 'above CeX, or above the owner\'s ceiling even if below CeX');
assert.equal(buildVintedDigest({ delta, priceDrops: null, runStartedAt, wishlist }).split('\n').length, 6, 'without the catalog only ceilings apply');

// Price drops follow the same limit; OLX reads the state in the description.
const drop = (price) => buildVintedDigest({ delta: { meta: { generatedAt }, items: [] }, runStartedAt, wishlist, reference,
  priceDrops: { meta: { generatedAt }, items: [{ id: '9', title: 'Splatoon 3', platform: 'Switch', previousPrice: 60, price, url: 'https://www.vinted.pt/items/9' }] } });
assert.match(drop(35), /60 € → \*\*35 €\*\* \(CeX 38 €\)/);
assert.equal(drop(45), '');
const olx = (description) => buildOlxDigest({ candidates: { meta: { generatedAt }, items: [{ id: 'A', title: 'Battletoads NES', description, platform: 'NES', price: 90, fetchedAt: generatedAt, url: 'https://www.olx.pt/a' }] }, priceDrops: null, runStartedAt, wishlist, reference });
assert.match(olx('Completo, com caixa e manual.'), /\(CeX 115 €\)/);
assert.equal(olx('Só o cartucho.'), '');
console.log('PASS Wishlist price limit: owner ceiling, CeX price by state, unlisted games');
