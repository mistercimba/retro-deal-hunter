import assert from 'node:assert/strict';
import { freshVintedToValue } from './vinted-fresh-valuation.mjs';

const box = (boxId, boxName, platform, categoryName, sellPrice) => ({
  boxId, boxName, platform, categoryName, sellPrice, cashPrice: sellPrice / 2, exchangePrice: sellPrice * 0.6, online: true, stores: []
});
const games = [
  box('sw1', 'Splatoon 3', 'Switch', 'Switch Jogos', 35),
  box('sw2', 'A.O.T. 2', 'Switch', 'Switch Jogos', 42),
  box('ds1', 'Castlevania Order of Ecclesia', 'DS', 'Nintendo DS Jogos', 95),
  box('ps1', 'Rayman', 'PS1', 'Playstation1 Jogos', 32)
];
const byPlatform = new Map();
for (const game of games) byPlatform.set(game.platform, [...(byPlatform.get(game.platform) ?? []), game]);
// Days old on purpose: a stale catalog still works as a hint.
const catalog = { generatedAt: '2026-12-16T06:54:00.000Z', byPlatform };
const now = new Date('2026-12-22T09:20:00.000Z');

const row = (listingId, title, platform, price, extra = {}) => ({
  key: `vinted:${listingId}`, listingId, title, platform, price, currency: 'EUR', category: platform,
  confidence: 'high', isBundle: false, changeType: 'new', url: `https://www.vinted.pt/items/${listingId}`, ...extra
});
const delta = { items: [
  row('1', 'Splatoon 3 Nintendo Switch', 'Switch', 15),
  row('2', 'Castlevania Order of Ecclesia Nintendo DS', 'DS', 30),
  row('3', 'Splatoon 3 Nintendo Switch', 'Switch', 33),
  row('4', 'Lote Splatoon 3 Nintendo Switch', 'Switch', 10),
  row('5', 'Splatoon 3 Nintendo Switch', 'Switch', 10, { isBundle: true }),
  row('6', 'Splatoon 3 Nintendo Switch japonês', 'Switch', 10),
  row('7', 'Cámara Nintendo Switch 2', 'Switch', 10),
  row('8', 'Splatoon 3', 'Switch', 10, { confidence: 'low' }),
  row('9', 'Splatoon 3 Nintendo Switch', 'Switch', 10, { changeType: 'updated' }),
  row('10', 'Rayman PS1', 'PS1', 5),
  row('11', 'Um jogo que a CeX não tem', 'Switch', 1),
  row('12', 'Splatoon 3 Nintendo Switch', 'Switch', 12)
] };
const ids = (options = {}) => freshVintedToValue(delta, catalog, { now, ...options }).map((raw) => raw.candidate.id);

assert.deepEqual(ids(), ['2', '12', '1'],
  'any console, Switch included; best ratio first; no lots, Japanese, peripherals, dear, unknown or unknown-condition disc games');
assert.deepEqual(ids({ max: 1 }), ['2'], 'the cap keeps the best candidate');
assert.deepEqual(ids({ max: 0 }), []);
assert.deepEqual(ids({ reviewedIds: new Set(['2']) }), ['12', '1'], 'a listing already in the review is not valued twice');
assert.deepEqual(freshVintedToValue(delta, null, { now }), [], 'no catalog, no hint, no extra request');
assert.deepEqual(freshVintedToValue(null, catalog, { now }), []);

const [first] = freshVintedToValue(delta, catalog, { now });
assert.equal(first.candidate.price, 30);
assert.equal(first.candidate.triage.isBundle, false);
assert.equal('match' in first.candidate, false, 'the stale catalog price never travels as a reference');

console.log('Vinted fresh valuation tests passed.');
