import assert from 'node:assert/strict';
import { normalizeFeedbackState } from './feedback-state.mjs';
import {
  acceptOlxResult,
  acceptVintedResult,
  feedbackSuppressionReason,
  filterSearchesByFeedback,
  partitionByFeedback,
  pruneOlxSeenState,
  pruneVintedSeenSet
} from './feedback-integration.mjs';

const state = normalizeFeedbackState({
  version: 1,
  listings: {
    'vinted:blocked': { source: 'vinted', listingId: 'blocked', status: 'rejected' },
    'vinted:watched': { source: 'vinted', listingId: 'watched', status: 'watch' },
    'olx:blocked': { source: 'olx', listingId: 'blocked', status: 'notInterested' },
    'olx:watched': { source: 'olx', listingId: 'watched', status: 'watch' }
  },
  sellers: {
    'vinted:bad seller': { source: 'vinted', identifier: 'bad seller', status: 'ignoredSeller' },
    'olx:bad seller': { source: 'olx', identifier: 'bad seller', status: 'ignoredSeller' }
  },
  wantedTargets: [
    { id: 'done', name: 'Done', state: 'acquired', searchNames: { vinted: ['Dedicated target'], olx: ['Dedicated OLX'] } },
    { id: 'open', name: 'Open', state: 'active', searchNames: { vinted: ['Active target'] } },
    { id: 'unmapped', name: 'One acquired Zelda', state: 'acquired' }
  ]
});

const vintedSeen = new Set(['blocked', 'watched', 'seller']);
pruneVintedSeenSet(vintedSeen, state);
assert.equal(vintedSeen.has('blocked'), false, 'Exact Vinted suppression must prune an already-seen ID even when it is not encountered.');
assert.equal(vintedSeen.has('watched'), true, 'Watch feedback must leave an already-seen Vinted ID intact.');
assert.deepEqual(acceptVintedResult({ id: 'blocked' }, state, vintedSeen), { accepted: false, reason: 'listing:rejected', isNew: false });
assert.equal(acceptVintedResult({ id: 'blocked' }, normalizeFeedbackState({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }), vintedSeen).isNew, true,
  'Removing suppression must allow the listing to be new later.');
assert.equal(feedbackSuppressionReason(state, 'vinted', { id: 'seller', seller: { username: 'Bad Seller' } }), 'seller:ignoredSeller');
assert.equal(acceptVintedResult({ id: 'seller', seller: { username: 'Bad Seller' } }, state, vintedSeen).accepted, false);
assert.equal(vintedSeen.has('seller'), false, 'Encountered ignored-seller suppression must prune an already-seen Vinted ID.');

const cache = { queued: { seller: { username: 'bad seller' }, description: 'useful cached detail' } };
const queue = partitionByFeedback([{ id: 'queued', title: 'Previously deferred' }], state, 'vinted', cache);
assert.equal(queue.allowed.length, 0, 'Queued work must be removed before detail selection.');
assert.equal(queue.suppressed[0].reason, 'seller:ignoredSeller');
assert.equal(cache.queued.description, 'useful cached detail', 'Suppression must not delete cache entries.');

const orderedOlx = [{ id: 'blocked' }, { id: 'fetchable' }];
const olx = partitionByFeedback(orderedOlx, state, 'olx');
assert.deepEqual(olx.allowed.slice(0, 1).map((item) => item.id), ['fetchable'],
  'Exact OLX feedback must be removed before a detail slot is selected.');

const olxSeen = { ids: { blocked: { firstSeenAt: 'before-feedback' }, watched: { firstSeenAt: 'before-feedback' } } };
pruneOlxSeenState(olxSeen, state);
assert.equal(olxSeen.ids.blocked, undefined, 'Exact OLX suppression must prune an already-seen ID even when it is not encountered.');
assert.deepEqual(olxSeen.ids.watched, { firstSeenAt: 'before-feedback' }, 'Watch feedback must leave an already-seen OLX ID intact.');
const clearedOlxState = normalizeFeedbackState({ version: 1, listings: {}, sellers: {}, wantedTargets: [] });
assert.equal(feedbackSuppressionReason(clearedOlxState, 'olx', { id: 'blocked' }), null);
assert.equal(Boolean(olxSeen.ids.blocked), false, 'Removing OLX suppression must make the pruned listing new again.');
olxSeen.ids.seller = { firstSeenAt: 'before-feedback' };
assert.deepEqual(acceptOlxResult({ id: 'seller' }, state, olxSeen, { seller: { username: 'Bad Seller' } }),
  { accepted: false, reason: 'seller:ignoredSeller' });
assert.equal(olxSeen.ids.seller, undefined, 'Encountered ignored-seller suppression must prune an already-seen OLX ID.');

const searches = [{ name: 'Dedicated target' }, { name: 'Active target' }, { name: 'Zelda GameCube' }];
assert.deepEqual(filterSearchesByFeedback(searches, state, 'vinted').map((search) => search.name), ['Active target', 'Zelda GameCube']);

console.log('feedback integration tests passed');
