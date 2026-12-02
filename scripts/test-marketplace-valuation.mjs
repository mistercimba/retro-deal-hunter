import assert from 'node:assert/strict';
import {
  buildMarketplaceValuation,
  inferListingCondition,
  MARKETPLACE_VALUATION_POLICY_VERSION,
  pricechartingCacheKey,
  pricechartingNeededForDealDetection
} from './marketplace-valuation.mjs';
import { parseBundleDescription } from './bundle-parser.mjs';
import { cexPackagingVariant, marketplaceMediaType } from './valuation-safety.mjs';

assert.equal(MARKETPLACE_VALUATION_POLICY_VERSION, 'v6');
assert.equal(inferListingCondition('Jogo selado', 'Nunca aberto'), 'New');
assert.equal(inferListingCondition('Jogo PS2', 'Nunca aberto'), 'New');
assert.equal(inferListingCondition('Consola PS2', 'Nunca aberta'), 'New');
assert.equal(inferListingCondition('Game CIB', 'Completo com caixa e manual'), 'CIB');
assert.equal(inferListingCondition('Final Fantasy IX PS1 Completo', ''), 'CIB');
assert.equal(inferListingCondition('Resident Evil Zero GameCube completo', 'Bom estado'), 'CIB');
assert.equal(inferListingCondition(
  "The Legend of Zelda: Link's Awakening DX (PAL | Game Boy Color)",
  "Jogo 'The Legend of Zelda: Link's Awakening DX' para o Game Boy Color, completo (manuais + caixa)."
), 'CIB', 'explicit complete + manuals + box wording must be recognized even when punctuation/order differs');
assert.equal(inferListingCondition(
  'Jogo Game Boy Color',
  'Estado geral completo, mas faltam manuais; caixa incluída.'
), 'Unknown', 'missing-manual wording must not be promoted to CIB');
assert.equal(inferListingCondition('Disgaea 5 Complete - Nintendo Switch', 'Bom estado'), 'Unknown', 'English Complete in a product title is not automatically CIB');
for (const text of ['cartridge only', 'disc only', 'sem caixa']) assert.equal(inferListingCondition(text, ''), 'Loose');
assert.equal(inferListingCondition('Jogo PS2', 'Bom estado'), 'Unknown');
assert.equal(inferListingCondition(
  'Nintendo Switch OLED Branca + 7 Jogos + Muitos Acessórios – Excelente Estado',
  'Inclui Animal Crossing: New Horizons e outros jogos.'
), 'Unknown');
assert.equal(inferListingCondition('New Super Mario Bros.', 'Jogo usado em bom estado'), 'Unknown');
assert.equal(inferListingCondition('Jogo lacrado', 'Ainda por abrir'), 'New');

assert.equal(marketplaceMediaType({ platform: 'PS1' }), 'optical');
assert.equal(marketplaceMediaType({ platform: 'GameCube' }), 'optical');
assert.equal(marketplaceMediaType({ platform: 'Switch' }), 'cartridge');
assert.equal(cexPackagingVariant({ boxName: 'Street Fighter Collection 2, Sem Manual, Caixa' }), 'boxed-no-manual');
assert.equal(cexPackagingVariant({ boxName: 'Street Fighter Collection 2, Sem Caixa' }), 'loose');

const playersChoiceMatch = { boxId: '123', boxName: "Luigi's Mansion [Player's Choice]" };
assert.equal(
  pricechartingCacheKey('GameCube', playersChoiceMatch),
  "pc2|GameCube|123|luigi s mansion players choice"
);

const pc = (boxId, looseUsd = 20, cibUsd = 30, newUsd = 40) => {
  const match = { boxId, boxName: `Game ${boxId}` };
  return {
    [pricechartingCacheKey('PS2', match)]: {
      result: { title: `Game ${boxId}`, url: `https://example.test/${boxId}`, matchConfidence: 'high', looseUsd, cibUsd, newUsd }
    }
  };
};
const lookup = (boxId, sellPrice = 25) => ({ query: 'Ordinary PS2 game', platform: 'PS2', confidence: 'high', match: { boxId, boxName: `Game ${boxId}`, sellPrice, cashPrice: 8, exchangePrice: 12 } });
const valuation = (overrides = {}) => buildMarketplaceValuation({
  listing: { title: 'Ordinary PS2 game', description: '', platform: 'PS2', price: 10, currency: 'EUR' },
  lookups: [lookup('1')], pricechartingCache: pc('1'), fxRate: 1, ...overrides
});

const unknown = valuation();
assert.equal(unknown.inferredCondition, 'Unknown');
assert.equal(unknown.pricecharting.selectedCondition, 'Unknown', 'unknown optical media must not silently become PriceCharting Loose');
assert.equal(unknown.pricecharting.selectedReferenceEur, null);
assert.equal(unknown.cex.sellTotal, null, 'unknown optical condition cannot use a boxed/standard CeX variant as realizable value');
assert.equal(unknown.cex.identitySellTotal, 25, 'identity-only CeX economics remain available for verification Watch context');
assert.equal(unknown.coverage.cexIdentityExactCount, 1);
assert.equal(unknown.coverage.cexExactCount, 0);
assert.equal(unknown.coverage.cexConditionMismatchCount, 1);
assert.equal(unknown.safety.conditionVerificationRequired, true);
assert.equal(unknown.safety.provisionalReferenceEur, 25);
assert.equal(unknown.conservativeReferenceEur, null);
assert.equal(pricechartingNeededForDealDetection({ listing: { title: 'Ordinary PS2 game', description: '', platform: 'PS2', price: 10 }, lookups: [lookup('1')] }), false, 'PriceCharting cannot turn unknown optical condition into a strong deal');

const complete = valuation({
  listing: { title: 'Final Fantasy IX PS1 Completo', description: '', platform: 'PS2', price: 10, currency: 'EUR' },
  lookups: [{ ...lookup('1'), query: 'Final Fantasy IX PS1 Completo' }]
});
assert.equal(complete.inferredCondition, 'CIB');
assert.equal(complete.pricecharting.selectedCondition, 'CIB');
assert.equal(complete.pricecharting.selectedReferenceEur, 30);
assert.equal(complete.coverage.cexExactCount, 1);

const cexOnly = valuation({
  listing: { title: 'Ordinary PS2 game', description: 'Completo com caixa e manual', platform: 'PS2', price: 10, currency: 'EUR' },
  pricechartingCache: {}
});
assert.equal(cexOnly.conservativeReferenceEur, 25);
assert.equal(cexOnly.conservativeReferenceSource, 'CeX sell');

const pcOnly = valuation({
  listing: { title: 'Ordinary PS2 game', description: 'Completo com caixa e manual', platform: 'PS2', price: 10, currency: 'EUR' },
  lookups: [lookup('1', null)]
});
assert.equal(pcOnly.conservativeReferenceEur, null);
assert.equal(pcOnly.conservativeReferenceSource, 'PriceCharting-only');

const streetLoose = valuation({
  listing: { title: 'Street Fighter Collection 2 - PS1', description: 'Disc only', platform: 'PS1', price: 20, currency: 'EUR' },
  lookups: [{
    query: 'Street Fighter Collection 2 - PS1', platform: 'PS1', confidence: 'high',
    match: { boxId: 'sf2', boxName: 'Street Fighter Collection 2, Sem Manual, Caixa', sellPrice: 48, cashPrice: 21, exchangePrice: 27 }
  }], pricechartingCache: {}, fxRate: 1
});
assert.equal(streetLoose.inferredCondition, 'Loose');
assert.equal(streetLoose.coverage.cexIdentityExactCount, 1);
assert.equal(streetLoose.coverage.cexExactCount, 0, 'boxed-no-manual CeX variant is not loose disc');
assert.equal(streetLoose.coverage.cexConditionMismatchCount, 1);
assert.equal(streetLoose.cex.sellTotal, null);
assert.equal(streetLoose.conservativeReferenceEur, null, 'condition-mismatched CeX cannot manufacture a Strong Deal');
assert.equal(streetLoose.safety.cexConditionMismatches[0].reason, 'optical-loose-vs-boxed-cex');

const looseCompatibleCex = valuation({
  listing: { title: 'Rare PS1 Game', description: 'Disc only', platform: 'PS1', price: 5, currency: 'EUR' },
  lookups: [{
    query: 'Rare PS1 Game', platform: 'PS1', confidence: 'high',
    match: { boxId: 'rare', boxName: 'Rare PS1 Game, Sem Caixa', sellPrice: 40, cashPrice: 15, exchangePrice: 20 }
  }], pricechartingCache: {}, fxRate: 1
});
assert.equal(looseCompatibleCex.coverage.cexExactCount, 1, 'explicit CeX Sem Caixa is compatible with loose optical media');
assert.equal(looseCompatibleCex.conservativeReferenceEur, 40);

const cartridgeUnknown = buildMarketplaceValuation({
  listing: { title: 'Super Smash Bros Ultimate Nintendo Switch', description: '', platform: 'Switch', price: 14, currency: 'EUR' },
  lookups: [{
    query: 'Super Smash Bros Ultimate Nintendo Switch', platform: 'Switch', confidence: 'high',
    match: { boxId: 'smash', boxName: 'Super Smash Bros Ultimate', sellPrice: 50, cashPrice: 24, exchangePrice: 30 }
  }], pricechartingCache: {}, fxRate: 1, localPricechartingCatalog: null
});
assert.equal(cartridgeUnknown.inferredCondition, 'Unknown');
assert.equal(cartridgeUnknown.safety.mediaType, 'cartridge');
assert.equal(cartridgeUnknown.safety.conditionVerificationRequired, false, 'unknown cartridge packaging does not inherit the optical hard gate');
assert.equal(cartridgeUnknown.coverage.cexExactCount, 1);
assert.equal(cartridgeUnknown.conservativeReferenceEur, 50);

const linksAwakeningListing = {
  title: "The Legend of Zelda: Link's Awakening DX (PAL | Game Boy Color)",
  description: "Jogo 'The Legend of Zelda: Link's Awakening DX' para o Game Boy Color, completo (manuais + caixa).",
  platform: 'GBC', price: 150, currency: 'EUR'
};
const linksAwakeningLooseMatch = {
  boxId: 'SGBCG200C', boxName: "Legend Of Zelda, The: Link's Awakening DX, Sem Caixa",
  sellPrice: 52, cashPrice: 28, exchangePrice: 35
};
const linksAwakeningComplete = buildMarketplaceValuation({
  listing: linksAwakeningListing,
  lookups: [{
    query: linksAwakeningListing.title, platform: 'GBC', confidence: 'high', match: linksAwakeningLooseMatch
  }],
  pricechartingCache: {
    [pricechartingCacheKey('GBC', linksAwakeningLooseMatch)]: {
      result: {
        title: "Zelda Link's Awakening DX PAL GameBoy Color",
        url: 'https://example.test/links-awakening-dx', matchConfidence: 'high',
        looseUsd: 37.89, cibUsd: 155.85, newUsd: 331.94
      }
    }
  },
  fxRate: 1,
  localPricechartingCatalog: null
});
assert.equal(linksAwakeningComplete.inferredCondition, 'CIB');
assert.equal(linksAwakeningComplete.pricecharting.selectedCondition, 'CIB');
assert.equal(linksAwakeningComplete.pricecharting.selectedReferenceEur, 155.85);
assert.equal(linksAwakeningComplete.coverage.cexIdentityExactCount, 1);
assert.equal(linksAwakeningComplete.coverage.cexExactCount, 0, 'explicitly complete cartridge cannot use CeX Sem Caixa as realizable value');
assert.equal(linksAwakeningComplete.coverage.cexConditionMismatchCount, 1);
assert.equal(linksAwakeningComplete.cex.sellTotal, null);
assert.equal(linksAwakeningComplete.conservativeReferenceEur, null, 'incomplete CeX packaging must fail closed rather than underwrite the CIB listing');
assert.equal(linksAwakeningComplete.safety.cexConditionMismatches[0].reason, 'cartridge-complete-vs-incomplete-cex');

const linksAwakeningBoxed = buildMarketplaceValuation({
  listing: linksAwakeningListing,
  lookups: [{
    query: linksAwakeningListing.title, platform: 'GBC', confidence: 'high',
    match: {
      boxId: 'SGBCG200AB', boxName: "Legend Of Zelda, The: Link's Awakening DX, + Manual, Caixa",
      sellPrice: 98, cashPrice: 53, exchangePrice: 66
    }
  }],
  pricechartingCache: {}, fxRate: 1, localPricechartingCatalog: null
});
assert.equal(linksAwakeningBoxed.coverage.cexExactCount, 1, 'boxed cartridge variant remains compatible with explicit CIB evidence');
assert.equal(linksAwakeningBoxed.cex.sellTotal, 98);
assert.equal(linksAwakeningBoxed.conservativeReferenceEur, 98);

const partialBundle = valuation({
  listing: { title: 'Bundle', description: 'Two games. Completo com caixa e manual', platform: 'PS2', price: 10, currency: 'EUR', isBundle: true },
  lookups: [lookup('1'), lookup('2')], pricechartingCache: pc('1'), fxRate: 1
});
assert.equal(partialBundle.coverage.pricechartingUsableCount, 1);
assert.equal(partialBundle.pricecharting.selectedReferenceEur, null);
assert.equal(partialBundle.conservativeReferenceEur, 50, 'full condition-compatible CeX coverage remains usable');

const quantityBundle = valuation({
  listing: { title: 'Two copies', description: 'Completo com caixa e manual', platform: 'PS2', price: 10, currency: 'EUR', isBundle: true },
  lookups: [{ ...lookup('1'), quantity: 2 }], pricechartingCache: pc('1'), fxRate: 1
});
assert.equal(quantityBundle.cex.sellTotal, 50, 'explicit component quantities multiply CeX totals');
assert.equal(quantityBundle.pricecharting.selectedReferenceEur, 60, 'CIB PriceCharting quantities use the condition-compatible reference');

const corruptedSingle = valuation({
  listing: { title: 'Jogo Gamecube Game Cube Spider-Man', description: 'Completo com caixa e manual', platform: 'GameCube', price: 10, currency: 'EUR', isBundle: false },
  lookups: [
    { query: 'Jogo Gamecube Game Cube Spider-Man', platform: 'GameCube', confidence: 'high', match: { boxId: 'spider', boxName: 'Spider-Man', sellPrice: 15, cashPrice: 3, exchangePrice: 5 } },
    { query: 'Jogo Gamecube Game Cube Spider-Man', platform: 'GameCube', confidence: 'high', match: { boxId: 'spider', boxName: 'Spider-Man', sellPrice: 15, cashPrice: 3, exchangePrice: 5 } }
  ], pricechartingCache: {
    [pricechartingCacheKey('GameCube', { boxId: 'spider', boxName: 'Spider-Man' })]: {
      result: { title: 'Spider-Man', matchConfidence: 'high', looseUsd: 20, cibUsd: 30, newUsd: 40 }
    }
  }, fxRate: 1
});
assert.equal(corruptedSingle.cex.sellTotal, 15, 'a malformed non-bundle lookup vector cannot double CeX value');
assert.equal(corruptedSingle.cex.cashTotal, 3);
assert.equal(corruptedSingle.coverage.targetCount, 1);
assert.equal(corruptedSingle.coverage.cexExactCount, 1, 'non-bundle coverage is 1/1, never 2/2');
assert.equal(corruptedSingle.pricecharting.references.length, 1, 'a malformed single produces one PriceCharting valuation candidate');

const spiderListing = { title: 'Spider-Man', description: 'Completo com caixa e manual', platform: 'GameCube', price: 10, currency: 'EUR', isBundle: false };
const transientSpider = { query: 'Spider-Man', platform: 'GameCube', confidence: 'none', match: null, error: 'transient HTTP error' };
const matchedSpider = { query: 'Spider-Man', platform: 'GameCube', confidence: 'high', match: {
  boxId: 'spider', boxName: 'Spider-Man', sellPrice: 15, cashPrice: 3, exchangePrice: 5
} };
const bestEvidenceFirst = valuation({ listing: spiderListing, lookups: [transientSpider, matchedSpider], pricechartingCache: {}, fxRate: null });
const bestEvidenceReversed = valuation({ listing: spiderListing, lookups: [matchedSpider, transientSpider], pricechartingCache: {}, fxRate: null });
assert.equal(bestEvidenceFirst.cex.sellTotal, 15, 'a later successful canonical lookup wins over a transient duplicate');
assert.equal(bestEvidenceFirst.coverage.cexExactCount, 1);
assert.deepEqual(bestEvidenceReversed, bestEvidenceFirst, 'single evidence selection is order-independent');

const unrelatedEvidence = valuation({ listing: spiderListing, lookups: [{
  ...matchedSpider, query: 'Spider-Man 2', match: { ...matchedSpider.match, boxId: 'spider-2', boxName: 'Spider-Man 2' }
}], pricechartingCache: {}, fxRate: null });
assert.equal(unrelatedEvidence.cex.sellTotal, null, 'a high-confidence different corrupted target cannot supply canonical evidence');
assert.equal(unrelatedEvidence.coverage.cexExactCount, 0);

const truncatedParse = parseBundleDescription(`Tudo por €100 • ${Array.from({ length: 21 }, (_, index) => `Game ${index + 1}`).join(' • ')}`);
const truncatedBundle = valuation({
  listing: { title: '21 game lot', description: 'Completo com caixa e manual', platform: 'PS2', price: 100, currency: 'EUR', isBundle: true, bundleParse: truncatedParse },
  lookups: Array.from({ length: 20 }, (_, index) => lookup(String(index + 1))),
  pricechartingCache: {}, fxRate: 1
});
assert.equal(truncatedBundle.coverage.targetCount, 0, 'known-incomplete bundle targets are rejected defensively');
assert.equal(truncatedBundle.conservativeReferenceEur, null, 'the first 20 components cannot become a whole-lot reference');

console.log('Marketplace valuation regression tests passed.');
