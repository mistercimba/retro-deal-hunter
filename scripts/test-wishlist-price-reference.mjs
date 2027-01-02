import assert from 'node:assert/strict';
import { buildOlxDigest, buildVintedDigest, compileWishlist } from './discord-digest.mjs';
import { cexPrices, compactTitle, createCexReference, loadCexReference, priceForState } from './wishlist-price-reference.mjs';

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
// CeX's own way of writing a name (#78).
{
  const states = (name, platform, cib, boxed, loose) => [box(`${name}, + Manual, Caixa`, platform, cib), box(`${name}, Sem Manual, Caixa`, platform, boxed), ...(loose ? [box(`${name}, Sem Caixa`, platform, loose)] : [])];
  const shop = { byPlatform: new Map([
    ['NES', [...states('Duck Tales', 'NES', 45, 42, 18), ...states('Duck Tales 2', 'NES', 210, 155, 72)]],
    ['GBA', [...states('Astroboy, Omega Factor', 'GBA', 80, 70, 45), box('Astroboy, Omega Factor, Perfeito', 'GBA', 90), ...states('Final Fantasy I & II (1&2)', 'GBA', 65, 50, 42), ...states('Castlevania', 'GBA', 98, 95, 32), ...states('Castlevania - Aria of Sorrow', 'GBA', 330, 260, 75)]],
    ['GBC', states('Stranded Kids', 'GBC', 115, 105, 95)],
    ['N64', [box('Perfect Dark (18), Sem Caixa (Exp. Pak Game)', 'N64', 18), box('Perfect Dark (18), + Manual, Caixa (Exp. Pak Game)', 'N64', 30)]],
    ['PS1', [...states('Gran Turismo 2: The Real Driving Simulator (2 Discos)', 'PS1', 42, 40), box('Gran Turismo 2: The Real Driving Sim (2 Discos) Plat. Ed, + Manual, Caixa', 'PS1', 38),
      ...states('Gran Turismo: The Real Driving Simulator', 'PS1', 42, 32), box('Legend Of Dragoon (4 Discos), + 2x Manuals, Caixa', 'PS1', 160), ...states('Parasite Eve: One', 'PS1', 10, 9)]],
    ['Wii', [box('Mario Kart Wii (Cardboard Sleeve)', 'Wii', 18), box('Mario Kart Wii (Solo Jogo, Normal DVD Case)', 'Wii', 28)]],
  ]) };
  const price = (title, platform, options) => cexPrices({ title, platform }, shop, options);
  assert.equal(compactTitle('The Legend of Dragoon (PAL)'), compactTitle('Legend Of Dragoon, The'));
  assert.deepEqual(price('DuckTales', 'nes'), { CIB: 45, BoxedNoManual: 42, Loose: 18 }, 'not the sequel');
  assert.deepEqual(price('DuckTales 2', 'nes'), { CIB: 210, BoxedNoManual: 155, Loose: 72 });
  assert.deepEqual(price('Astro Boy: Omega Factor', 'gba'), { CIB: 80, BoxedNoManual: 70, Loose: 45 }, 'the mint copy is not a reference');
  assert.deepEqual(price('Final Fantasy I & II: Dawn of Souls', 'gba'), { CIB: 65, BoxedNoManual: 50, Loose: 42 });
  assert.deepEqual(price('Castlevania: Circle of the Moon', 'gba'), { CIB: 98, BoxedNoManual: 95, Loose: 32 });
  assert.deepEqual(price('Survival Kids', 'gbc'), { CIB: 115, BoxedNoManual: 105, Loose: 95 });
  assert.deepEqual(price('Perfect Dark', 'n64'), { Loose: 18, CIB: 30 });
  assert.deepEqual(price('The Legend of Dragoon', 'ps1'), { CIB: 160 });
  assert.deepEqual(price('Gran Turismo 2', 'ps1'), { CIB: 42, BoxedNoManual: 40 });
  assert.deepEqual(price('Gran Turismo 2', 'ps1', { platinum: true }), { CIB: 38 });
  assert.deepEqual(price('Mario Kart Wii', 'wii'), { any: 28 }, 'not the cardboard sleeve');
  assert.equal(price('Gran Turismo 3', 'ps1'), null, 'another number is another game');
  const read = createCexReference(shop);
  assert.deepEqual([read({ title: 'Gran Turismo 2', platform: 'ps1' }, 'Gran Turismo 2 completo'), read({ title: 'Gran Turismo 2', platform: 'ps1' }, 'Gran Turismo 2 Platinum completo')], [42, 38]);
}
console.log('PASS Wishlist price limit: owner ceiling, CeX price by state, unlisted games');
