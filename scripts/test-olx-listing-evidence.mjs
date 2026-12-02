import assert from 'node:assert/strict';
import {
  extractOlxDetail, extractOlxDiscoveries, fetchOlxDetails, isCompleteOlxDetailCacheEntry,
  needsOlxEvidenceReview, refreshCachedOlxVisualEvidence, selectOlxItemsForEvidenceReview, shouldReject
} from './search-olx.mjs';
import {
  analyzeOlxListingPhotos, confirmedVisualComponents, createOlxListingEvidence,
  excludeVisualComponentsMatchingText, olxEvidenceFingerprint, safeVisualComponentsForBundle,
  visualEvidenceImpliesBundle, withOlxVisualEvidence
} from './olx-listing-evidence.mjs';
import { sanitizeOlxReviewPayload } from './semantic-review-input.mjs';
import { mergeQueue, queuedListing } from './marketplace-valuation-queue.mjs';
import { bundleLookupTargets, mergeVisualBundleComponents, parseBundleDescription } from './bundle-parser.mjs';

const img = (name) => `https://img.olx.pt/${name}.jpg`;
const gallery = [img('a'), img('b'), img('c')];

// A — detail owns all listing photos and does not import unrelated page images.
const html = `<script type="application/ld+json">${JSON.stringify({
  '@type': 'Product', name: 'GameCube + jogos', description: 'material das fotos\nSem cortes.',
  image: [`${img('a')}?w=100`, `${img('b')}?q=80`],
  offers: { '@type': 'Offer', price: 50, priceCurrency: 'EUR' }
})}</script><meta property="og:image" content="${img('a')}?w=600">`;
const detail = extractOlxDetail(html, { id: 'ID1', url: 'https://www.olx.pt/d/anuncio/x-ID1.html' });
assert.equal(detail.images.length, 2);
assert.equal(detail.image, detail.images[0]);
assert.equal(detail.description, 'material das fotos\nSem cortes.');
const stateHtml = `<script type="application/json">${JSON.stringify({
  id: 'IDSTATE', images: [{ url: img('gallery-1') }, { url: img('gallery-2') }],
  seller: { image: img('avatar') }, recommendations: [{ id: 'OTHER', images: [img('recommendation')] }]
})}</script>`;
assert.deepEqual(extractOlxDetail(stateHtml, { id: 'IDSTATE', url: 'u' }).images, [img('gallery-1'), img('gallery-2')]);

// B — discovery stays cheap and vision-free.
const cards = extractOlxDiscoveries('<div data-cy="l-card"><a href="/d/anuncio/x-ID2.html"><h2>Jogos PS2</h2></a></div>');
assert.equal(cards[0]?.listingEvidence, undefined);

// C/D/E — price semantics, bundle text, packaging guard.
const each = createOlxListingEvidence({ title: 'Jogos PS2', price: 20, description: '€20 cada' });
assert.equal(each.textEvidence.perItemPrice, 20);
assert.ok(each.conflicts.some((x) => x.type === 'price-per-item'));
const vagueBase = createOlxListingEvidence({ title: 'Jogos', price: 50, description: 'Lote com 4 jogos PS2', images: gallery });
assert.equal(vagueBase.textEvidence.bundle, true);
assert.equal(sanitizeOlxReviewPayload({ items: [{ title: 'Caixa GameCube', description: 'Só caixa', skipAutomatedValuation: true }] }).payload.items.length, 0);

// F/G/H — advertised facts survive; confidence and count conflicts are conservative.
const visual = withOlxVisualEvidence(vagueBase, [
  { type: 'game', label: 'Mario Kart Double Dash', confidence: 0.95, sourceImageIndex: 1 },
  { type: 'game', label: 'Possible Zelda', confidence: 0.4, sourceImageIndex: 0 },
  { type: 'item-count', label: 'visible items', count: 6, confidence: 0.8, sourceImageIndex: 2 }
]);
assert.equal(visual.advertisedTitle, 'Jogos');
assert.deepEqual(confirmedVisualComponents(visual).map((x) => x.label), ['Mario Kart Double Dash']);
assert.ok(visual.conflicts.some((x) => x.type === 'text-visual-count'));

// I/J — stable URLs and material evidence invalidation.
const stableA = createOlxListingEvidence({ title: 'x', price: 1, description: 'same', images: [`${img('photo')}?w=100&q=60`, img('photo2')] });
const stableB = createOlxListingEvidence({ title: 'x', price: 1, description: 'same', images: [`${img('photo')}?w=900&q=90`, img('photo2')] });
assert.equal(olxEvidenceFingerprint(stableA), olxEvidenceFingerprint(stableB));
const changed = createOlxListingEvidence({ title: 'x', price: 1, description: 'changed', images: stableB.images });
assert.notEqual(olxEvidenceFingerprint(stableA), olxEvidenceFingerprint(changed));
const orderedA = withOlxVisualEvidence(stableA, [
  { type: 'game', label: 'Zelda', confidence: 0.91, sourceImageIndex: 1 },
  { type: 'console', label: 'GameCube', confidence: 0.95, sourceImageIndex: 0 }
]);
const orderedB = withOlxVisualEvidence(stableA, [...orderedA.visualEvidence].reverse());
assert.equal(olxEvidenceFingerprint(orderedA), olxEvidenceFingerprint(orderedB), 'provider array order is non-material');
const sameBand = withOlxVisualEvidence(stableA, [
  { type: 'game', label: 'Zelda', confidence: 0.97, sourceImageIndex: 1 },
  { type: 'console', label: 'GameCube', confidence: 0.9, sourceImageIndex: 0 }
]);
assert.equal(olxEvidenceFingerprint(orderedA), olxEvidenceFingerprint(sameBand), 'confidence jitter inside the same policy band is non-material');
const invalidConfidence = withOlxVisualEvidence(stableA, [{ type: 'game', label: 'Zelda', confidence: Number.NaN, sourceImageIndex: 0 }]);
assert.equal(invalidConfidence.visualEvidence[0].confidence, 0);
assert.deepEqual(confirmedVisualComponents(invalidConfidence), []);
const invalidIndex = withOlxVisualEvidence(stableA, [{ type: 'game', label: 'Zelda', confidence: 0.99, sourceImageIndex: 99 }]);
assert.deepEqual(invalidIndex.visualEvidence, [], 'provider findings must point at a real listing photo');

// Provider boundary and detail-cache retry behavior.
let providerCalls = 0;
assert.equal((await analyzeOlxListingPhotos(stableA, { analyze: async () => { providerCalls += 1; return []; } })).visualEvidenceStatus, 'completed');
assert.equal(providerCalls, 1);
assert.equal((await analyzeOlxListingPhotos(stableA)).visualEvidenceStatus, 'not-configured');
let detailProviderCalls = 0;
const cache = { items: {} };
const fetched = await fetchOlxDetails([{ id: 'ID1', url: 'u' }], cache, {
  fetchClient: async () => html, sleepClient: async () => {}, delayMs: 0,
  visualProvider: { analyze: async ({ images }) => { detailProviderCalls += 1; assert.equal(images.length, 2); return [{ type: 'game', label: 'Luigi Mansion', confidence: 0.96, sourceImageIndex: 0 }]; } }
});
assert.equal(detailProviderCalls, 1);
assert.equal(fetched.details.get('ID1').listingEvidence.visualEvidenceStatus, 'completed');
assert.equal(isCompleteOlxDetailCacheEntry({ fetchedAt: new Date().toISOString(), image: 'old.jpg' }), false);
assert.equal(isCompleteOlxDetailCacheEntry(cache.items.ID1), true);
const noProviderCache = (await fetchOlxDetails([{ id: 'IDCACHED', url: 'u' }], { items: {} }, { fetchClient: async () => html, sleepClient: async () => {}, delayMs: 0 })).details.get('IDCACHED');
let retryCalls = 0;
const refreshed = await refreshCachedOlxVisualEvidence(noProviderCache, { analyze: async () => { retryCalls += 1; return [{ type: 'game', label: 'Metroid Prime', confidence: 0.96, sourceImageIndex: 1 }]; } });
assert.equal(retryCalls, 1);
assert.equal(refreshed.listingEvidence.visualEvidenceStatus, 'completed');
const failedCache = { ...noProviderCache, listingEvidence: { ...noProviderCache.listingEvidence, visualEvidenceStatus: 'failed', visualEvidenceError: 'temporary' } };
assert.equal((await refreshCachedOlxVisualEvidence(failedCache, { analyze: async () => { retryCalls += 1; return []; } })).listingEvidence.visualEvidenceStatus, 'completed');
const expiredCache = { ...failedCache, fetchedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString() };
assert.equal(await refreshCachedOlxVisualEvidence(expiredCache, { analyze: async () => { retryCalls += 1; return []; } }), expiredCache);

// Visual bundle derivation: dedupe, quantity, truncation and ambiguity invariants.
const visualBundleEvidence = withOlxVisualEvidence(createOlxListingEvidence({ title: 'Nintendo GameCube', description: 'Material das fotos', images: gallery }), [
  { type: 'console', label: 'Nintendo GameCube', confidence: 0.98, sourceImageIndex: 0 },
  { type: 'game', label: 'Luigi Mansion', confidence: 0.94, sourceImageIndex: 1 }
]);
assert.equal(visualEvidenceImpliesBundle(visualBundleEvidence), true);
const repeatedConsole = withOlxVisualEvidence(createOlxListingEvidence({ title: 'GameCube', images: [img('a'), img('b')] }), [
  { type: 'console', label: 'Nintendo GameCube', confidence: 0.97, sourceImageIndex: 0 },
  { type: 'console', label: 'Nintendo GameCube', confidence: 0.93, sourceImageIndex: 1 }
]);
assert.deepEqual(confirmedVisualComponents(repeatedConsole)[0].sourceImageIndexes, [0, 1]);
assert.equal(visualEvidenceImpliesBundle(repeatedConsole), false);
const visualParse = mergeVisualBundleComponents(parseBundleDescription({ title: 'Nintendo GameCube', description: 'Material das fotos', effectiveListingPrice: 50, marketplace: 'olx' }), confirmedVisualComponents(visualBundleEvidence), 50);
assert.equal(visualParse.saleMode, 'whole-lot');
assert.deepEqual(bundleLookupTargets(visualParse, 'GameCube').map((x) => x.query), ['Nintendo GameCube', 'Luigi Mansion']);
const incompleteTitleCount = mergeVisualBundleComponents(parseBundleDescription({ title: 'Lote de 5 jogos', description: 'Material das fotos', effectiveListingPrice: 50, marketplace: 'olx' }), confirmedVisualComponents(visualBundleEvidence), 50);
assert.equal(incompleteTitleCount.saleMode, 'unknown');
assert.deepEqual(bundleLookupTargets(incompleteTitleCount, 'GameCube'), []);
const incompleteDescriptionCount = mergeVisualBundleComponents(parseBundleDescription({ title: 'Jogos PS2', description: 'Lote com 4 jogos', effectiveListingPrice: 50, marketplace: 'olx' }), confirmedVisualComponents(visualBundleEvidence), 50);
assert.equal(incompleteDescriptionCount.saleMode, 'unknown');
assert.deepEqual(bundleLookupTargets(incompleteDescriptionCount, 'PS2'), []);
const expanded = mergeVisualBundleComponents(parseBundleDescription({ title: 'Lote de 2 jogos', description: 'Luigi Mansion • Mario Sunshine', effectiveListingPrice: 50, marketplace: 'olx' }), [{ label: 'Metroid Prime', confidence: 0.96 }, { label: 'Wave Race', confidence: 0.95 }], 50);
assert.deepEqual(bundleLookupTargets(expanded, 'GameCube'), []);
const oversized = mergeVisualBundleComponents(parseBundleDescription({ title: 'Lote de 21 jogos', description: Array.from({ length: 21 }, (_, i) => `Game ${i + 1}`).join(' • '), effectiveListingPrice: 100, marketplace: 'olx' }), [], 100);
assert.equal(oversized.truncated, true);
assert.deepEqual(bundleLookupTargets(oversized, 'PS2'), []);
const repeatedQuantity = mergeVisualBundleComponents(parseBundleDescription({ title: 'Lote de 6 jogos', description: '2x Mario Kart • 3x Mario Kart • Zelda', effectiveListingPrice: 100, marketplace: 'olx' }), [], 100);
assert.deepEqual(bundleLookupTargets(repeatedQuantity, 'GameCube'), [{ query: 'Mario Kart', platform: 'GameCube', quantity: 5 }, { query: 'Zelda', platform: 'GameCube', quantity: 1 }]);
const ambiguousTextOnly = mergeVisualBundleComponents(parseBundleDescription({ title: 'Coleção GameCube', description: 'Mario Sunshine\nLuigi Mansion', effectiveListingPrice: 50, marketplace: 'olx' }), [], 50);
assert.deepEqual(bundleLookupTargets(ambiguousTextOnly, 'GameCube'), []);
const catalogueParse = parseBundleDescription({ title: 'Jogos GameCube', description: '50 € cada', effectiveListingPrice: 50, marketplace: 'olx' });
assert.equal(mergeVisualBundleComponents(catalogueParse, confirmedVisualComponents(visualBundleEvidence), 50).saleMode, 'per-item');

// High-confidence total count/risk must block a partial photo-derived valuation.
const partialVisualCount = withOlxVisualEvidence(createOlxListingEvidence({ title: 'Jogos PS2', price: 30, description: 'Material das fotos', images: gallery }), [
  { type: 'game', label: 'Gran Turismo 4', confidence: 0.96, sourceImageIndex: 0 },
  { type: 'game', label: 'God of War', confidence: 0.95, sourceImageIndex: 1 },
  { type: 'item-count', label: 'visible items', count: 5, confidence: 0.95, sourceImageIndex: 2 }
]);
assert.deepEqual(safeVisualComponentsForBundle(partialVisualCount), []);
assert.equal(visualEvidenceImpliesBundle(partialVisualCount), false);
const reproRisk = withOlxVisualEvidence(createOlxListingEvidence({ title: 'Jogos', images: gallery }), [
  { type: 'game', label: 'Mario Kart', confidence: 0.96, sourceImageIndex: 0 },
  { type: 'game', label: 'Zelda', confidence: 0.96, sourceImageIndex: 1 },
  { type: 'repro-risk', label: 'possible repro', confidence: 0.9, sourceImageIndex: 2 }
]);
assert.deepEqual(safeVisualComponentsForBundle(reproRisk), []);

// Seller exclusions are authoritative. Unresolved exclusions block visual promotion.
const excluded = (title, description, findings, images = gallery) => withOlxVisualEvidence(createOlxListingEvidence({ title, price: 50, description, images }), findings);
assert.deepEqual(safeVisualComponentsForBundle(excluded('GameCube + jogo', 'Não inclui a consola', [
  { type: 'console', label: 'Nintendo GameCube', confidence: 0.98, sourceImageIndex: 0 }, { type: 'game', label: 'Luigi Mansion', confidence: 0.96, sourceImageIndex: 1 }
])), []);
assert.deepEqual(safeVisualComponentsForBundle(excluded('Jogos GameCube sem consola', 'Material das fotos', [
  { type: 'console', label: 'Nintendo GameCube', confidence: 0.98, sourceImageIndex: 0 }, { type: 'game', label: 'Luigi Mansion', confidence: 0.96, sourceImageIndex: 1 }
])), []);
for (const description of ['Sem Mario Kart Double Dash', 'Sem Mario Kart', 'Sem o Mario Kart', 'O Mario Kart não está incluído']) {
  assert.deepEqual(safeVisualComponentsForBundle(excluded('Jogos GameCube', description, [
    { type: 'game', label: 'Mario Kart Double Dash', confidence: 0.98, sourceImageIndex: 0 }, { type: 'game', label: 'Luigi Mansion', confidence: 0.96, sourceImageIndex: 1 }
  ])), []);
}
assert.deepEqual(safeVisualComponentsForBundle(excluded('GameCube e extras', 'Sem comando', [
  { type: 'console', label: 'Nintendo GameCube', confidence: 0.98, sourceImageIndex: 0 }, { type: 'accessory', label: 'Nintendo GameCube Controller', confidence: 0.96, sourceImageIndex: 1 }
])), []);

// Real production regression: sold OLX components visible in stale photos must not return as valuation targets.
const soldGameCube = excluded(
  'Consola Gamecube + 10 jogos',
  'Consola Gamecube preta com caixa, comando e cartão de memória 130,00€ VENDIDA Jogos: Resident Evil com caixa e manual 25,00€ VENDIDO Spyro: Enter the Dragonfly (selado) 50,00€',
  [
    { type: 'console', label: 'Nintendo GameCube Console', confidence: 0.99, sourceImageIndex: 0 },
    { type: 'accessory', label: 'Nintendo GameCube Memory Card', confidence: 0.95, sourceImageIndex: 0 },
    { type: 'game', label: 'Resident Evil', confidence: 0.99, sourceImageIndex: 1 },
    { type: 'game', label: 'Spyro: Enter the Dragonfly', confidence: 0.99, sourceImageIndex: 2 }
  ]
);
assert.equal(soldGameCube.textEvidence.soldSignal, true);
assert.equal(soldGameCube.textEvidence.exclusionSignal, true);
assert.deepEqual(safeVisualComponentsForBundle(soldGameCube), []);
assert.equal(visualEvidenceImpliesBundle(soldGameCube), false);
const unsoldGameCube = excluded('GameCube + jogos', 'Material das fotos', [
  { type: 'console', label: 'Nintendo GameCube Console', confidence: 0.99, sourceImageIndex: 0 },
  { type: 'game', label: 'Spyro: Enter the Dragonfly', confidence: 0.99, sourceImageIndex: 1 }
]);
assert.equal(unsoldGameCube.textEvidence.soldSignal, false);
assert.equal(visualEvidenceImpliesBundle(unsoldGameCube), true);

const explicitlyExcluded = excluded('Jogos GameCube', 'Não inclui a consola; inclui os jogos das fotos', [
  { type: 'console', label: 'Nintendo GameCube', confidence: 0.98, sourceImageIndex: 0, excluded: true },
  { type: 'game', label: 'Luigi Mansion', confidence: 0.96, sourceImageIndex: 1 },
  { type: 'game', label: 'Mario Sunshine', confidence: 0.95, sourceImageIndex: 2 }
]);
assert.deepEqual(safeVisualComponentsForBundle(explicitlyExcluded).map((x) => x.label), ['Luigi Mansion', 'Mario Sunshine']);

// Wanted/trade text must never return through photo identities.
assert.deepEqual(excludeVisualComponentsMatchingText([{ label: 'Mario Kart Double Dash' }, { label: 'Luigi Mansion' }], ['um Mario Kart Double Dash']), [{ label: 'Luigi Mansion' }]);

// Visual bundle evidence must override text-only hardware/accessory lead rejection, but not hard safety rejections.
assert.deepEqual(shouldReject({ title: 'Nintendo GameCube', description: '', price: 200 }, 'GameCube', { visualBundle: true }), []);
assert.deepEqual(shouldReject({ title: 'Nintendo GameCube com comando', description: '', price: 200 }, 'GameCube', { visualBundle: true }), []);
assert.ok(shouldReject({ title: 'GameCube repro', description: '', price: 20 }, 'GameCube', { visualBundle: true }).includes('Possible reproduction/bootleg'));
assert.deepEqual(shouldReject({
  title: 'Coleção de 300 cartas Magic The Gathering',
  description: '',
  price: 80
}, 'Magic Bulk'), [],
'Magic Bulk rejection path must resolve the shared helper without a runtime ReferenceError');

// Valuation queue uses sanitized offered text while retaining raw listing evidence separately.
const rawTradeEvidence = createOlxListingEvidence({ title: 'Mario Kart', description: 'Mario Kart; troco por Zelda com caixa e manual', images: gallery });
const sanitizedTrade = sanitizeOlxReviewPayload({ items: [{
  id: 'TRADE1', url: 'u', title: 'Mario Kart', description: rawTradeEvidence.description, price: 20, currency: 'EUR', platform: 'GameCube', listingEvidence: rawTradeEvidence
}] }).payload.items[0];
const tradeQueued = queuedListing('olx', sanitizedTrade, { id: 'TRADE1', url: 'u', title: sanitizedTrade.title, description: sanitizedTrade.description, price: 20, currency: 'EUR', platform: 'GameCube' }, [], { listings: {} });
assert.equal(tradeQueued.offeredDescription, sanitizedTrade.description);
assert.ok(!tradeQueued.offeredDescription.includes('Zelda'));
assert.equal(tradeQueued.listingEvidence.description, rawTradeEvidence.description);

// Material evidence resurfaces once and invalidates completed valuation snapshots.
const queued = queuedListing('olx', { id: 'ID1', listingEvidence: visual }, { id: 'ID1', url: 'u', title: 'Jogos', description: visual.description, price: 50, currency: 'EUR', platform: 'PS2' }, [], { listings: {} });
const completedQueue = { version: 4, items: {}, snapshots: { [queued.key]: { observationFingerprint: queued.observationFingerprint } }, snapshotHistory: {} };
const changedQueued = queuedListing('olx', { id: 'ID1', listingEvidence: changed }, { id: 'ID1', url: 'u', title: 'Jogos', description: changed.description, price: 50, currency: 'EUR', platform: 'PS2' }, [], { listings: {} });
const requeued = mergeQueue(completedQueue, [changedQueued]);
assert.equal(requeued.snapshots[queued.key], undefined);
assert.equal(requeued.items[queued.key].observationFingerprint, changedQueued.observationFingerprint);
const reviewedSeen = { triageVersion: 4, evidenceFingerprint: olxEvidenceFingerprint(visual) };
assert.equal(needsOlxEvidenceReview(reviewedSeen, { listingEvidence: changed }), true);
const resurfaced = selectOlxItemsForEvidenceReview([{ id: 'ID1', triageVersion: 4, listingEvidence: changed }], { ids: { ID1: reviewedSeen } });
assert.equal(resurfaced.length, 1);
const updatedBaseline = { triageVersion: 4, evidenceFingerprint: olxEvidenceFingerprint(changed) };
assert.equal(needsOlxEvidenceReview(updatedBaseline, { listingEvidence: changed }), false);
assert.equal(selectOlxItemsForEvidenceReview(resurfaced, { ids: { ID1: updatedBaseline } }).length, 0);

console.log('OLX full listing evidence regression tests passed.');
