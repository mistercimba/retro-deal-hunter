import assert from 'node:assert/strict';
import { mergeFreshListings } from './fresh-listings.mjs';
import {
  applyMarketplaceDescriptionEvidence,
  parseMarketplaceDescriptionEvidence
} from './marketplace-description-evidence.mjs';
import { sanitizeOlxReviewPayload } from './semantic-review-input.mjs';

const productionCase = {
  id: 'IDIzPhb',
  title: 'Consola PlayStation 2 + PES4',
  price: 20,
  currency: 'EUR',
  platform: 'PS2',
  dealType: 'Console Lead',
  description: [
    'PlayStation 2 arranca mas não lê o CD - 20 €',
    'PlayStation 2 não arranca - 10 €',
    'PlayStation 2 100 % funcional - 40 €',
    'Todas sem cabos nem comandos. PES4 incluído como oferta.'
  ].join('\n')
};

const evidence = parseMarketplaceDescriptionEvidence(productionCase);
assert.equal(evidence.detailStatus, 'available');
assert.equal(evidence.evaluationConfidence, 'description-aware');
assert.equal(evidence.functionalStatus, 'broken');
assert.equal(evidence.headlinePriceEur, 20);
assert.equal(evidence.headlineVariantStatus, 'broken');
assert.equal(evidence.effectivePriceEur, 40, 'functional option price must replace the misleading broken-unit headline for review context');
assert.equal(evidence.completeness, 'missing-accessories');
assert.deepEqual(evidence.missingAccessories, ['cables', 'controllers']);
assert.equal(evidence.priceVariants.length, 3);
assert.deepEqual(evidence.priceVariants.map((variant) => [variant.priceEur, variant.status]), [
  [20, 'broken'],
  [10, 'broken'],
  [40, 'functional']
]);
assert.equal(evidence.recommendationBlocked, true);
assert.equal(evidence.blockerReason, 'headline-price-unit-broken');
assert.ok(evidence.conditionNotes.includes('multiple-price-variants'));
assert.ok(evidence.conditionNotes.includes('headline-price-unit-broken'));
assert.ok(evidence.conditionNotes.includes('missing-cables'));
assert.ok(evidence.conditionNotes.includes('missing-controllers'));

const annotated = applyMarketplaceDescriptionEvidence(productionCase);
assert.equal(annotated.skipAutomatedValuation, true);
assert.equal(annotated.automatedValuationBlocker, 'description:headline-price-unit-broken');
assert.equal(annotated.effectivePrice, 40);
assert.equal(annotated.priceNote, 'description-adjusted functional option');
assert.equal(annotated.descriptionEvidence.headlineVariantStatus, 'broken');

const sanitized = sanitizeOlxReviewPayload({ items: [annotated] });
assert.equal(sanitized.payload.items.length, 0, 'description-proven broken headline offer must not enter CeX/PriceCharting deal scoring');
assert.equal(sanitized.meta.valuationFilteredCount, 1);

const healthy = applyMarketplaceDescriptionEvidence({
  id: 'GOODPS2', title: 'Consola PlayStation 2', price: 40, platform: 'PS2', dealType: 'Console Lead',
  description: 'PlayStation 2 100% funcional - 40 € com cabos e comando.'
});
assert.equal(healthy.descriptionEvidence.functionalStatus, 'functional');
assert.equal(healthy.descriptionEvidence.recommendationBlocked, false);
assert.equal(healthy.skipAutomatedValuation, undefined);
assert.equal(sanitizeOlxReviewPayload({ items: [healthy] }).payload.items.length, 1, 'working control must remain eligible');

const genericBroken = applyMarketplaceDescriptionEvidence({
  id: 'PARTS', title: 'PS2 para peças', price: 15, platform: 'PS2', dealType: 'Console Lead',
  description: 'Consola avariada para peças, não funciona.'
});
assert.equal(genericBroken.descriptionEvidence.recommendationBlocked, true);
assert.equal(genericBroken.descriptionEvidence.blockerReason, 'broken-or-for-parts');

const fresh = mergeFreshListings({ version: 2, items: [] }, [{
  source: 'olx', listingId: 'IDPENDING', title: 'Consola PlayStation 2 + PES4', price: 20,
  platform: 'PS2', url: 'https://www.olx.pt/d/anuncio/example-IDPENDING.html'
}], { now: '2026-09-10T10:00:00Z', localCatalog: null });
assert.equal(fresh.items.length, 1);
assert.equal(fresh.items[0].detailStatus, 'pending', 'search-only Fresh must say detail is pending');
assert.equal(fresh.items[0].evaluationConfidence, 'limited', 'search-only Fresh must not imply confident deal evaluation');

const noDescription = parseMarketplaceDescriptionEvidence({ title: 'PS2', price: 20, description: '' });
assert.equal(noDescription.detailStatus, 'pending');
assert.equal(noDescription.evaluationConfidence, 'limited');
assert.equal(noDescription.recommendationBlocked, false, 'missing detail must limit confidence, not invent a rejection');

console.log('Marketplace description evidence regressions passed.');
