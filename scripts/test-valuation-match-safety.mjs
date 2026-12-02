import assert from 'node:assert/strict';
import { pickMatch } from './cex-match.mjs';
import {
  editionCompatible,
  parseSearchLinks,
  platformConfig
} from './pricecharting.mjs';
import {
  marketplacePricechartingCacheKey,
  marketplacePricechartingCandidateForLookup
} from './marketplace-pricecharting-cache.mjs';
import { buildMarketplaceValuation } from './marketplace-valuation.mjs';
import { scoreDeal } from './deal-score.mjs';
import { fairCexLookupWork, normalizeMarketplaceValuationQueue } from './marketplace-valuation-queue.mjs';
import { buildMarketplaceValuationReportView } from './marketplace-valuation-report-view.mjs';

// Samurai Shodown regression: Portugal/Switch valuation is PAL-only.
assert.deepEqual(platformConfig('Switch')?.slugs, ['pal-nintendo-switch']);
const samuraiLinks = parseSearchLinks(`
  <a href="/game/nintendo-switch/samurai-shodown">Samurai Shodown</a>
  <a href="/game/pal-nintendo-switch/samurai-shodown">Samurai Shodown PAL Nintendo Switch</a>
`, 'Switch', 'Samurai Shodown');
assert.equal(samuraiLinks.length, 1);
assert.match(samuraiLinks[0].url, /\/game\/pal-nintendo-switch\/samurai-shodown$/);

// Guilty Gear regression: plain 20th Anniversary is not the Day One Edition.
assert.equal(
  editionCompatible('Guilty Gear 20th Anniversary', 'Guilty Gear 20th Anniversary Day One Edition'),
  false
);
assert.equal(
  editionCompatible('Guilty Gear 20th Anniversary Day One Edition', 'Guilty Gear 20th Anniversary'),
  false
);

// 720º regression: platform words cannot turn a GBC console into a game match.
const cex720 = pickMatch('720º – Game Boy Color (Original, Com Caixa)', 'GBC', [
  {
    boxId: 'console-yellow',
    boxName: 'Game Boy Color, Amarillo, Caixa',
    categoryName: 'Game Boy Color',
    sellPrice: 205,
    cashPriceCalculated: 129,
    exchangePriceCalculated: 149
  }
]);
assert.equal(cex720.confidence, 'none');
assert.equal(cex720.match, null);

// A weak/medium CeX identity must not drive PriceCharting identity. Use the
// marketplace query, so even a future weak mismatch cannot poison both layers.
const listing720 = {
  source: 'olx',
  id: '720-gbc',
  title: '720º – Game Boy Color (Original, Com Caixa)',
  description: '',
  platform: 'GBC',
  price: 25,
  currency: 'EUR',
  sourceTriage: { confidence: 'medium' }
};
const weakLookup720 = {
  query: listing720.title,
  platform: 'GBC',
  confidence: 'medium',
  match: {
    boxId: 'console-yellow',
    boxName: 'Game Boy Color, Amarillo, Caixa',
    sellPrice: 205,
    cashPrice: 129,
    exchangePrice: 149
  }
};
const candidate720 = marketplacePricechartingCandidateForLookup(listing720, weakLookup720);
assert.equal(candidate720?.identitySource, 'marketplace-query');
assert.equal(candidate720?.boxName, listing720.title);
assert.notEqual(candidate720?.boxName, weakLookup720.match.boxName);

// A MEDIUM CeX-only value is not allowed to become the realizable reference.
// This also neutralizes stale pre-fix cache entries while PriceCharting is pending.
const mediumCexOnly720 = buildMarketplaceValuation({
  listing: listing720,
  lookups: [weakLookup720],
  pricechartingCache: {},
  fxRate: 1
});
assert.equal(mediumCexOnly720.cex.sellTotal, 205);
assert.equal(mediumCexOnly720.conservativeReferenceEur, null);
assert.match(mediumCexOnly720.conservativeReferenceSource, /PriceCharting validation required/);
const mediumCexOnlyScore = scoreDeal({
  listing: { ...listing720, lookups: [weakLookup720] },
  valuation: mediumCexOnly720
});
assert.doesNotMatch(mediumCexOnlyScore.class, /GRANDA BLAST|Strong Deal/);

const pcKey720 = marketplacePricechartingCacheKey(candidate720);
const valuation720 = buildMarketplaceValuation({
  listing: listing720,
  lookups: [weakLookup720],
  pricechartingCache: {
    [pcKey720]: {
      result: {
        title: '720º PAL Game Boy Color',
        url: 'https://www.pricecharting.com/game/pal-gameboy-color/720',
        matchConfidence: 'high',
        looseUsd: 7.76,
        cibUsd: 11.51,
        newUsd: 18
      }
    }
  },
  fxRate: 1
});
assert.equal(valuation720.pricecharting.looseEur, 7.76);
assert.equal(valuation720.pricecharting.references[0]?.identitySource, 'marketplace-query');
assert.equal(valuation720.conservativeReferenceEur, 7.76, 'weak CeX overvaluation cannot beat the correct PAL PriceCharting floor');
const scored720 = scoreDeal({ listing: { ...listing720, lookups: [weakLookup720] }, valuation: valuation720 });
assert.equal(scored720.class, 'Pass');

// Production IDJ7g2D regression: product-kind rejection must prevent the €230
// themed console from entering valuation and therefore from reaching Deal Score.
const smashListing = {
  source: 'olx', id: 'IDJ7g2D', title: 'Super Smash Bros Nintendo 3DS',
  description: 'Jogo Super Smash Bros para a consola Nintendo 3DS', platform: '3DS',
  price: 10, currency: 'EUR', sourceTriage: { dealType: 'Single', confidence: 'high' }
};
const smashMatch = pickMatch(smashListing.title, smashListing.platform, [{
  boxId: 'smash-console', boxName: '3DS XL Super Smash Bros. Ed. (Sem Jogo), Sem Caixa',
  categoryName: '3DS Consolas', sellPrice: 230, cashPriceCalculated: 126
}], 'game');
assert.equal(smashMatch.match, null);
const smashValuation = buildMarketplaceValuation({
  listing: smashListing,
  lookups: [{ query: smashListing.title, platform: '3DS', ...smashMatch }],
  pricechartingCache: {}, fxRate: 1
});
assert.equal(smashValuation.cex.sellTotal, null);
assert.notEqual(smashValuation.conservativeReferenceEur, 230);
const smashScore = scoreDeal({ listing: { ...smashListing, lookups: [] }, valuation: smashValuation });
assert.doesNotMatch(smashScore.class, /GRANDA BLAST|Strong Deal/);

const preM5Queue = normalizeMarketplaceValuationQueue({ version: 3, items: { 'olx:IDJ7g2D': {
  key: 'olx:IDJ7g2D', source: 'olx', listingId: 'IDJ7g2D', title: smashListing.title,
  platform: '3DS', isBundle: false, sourceTriage: { dealType: 'Single' },
  bundleTargets: [{ query: smashListing.title, platform: '3DS', quantity: 1 }],
  retry: { state: 'pending', attempts: 0 }
} } });
const currentTarget = fairCexLookupWork(Object.values(preM5Queue.items))[0].target;
assert.equal(currentTarget.expectedProductKind, 'game');
const currentMatch = pickMatch(currentTarget.query, currentTarget.platform, [{
  boxId: 'smash-console', boxName: '3DS XL Super Smash Bros. Ed. (Sem Jogo), Sem Caixa',
  categoryName: '3DS Consolas', sellPrice: 230
}], currentTarget.expectedProductKind);
const currentValuation = buildMarketplaceValuation({
  listing: smashListing, lookups: [{ ...currentTarget, ...currentMatch }], pricechartingCache: {}, fxRate: 1
});
const currentListing = { ...smashListing, valuation: currentValuation,
  dealScore: scoreDeal({ listing: smashListing, valuation: currentValuation }) };
const currentReport = buildMarketplaceValuationReportView({ currentListings: [currentListing], valuationQueue: preM5Queue });
assert.equal(currentReport[0].valuation.cex.sellTotal, null);
assert.notEqual(currentReport[0].valuation.conservativeReferenceEur, 230,
  'current-run report rows must receive migrated kind safety, independently of stale snapshot filtering');

const genericPs2Listing = {
  source: 'olx', id: 'generic-ps2', title: 'PlayStation 2', platform: 'PS2', price: 25,
  currency: 'EUR', sourceTriage: { dealType: 'Console lead', confidence: 'high' }
};
const genericPs2Match = pickMatch(genericPs2Listing.title, 'PS2', [{
  boxId: 'ps2-slim', boxName: 'PlayStation 2 Slim', categoryName: 'Playstation2 Consolas',
  sellPrice: 90, cashPriceCalculated: 45, exchangePriceCalculated: 60
}], 'hardware');
assert.equal(genericPs2Match.match, null);
const genericPs2Valuation = buildMarketplaceValuation({
  listing: genericPs2Listing,
  lookups: [{ query: genericPs2Listing.title, platform: 'PS2', ...genericPs2Match }],
  pricechartingCache: {}, fxRate: 1
});
assert.equal(genericPs2Valuation.cex.sellTotal, null);
assert.equal(genericPs2Valuation.cex.cashTotal, null);
assert.equal(genericPs2Valuation.cex.voucherTotal, null);

// High-confidence CeX identity is still used as the clean canonical title.
const highLookup = {
  query: 'Burnout 3 PS2 completo',
  platform: 'PS2',
  confidence: 'high',
  match: { boxId: 'burnout3', boxName: 'Burnout 3 Takedown', sellPrice: 12 }
};
const highCandidate = marketplacePricechartingCandidateForLookup(
  { title: 'Burnout 3 PS2 completo', platform: 'PS2' },
  highLookup
);
assert.equal(highCandidate?.identitySource, 'cex-high');
assert.equal(highCandidate?.boxName, 'Burnout 3 Takedown');

console.log('Valuation match safety regressions passed.');
