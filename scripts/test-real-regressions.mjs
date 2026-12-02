import assert from 'node:assert/strict';
import { dealType, inferPlatform, looksLikeConsoleTitle } from './search-olx.mjs';
import { qualityRejectReason } from './olx-quality-filter.mjs';
import { parseListingSemantics } from './semantic-listing-parser.mjs';
import { detectMeaningfulPriceDrop } from './marketplace-price-drop.mjs';
import { compareDeals, scoreDeal } from './deal-score.mjs';
import { isCexScoutGameCandidate } from './cex-value-scout-filter.mjs';

function olx(title, description = '', price = 20) {
  return { title, description, price };
}

// Real OLX regressions: explicit game titles must not become hardware leads.
const batman = olx('PS2 - Batman Begins');
assert.equal(inferPlatform(batman), 'PS2');
assert.equal(looksLikeConsoleTitle(batman.title, 'PS2'), false);
assert.equal(dealType(batman, 'PS2'), 'Single');

for (const [title, platform] of [
  ['Sega Master System - Bank Panic', 'Master System'],
  ['Nintendo Wii - We Dance', 'Wii']
]) {
  const item = olx(title);
  assert.equal(inferPlatform(item), platform);
  assert.equal(looksLikeConsoleTitle(title, platform), false, `${title} must be classified as a game.`);
  assert.equal(dealType(item, platform), 'Single');
}

// Real-title controls for valuation safety: flash carts and loose paperwork are
// inventory in their own right, not games that can be matched to CeX values.
for (const item of [
  { ...olx('Everdrive N8 para Nintendo NES'), platform: 'NES', dealType: 'Single', rejectReasons: [] },
  { ...olx('Cartão R4 para Nintendo DS com jogos'), platform: 'DS', dealType: 'Bundle', rejectReasons: [] },
  { ...olx('Bateria para Nintendo Game Boy Advance SP'), platform: 'GBA SP', dealType: 'Single', rejectReasons: [] },
  { ...olx('Folheto de instruções Nintendo GameCube'), platform: 'GameCube', dealType: 'Single', rejectReasons: [] },
  { ...olx('Raspberry Pi 4 RetroPie com 10000 jogos NES SNES Mega Drive'), platform: 'SNES', dealType: 'Bundle', rejectReasons: [] },
  { ...olx('Batocera Recalbox retro gaming box'), platform: 'NES', dealType: 'Single', rejectReasons: [] }
]) {
  assert.ok(qualityRejectReason(item), `Expected non-game output to be rejected: ${item.title}`);
}

const jogoDs = olx('Jogo Nintendo DS - Professor Layton e a Vila Misteriosa', 'Veja os meus outros jogos.');
assert.equal(looksLikeConsoleTitle(jogoDs.title, 'DS'), false);
assert.equal(dealType(jogoDs, 'DS'), 'Single');

const pspFromDsSearch = olx('Jogo PSP - Daxter', 'Resultado encontrado pela pesquisa jogos Nintendo DS.');
assert.equal(inferPlatform(pspFromDsSearch), null, 'Explicit PSP title must override a weaker DS query mention.');
for (const title of ['FIFA 14 PSP', 'PES 2014 PSP']) {
  assert.equal(inferPlatform(olx(title, 'Jogos Nintendo DS e PS2 nos restantes anúncios.')), null,
    `${title}: explicit PSP evidence must override supported-platform description context.`);
}

// Positive controls: physical lots and console-plus-game offers remain targets.
assert.equal(dealType(olx('Lote de 5 jogos Nintendo DS'), 'DS'), 'Bundle');
assert.equal(dealType(olx('Nintendo Wii com 3 jogos'), 'Wii'), 'Bundle');

const pcPirates = olx(
  'Jogo PC - Pirates of the Caribbean: The Legend of Jack Sparrow',
  'Veja também os meus jogos para GameCube.'
);
assert.equal(inferPlatform(pcPirates), null, 'Explicit PC title must beat weak GameCube description context.');
assert.match(
  qualityRejectReason({ ...pcPirates, platform: 'GameCube', dealType: 'Single', rejectReasons: [] }),
  /Unsupported platform/
);

// Semantic regression: the requested trade target is not offered inventory.
const trade = parseListingSemantics({
  title: 'Jogos de Nintendo Switch troco por Mario Kart Deluxe',
  description: 'Vendo os jogos das fotos.'
});
assert.match(trade.offeredText, /Jogos de Nintendo Switch/i);
assert.doesNotMatch(trade.offeredText, /Mario Kart Deluxe/i);
assert.match(trade.wantedText, /Mario Kart Deluxe/i);

// Price-drop regression: the canonical 80 -> 25 case must resurface.
assert.deepEqual(detectMeaningfulPriceDrop({ previousPrice: 80, currentPrice: 25 }), {
  type: 'PRICE_DROP', previousPrice: 80, currentPrice: 25, dropAmount: 55, dropPercent: 68.8
});

// CeX scout regression: a Zelda-branded controller is still a peripheral, not a game opportunity.
assert.equal(isCexScoutGameCandidate({ boxName: 'Hori Nintendo Switch Wired Horipad Turbo - Zelda' }), false);
assert.equal(isCexScoutGameCandidate({ boxName: 'The Legend of Zelda: Tears of the Kingdom' }), true);

function scoreFixture({ id, title, ask, reference, confidence = 'high', cexCount = 1, pcCount = 1 }) {
  const listing = {
    id,
    title,
    description: '',
    platform: title.includes('PS1') ? 'PS1' : null,
    isBundle: false,
    sourceTriage: { confidence },
    lookups: Array.from({ length: cexCount }, () => ({ confidence: 'high' }))
  };
  const valuation = {
    askPrice: ask,
    conservativeReferenceEur: reference,
    conservativeReferenceSource: reference == null ? 'PriceCharting-only' : 'CeX sell',
    inferredCondition: 'CIB',
    cex: { sellTotal: reference, cashTotal: 0, voucherTotal: 0 },
    pricecharting: {
      selectedReferenceEur: reference == null ? 10 : reference,
      references: Array.from({ length: pcCount }, () => ({ matchConfidence: 'high' }))
    },
    coverage: { targetCount: 1, cexExactCount: cexCount, pricechartingUsableCount: pcCount }
  };
  return { ...listing, valuation, dealScore: scoreDeal({ listing, valuation }) };
}

// Simplified end-to-end final-ranking regression: strong real economics beat cheap noise.
const dino = scoreFixture({ id: 'dino', title: 'Dino Crisis PS1', ask: 20, reference: 100 });
const figures = scoreFixture({
  id: 'figures', title: 'Pokemon figures cheap noise', ask: 5, reference: null,
  confidence: 'low', cexCount: 0, pcCount: 1
});
const ordinary = scoreFixture({ id: 'ordinary', title: 'Ordinary PS2 game', ask: 40, reference: 60 });
const ranked = [figures, ordinary, dino].sort(compareDeals);
assert.equal(ranked[0].id, 'dino', 'Dino Crisis bargain must outrank cheap noise and mediocre economics.');
assert.notEqual(figures.dealScore.class, '🔥 GRANDA BLAST');

console.log('P2.2 real cross-pipeline regression tests passed.');
