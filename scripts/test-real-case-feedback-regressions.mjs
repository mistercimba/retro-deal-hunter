import assert from 'node:assert/strict';
import { buildMarketplaceValuation } from './marketplace-valuation.mjs';
import { scoreDeal } from './deal-score.mjs';
import { parseBundleDescription, bundleLookupTargets } from './bundle-parser.mjs';
import {
  createOlxListingEvidence,
  hasBlockingOlxEvidenceConflict,
  withOlxVisualEvidence
} from './olx-listing-evidence.mjs';
import { canonicalValuationTargets } from './marketplace-valuation-targets.mjs';
import { normalizeFeedbackState, shouldSuppressListing } from './feedback-state.mjs';
import { partitionByFeedback } from './feedback-integration.mjs';
import { queuedListing, terminalBeforeLookup } from './marketplace-valuation-queue.mjs';

const exactLookup = ({ query, platform, boxName, sellPrice, cashPrice = null, exchangePrice = null }) => ({
  query,
  platform,
  confidence: 'high',
  match: {
    boxId: `${query}-${boxName}`,
    boxName,
    sellPrice,
    cashPrice,
    exchangePrice
  }
});

// ---------------------------------------------------------------------------
// Real regression 1: Crash Bandicoot PS1 loose (historical IDJk61x).
// A genuinely condition-compatible loose CeX reference may make the listing
// interesting, but optical loose must never receive the highest automatic class.
// ---------------------------------------------------------------------------
const crashListing = {
  source: 'olx', id: 'IDJk61x',
  title: 'Crash Bandicoot PS1', description: 'Disc only',
  platform: 'PS1', price: 10, currency: 'EUR', isBundle: false,
  sourceTriage: { confidence: 'high' }
};
const crashLookup = exactLookup({
  query: crashListing.title,
  platform: 'PS1',
  boxName: 'Crash Bandicoot, Sem Caixa',
  sellPrice: 38,
  cashPrice: 14,
  exchangePrice: 20
});
crashListing.lookups = [crashLookup];
const crashValuation = buildMarketplaceValuation({
  listing: crashListing,
  lookups: [crashLookup],
  pricechartingCache: {},
  fxRate: null,
  localPricechartingCatalog: null
});
const crashDeal = scoreDeal({ listing: crashListing, valuation: crashValuation });
assert.equal(crashValuation.inferredCondition, 'Loose');
assert.equal(crashValuation.coverage.cexExactCount, 1, 'condition-compatible loose CeX evidence is allowed');
assert.equal(crashDeal.signals.opticalDiscOnly, true);
assert.equal(crashDeal.signals.opticalDiscOnlyExceptional, true);
assert.equal(crashDeal.class, '🔥 Strong Deal');
assert.notEqual(crashDeal.class, '🔥 GRANDA BLAST', 'loose Crash PS1 must never become an automatic GRANDA BLAST');

// ---------------------------------------------------------------------------
// Real regression 2: Street Fighter Collection 2 PS1 loose (historical IDJk60K)
// against CeX "Sem Manual, Caixa". Identity is fine; packaging is not.
// ---------------------------------------------------------------------------
const streetListing = {
  source: 'olx', id: 'IDJk60K',
  title: 'Street Fighter Collection 2 - PS1', description: 'Disc only',
  platform: 'PS1', price: 20, currency: 'EUR', isBundle: false,
  sourceTriage: { confidence: 'high' }
};
const streetLookup = exactLookup({
  query: streetListing.title,
  platform: 'PS1',
  boxName: 'Street Fighter Collection 2, Sem Manual, Caixa',
  sellPrice: 48,
  cashPrice: 19,
  exchangePrice: 28
});
streetListing.lookups = [streetLookup];
const streetValuation = buildMarketplaceValuation({
  listing: streetListing,
  lookups: [streetLookup],
  pricechartingCache: {},
  fxRate: null,
  localPricechartingCatalog: null
});
const streetDeal = scoreDeal({ listing: streetListing, valuation: streetValuation });
assert.equal(streetValuation.inferredCondition, 'Loose');
assert.equal(streetValuation.coverage.cexIdentityExactCount, 1);
assert.equal(streetValuation.coverage.cexExactCount, 0, 'boxed CeX variant must be rejected for loose optical media');
assert.equal(streetValuation.coverage.cexConditionMismatchCount, 1);
assert.equal(streetValuation.conservativeReferenceEur, null);
assert.equal(streetDeal.class, 'Pass');
assert.equal(streetDeal.signals.hardConstraintBlocked, true);

// ---------------------------------------------------------------------------
// Real regression 3: Vinted 9911265447, "Lot jeux ps2 métal slug 5", €16.
// The observed title plus component-like lines alone do not prove one lot price;
// the parser must stay conservative. Once whole-lot evidence is explicit, loose
// optical components still cannot inherit boxed/CIB CeX values component-wide.
// ---------------------------------------------------------------------------
const metalSlugObservedParse = parseBundleDescription({
  title: 'Lot jeux ps2 métal slug 5',
  description: [
    'Metal Slug 5 PS2 disc only',
    'Metal Slug 4 PS2 disc only',
    'Metal Slug 3 PS2 disc only'
  ].join('\n'),
  effectiveListingPrice: 16,
  marketplace: 'vinted'
});
assert.equal(metalSlugObservedParse.saleMode, 'unknown', 'observed title alone must not be upgraded to a whole-lot claim');
assert.deepEqual(bundleLookupTargets(metalSlugObservedParse, 'PS2'), [], 'ambiguous sale mode must not create automated bundle valuation targets');

const metalSlugParse = parseBundleDescription({
  title: 'Lot jeux ps2 métal slug 5',
  description: [
    'Price for whole lot',
    'Metal Slug 5 PS2 disc only',
    'Metal Slug 4 PS2 disc only',
    'Metal Slug 3 PS2 disc only'
  ].join('\n'),
  effectiveListingPrice: 16,
  marketplace: 'vinted'
});
assert.equal(metalSlugParse.saleMode, 'whole-lot');
assert.deepEqual(metalSlugParse.components.map((component) => component.condition), ['Loose', 'Loose', 'Loose']);
const metalTargets = bundleLookupTargets(metalSlugParse, 'PS2');
assert.equal(metalTargets.length, 3);
const metalListing = {
  source: 'vinted', id: '9911265447',
  title: 'Lot jeux ps2 métal slug 5',
  description: 'Price for whole lot; three loose PS2 discs', platform: 'PS2',
  price: 16, currency: 'EUR', isBundle: true,
  bundleParse: metalSlugParse,
  sourceTriage: { confidence: 'high' }
};
const metalLookups = metalTargets.map((target, index) => exactLookup({
  query: target.query,
  platform: target.platform,
  boxName: `${target.query}, Sem Manual, Caixa`,
  sellPrice: [45, 35, 25][index],
  cashPrice: [18, 14, 10][index]
}));
metalListing.lookups = metalLookups;
const metalValuation = buildMarketplaceValuation({
  listing: metalListing,
  lookups: metalLookups,
  pricechartingCache: {},
  fxRate: null,
  localPricechartingCatalog: null
});
const metalDeal = scoreDeal({ listing: metalListing, valuation: metalValuation });
assert.equal(metalValuation.inferredCondition, 'Loose');
assert.equal(metalValuation.coverage.targetCount, 3);
assert.equal(metalValuation.coverage.cexIdentityExactCount, 3);
assert.equal(metalValuation.coverage.cexExactCount, 0, 'boxed CeX rows cannot value a loose optical bundle');
assert.equal(metalValuation.coverage.cexConditionMismatchCount, 3);
assert.equal(metalValuation.conservativeReferenceEur, null);
assert.equal(metalDeal.class, 'Pass');
assert.notEqual(metalDeal.class, '🔥 GRANDA BLAST');

// ---------------------------------------------------------------------------
// Real regression 4: advertised Dragon Ball Z Budokai GameCube, photos show
// Dead Island Riptide Xbox 360. The mismatch blocks lookup/valuation itself.
// ---------------------------------------------------------------------------
const dragonBase = createOlxListingEvidence({
  title: 'Dragon Ball Z Budokai Nintendo GameCube',
  platform: 'GameCube',
  price: 20,
  images: ['https://img.olx.pt/real-dragon-regression.jpg']
});
const dragonEvidence = withOlxVisualEvidence(dragonBase, [{
  type: 'game',
  label: 'Dead Island Riptide',
  platform: 'Xbox 360',
  region: 'PAL',
  confidence: 0.98,
  sourceImageIndex: 0
}]);
assert.equal(dragonEvidence.identityStatus, 'mismatch');
assert.ok(hasBlockingOlxEvidenceConflict(dragonEvidence));
const dragonListing = {
  source: 'olx', id: 'REAL-DRAGON-DEAD-ISLAND',
  title: 'Dragon Ball Z Budokai Nintendo GameCube', platform: 'GameCube',
  price: 20, currency: 'EUR', isBundle: false,
  listingEvidence: dragonEvidence,
  sourceTriage: { confidence: 'high' },
  lookups: [{ confidence: 'high' }]
};
assert.deepEqual(canonicalValuationTargets(dragonListing), [], 'metadata mismatch must create zero valuation targets');
const dragonDeal = scoreDeal({
  listing: dragonListing,
  valuation: {
    askPrice: 20,
    conservativeReferenceEur: 100,
    inferredCondition: 'CIB',
    cex: { sellTotal: 100, cashTotal: 40 },
    pricecharting: { references: [{ matchConfidence: 'high' }] },
    coverage: { targetCount: 1, cexIdentityExactCount: 1, cexExactCount: 1, pricechartingUsableCount: 1 },
    safety: { conditionVerificationRequired: false, cexConditionMismatchCount: 0 }
  }
});
assert.equal(dragonDeal.class, 'Pass', 'even injected economics cannot outrank an explicit identity mismatch');
assert.equal(dragonDeal.signals.identityMismatch, true);

// ---------------------------------------------------------------------------
// Feedback is one shared suppression system, not a separate blacklist. Prove a
// user-rejected listing cannot be resurrected by a price-drop or deep queue.
// ---------------------------------------------------------------------------
const feedback = normalizeFeedbackState({
  version: 1,
  listings: {
    'vinted:9911265447': {
      source: 'vinted', listingId: '9911265447', status: 'rejected',
      notes: 'Regression-only fixture: prove shared feedback suppression.'
    }
  },
  sellers: {},
  wantedTargets: []
});
assert.equal(shouldSuppressListing(feedback, 'vinted', '9911265447'), true);
const resurfacedPriceDrop = {
  id: '9911265447', title: 'Lot jeux ps2 métal slug 5', price: 8,
  marketplaceEvent: { type: 'PRICE_DROP', previousPrice: 16, currentPrice: 8 }
};
const partitioned = partitionByFeedback([resurfacedPriceDrop], feedback, 'vinted');
assert.equal(partitioned.allowed.length, 0, 'feedback-suppressed listing cannot reappear through price-drop resurfacing');
assert.equal(partitioned.suppressed[0].reason, 'listing:rejected');

const queued = queuedListing(
  'vinted',
  { candidate: { id: '9911265447', triage: { confidence: 'high' } } },
  {
    id: '9911265447', url: 'https://www.vinted.pt/items/9911265447-lot-jeux-ps2-metal-slug-5',
    title: 'Lot jeux ps2 métal slug 5', description: 'Price for whole lot; three loose discs', platform: 'PS2',
    price: 8, currency: 'EUR', isBundle: true, bundleParse: metalSlugParse,
    sourceTriage: { confidence: 'high' }
  },
  metalTargets,
  feedback,
  '2026-09-06T20:50:00.000Z'
);
assert.equal(terminalBeforeLookup(queued, feedback), 'suppressed-by-feedback', 'deep valuation queue must obey the same feedback state');

console.log('Real-case feedback and valuation safety regressions passed.');
