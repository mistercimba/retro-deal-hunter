import assert from 'node:assert/strict';
import {
  mergeReviewQueue,
  pendingReviewCandidates,
  reviewSelectionPriority,
  selectForDetails
} from './vinted-review-queue.mjs';

function candidate(id, platform, category, score = 70, price = '25') {
  return {
    id,
    title: `${id} ${platform || 'retro game'}`,
    price,
    triage: { platform, category, score, isBundle: false, isConsoleLead: false }
  };
}

const oldLow = candidate('old-low', 'Mega Drive', 'mega-drive');
const freshHigh = candidate('fresh-high', 'GameCube', 'gamecube');
assert.equal(selectForDetails([oldLow, freshHigh], 1)[0].id, 'fresh-high',
  'Normal objective priority must still win before any candidate has aged.');

const onceCarried = mergeReviewQueue([oldLow], [], [freshHigh]);
assert.equal(onceCarried.find((item) => item.id === 'old-low')._reviewQueue.deferredRuns, 1,
  'A candidate carried from the persistent queue must gain exactly one deferred run.');
assert.equal(onceCarried.find((item) => item.id === 'fresh-high')._reviewQueue, undefined,
  'A newly discovered candidate must not receive an aging bonus.');

const refreshedOld = { ...oldLow, price: '20' };
const refreshedMerge = mergeReviewQueue([
  { ...oldLow, _reviewQueue: { deferredRuns: 4 } }
], [], [refreshedOld]);
const refreshedResult = refreshedMerge.find((item) => item.id === 'old-low');
assert.equal(refreshedResult.price, '20', 'Fresh listing fields should still replace stale queue fields.');
assert.equal(refreshedResult._reviewQueue.deferredRuns, 5,
  'Refreshing a listing must preserve its queue age and increment it only once per run.');

let queue = [oldLow];
let selectedOldAt = null;
for (let run = 1; run <= 20; run += 1) {
  const newHigh = candidate(`fresh-gamecube-${run}`, 'GameCube', 'gamecube');
  const merged = mergeReviewQueue(queue, [], [newHigh]);
  const selected = selectForDetails(merged, 1)[0];
  if (selected.id === 'old-low') {
    selectedOldAt = run;
    break;
  }
  queue = pendingReviewCandidates(merged.filter((item) => item.id !== selected.id));
}
assert.ok(selectedOldAt !== null && selectedOldAt <= 12,
  `An eligible old lower-priority candidate must eventually beat an endless stream of fresh higher-priority leads; selected at run ${selectedOldAt}.`);

const agedFailure = {
  ...candidate('retry-me', 'GameCube', 'gamecube'),
  _reviewQueue: { deferredRuns: 8 }
};
const pendingAfterFailure = pendingReviewCandidates([agedFailure], {}, [
  { id: 'retry-me', status: 503, terminal: false }
]);
assert.equal(pendingAfterFailure[0]._reviewQueue.deferredRuns, 0,
  'A candidate that actually consumed a Detail attempt and failed transiently must reset its aging counter.');
assert.ok(reviewSelectionPriority({ ...oldLow, _reviewQueue: { deferredRuns: 12 } }) > reviewSelectionPriority(freshHigh),
  'A sufficiently deferred valid lead must receive a bounded anti-starvation boost over a fresh lead.');

console.log('Vinted review queue fairness regression tests passed.');
