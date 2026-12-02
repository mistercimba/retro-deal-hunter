import assert from 'node:assert/strict';
import { normalizeFeedbackState } from './feedback-state.mjs';
import {
  acceptVintedResult,
  consumeEncounteredVintedSuppressedIds,
  pruneVintedSeenSet
} from './feedback-integration.mjs';
import { mergeVintedSeenIds } from './vinted-seen-state.mjs';

const state = normalizeFeedbackState({
  version: 1,
  listings: {
    'vinted:exact': { source: 'vinted', listingId: 'exact', status: 'notInterested' }
  },
  sellers: {
    'vinted:bad seller': { source: 'vinted', identifier: 'bad seller', status: 'ignoredSeller' }
  },
  wantedTargets: []
});

const baseline = new Set(['old', 'exact', 'seller-item']);
pruneVintedSeenSet(baseline, state);
assert.equal(baseline.has('exact'), false, 'Exact suppressing feedback must be removed before durable retention.');

const decision = acceptVintedResult({ id: 'seller-item', seller: { username: 'Bad Seller' } }, state, baseline);
assert.equal(decision.accepted, false);
const encountered = consumeEncounteredVintedSuppressedIds();
assert.deepEqual(encountered, ['seller-item']);

const durable = mergeVintedSeenIds([...baseline, 'seller-item'], ['old', 'new'], encountered);
assert.equal(durable.includes('old'), true);
assert.equal(durable.includes('new'), true);
assert.equal(durable.includes('exact'), false);
assert.equal(durable.includes('seller-item'), false, 'Ignored-seller suppression must not be resurrected by durable retention.');
assert.deepEqual(consumeEncounteredVintedSuppressedIds(), [], 'Suppression side-channel must drain after persistence.');

console.log('Vinted seen/feedback integration regression tests passed.');
