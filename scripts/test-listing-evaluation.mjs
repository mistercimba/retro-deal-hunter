// Listing evaluation for the Discord alerts (#30): real listings and their stored valuation.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { evaluateListing, evaluationLine, listingContents, lotSummary } from './listing-evaluation.mjs';

// What is for sale, from the title.
assert.equal(listingContents('NES The Legend of Zelda handleiding'), 'manual');
assert.equal(listingContents('Manual Super Mario 64 N64'), 'manual');
assert.equal(listingContents('Só caixa Zelda Ocarina of Time N64'), 'box');
assert.equal(listingContents('Caixa sem jogo Pokemon Red'), 'box');
assert.equal(listingContents('Zelda Majora\'s Mask – Nintendo 64 JAP'), 'japanese');
assert.equal(listingContents('Pack Zelda Oracle seasons/ages GBC. Funda expositora'), 'with-accessory');
assert.equal(listingContents('Pokemon Yellow completo caixa e manual'), 'complete');
assert.equal(listingContents('Metroid Fusion GBA CIB'), 'complete');
assert.equal(listingContents('Zelda Minish Cap sem caixa'), 'loose');
assert.equal(listingContents('Zelda Minish Cap', 'Só o cartucho, testado.'), 'loose');
assert.equal(listingContents('Jogo Zelda Twilight Princess com manual'), 'unknown');
assert.equal(listingContents('Nintendo GBA Zelda The Minish Cap'), 'unknown');
assert.equal(listingContents('Zelda Tears of The Kingdom Novo Selado - Nintendo Switch 2'), 'sealed');
assert.equal(listingContents('Conjunto de 4 Quadros Super Mario e Zelda'), 'with-accessory');

// Real listings (data/cex-review.json, 10/12/2026).
const { items } = JSON.parse(await fs.readFile(new URL('../test/fixtures/listing-evaluation-cases.json', import.meta.url), 'utf8'));
const byId = Object.fromEntries(items.map((item) => [item.id, item]));
const verdict = (id) => evaluateListing(byId[id], byId[id]);

// The four false "deals" of 10/12 are never a good deal.
assert.equal(verdict('11106366538').verdict, 'check', 'manual only (handleiding)');
assert.equal(verdict('10923596984').verdict, 'check', 'pack with a display case');
assert.equal(verdict('11147148377').verdict, 'check', 'Japanese Majora\'s Mask');
assert.equal(verdict('11117176486').verdict, 'check', 'Japanese Oracle of Seasons');
assert.match(evaluationLine(verdict('11106366538')), /só o manual/);

// Real good deals: at or below what CeX pays in cash.
const minish = verdict('11072532404');
assert.equal(minish.verdict, 'good');
assert.equal(minish.referenceLabel, 'preço de venda CeX');
assert.equal(minish.deltaPct, -74);
assert.match(evaluationLine(minish), /vale ~58 € \(preço de venda CeX\) · CeX paga 31 € em dinheiro · −74%/);

// Lots: units, price per game and the most valuable recognised games.
const castlevania = verdict('11069634803');
assert.equal(castlevania.verdict, 'good');
assert.deepEqual(castlevania.lot, { units: 2, perGameEur: 10, recognised: [{ title: 'Castlevania Legends', valueEur: 140 }, { title: "Castlevania II: Belmont's Revenge", valueEur: 70 }] });
assert.match(evaluationLine(castlevania), /^2 jogos · 10 € por jogo · reconhecidos: Castlevania Legends \(~140 €\)/);
assert.equal(verdict('11089473062').verdict, 'fair', '3DS pack at 50 € vs CeX 90 € shelf / 30 € cash');

// PriceCharting PAL wins over CeX when the Hunter has it.
const botw = verdict('IDJKfx5');
assert.match(botw.referenceLabel, /^PriceCharting PAL/);

// Never a guessed verdict: no stored valuation → unrated.
assert.equal(evaluateListing({ title: 'Zelda Minish Cap GBA', price: 20 }, null).verdict, 'unrated');
assert.equal(evaluationLine(evaluateListing({ title: 'Zelda Minish Cap GBA', price: 20 }, null)), 'sem avaliação ainda', 'an unknown, unrated listing gets one short line');
assert.equal(evaluateListing({ title: 'Zelda Minish Cap GBA', price: 80 }, { valuation: { cex: { identitySellTotal: 58, identityCashTotal: 31 }, pricecharting: {} } }).verdict, 'expensive');
assert.equal(lotSummary({ bundleParse: { signals: { totalUnits: 1 } } }, 10), null, 'one item is not a lot');

console.log(`Listing evaluation: ${items.length} real listings checked.`);

// The shortlist uses the same reading (#30, step 3): the false deals of 10/12 stop being deals,
// real deals keep their class. Full stored valuations, so scoreDeal runs as in production.
{
  const { scoreDeal } = await import('./deal-score.mjs');
  const full = JSON.parse(await fs.readFile(new URL('../test/fixtures/deal-contents-guard-cases.json', import.meta.url), 'utf8')).items;
  const fullById = Object.fromEntries(full.map((item) => [String(item.id), item]));
  const score = (id) => scoreDeal({ listing: fullById[id], valuation: fullById[id].valuation });
  for (const id of ['11106366538', '11147148377', '11117176486', '10372960870']) {
    assert.equal(fullById[id].dealScore.class === 'Pass', false, `${id} was a deal before the guard`);
    assert.equal(score(id).class, 'Pass', `${fullById[id].title} is not a deal`);
  }
  assert.equal(score('10923596984').class, '👀 Watch', 'a pack naming a display case is only worth a look');
  assert.match(score('11106366538').warnings.join(' '), /manual only, not the game/);
  assert.equal(score('11106366538').signals.listingContents, 'manual');
  for (const id of ['11072532404', '11069634803']) assert.equal(score(id).class, fullById[id].dealScore.class, `${fullById[id].title} keeps its class`);
}
console.log('Shortlist contents guard tests passed.');

// Stored listings are scored again with the current policy when the report is composed (#30):
// a scoring fix reaches listings valued in earlier runs at once.
{
  const { buildMarketplaceValuationReportView } = await import('./marketplace-valuation-report-view.mjs');
  const { MARKETPLACE_VALUATION_OBSERVATION_VERSION } = await import('./marketplace-valuation-queue.mjs');
  const { VALUATION_REPORT_POLICY_VERSION } = await import('./valuation-report-policy.mjs');
  const full = JSON.parse(await fs.readFile(new URL('../test/fixtures/deal-contents-guard-cases.json', import.meta.url), 'utf8')).items;
  const snapshots = Object.fromEntries(full.map((listing) => [`${listing.source}:${listing.id}`, {
    state: 'fully-valued', observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION, observationFingerprint: 'stored',
    valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION, listing,
  }]));
  const view = buildMarketplaceValuationReportView({ currentListings: [], valuationQueue: { items: {}, snapshots }, feedback: {} });
  const classOf = (id) => view.find((listing) => String(listing.id) === id)?.dealScore?.class;
  assert.equal(full.find((listing) => String(listing.id) === '11106366538').dealScore.class, '🔥 GRANDA BLAST', 'stored with the old score');
  assert.equal(classOf('11106366538'), 'Pass', 'rescored: manual only');
  assert.equal(classOf('10923596984'), '👀 Watch', 'rescored: names a display case');
  assert.equal(classOf('11072532404'), full.find((listing) => String(listing.id) === '11072532404').dealScore.class, 'a real deal keeps its class');
}
console.log('Report view rescoring tests passed.');
