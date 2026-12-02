import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { readConsistentGeneration } from './atomic-write.mjs';
import {
  VINTED_REVIEW_VERSION,
  mergeReviewRefreshInput,
  needsVintedReviewRefresh,
  stampVintedReviewVersion
} from './vinted-review-version.mjs';

assert.equal(needsVintedReviewRefresh({}, {}), false, 'Legacy unstamped state must adopt the current version without forcing a backlog rebuild.');
assert.equal(needsVintedReviewRefresh({ meta: { reviewVersion: VINTED_REVIEW_VERSION } }, { meta: { reviewVersion: VINTED_REVIEW_VERSION } }), false);
assert.equal(needsVintedReviewRefresh({ meta: { reviewVersion: 1 } }, {}, 2), true, 'An explicitly older queue version must trigger a review refresh.');
assert.equal(needsVintedReviewRefresh({}, { meta: { reviewVersion: VINTED_REVIEW_VERSION + 1 } }), true, 'Any explicit version mismatch must trigger a refresh.');

const refreshed = mergeReviewRefreshInput(
  [{ id: 'old', title: 'old title' }, { id: 'same', price: '50' }],
  [{ id: 'same', price: '40' }, { id: 'new', title: 'new' }]
);
assert.deepEqual(refreshed.map((item) => item.id), ['old', 'same', 'new']);
assert.equal(refreshed.find((item) => item.id === 'same')?.price, '40', 'Current candidates must win over stale all-candidate snapshots.');

const stamped = stampVintedReviewVersion({ meta: { generatedAt: 'now' }, items: [] });
assert.equal(stamped.meta.reviewVersion, VINTED_REVIEW_VERSION);
assert.equal(stamped.meta.generatedAt, 'now');

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vinted-review-version-'));
try {
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.mkdir(path.join(root, 'config'), { recursive: true });
  await fs.writeFile(path.join(root, 'data/new-candidates.json'), JSON.stringify({ meta: { country: 'PT' }, items: [] }));
  await fs.writeFile(path.join(root, 'config/feedback.json'), JSON.stringify({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  await promisify(execFile)(process.execPath, [new URL('./enrich-new-versioned.mjs', import.meta.url).pathname], {
    cwd: root,
    env: { ...process.env, SCRAPPA_API_KEY: 'unused', VINTED_DETAIL_REQUEST_BUDGET: '0' }
  });
  const completed = await readConsistentGeneration(path.join(root, 'data/enrich-new-generation.json'), {
    review: path.join(root, 'data/new-review.json')
  });
  assert.equal(completed.payloads.review.meta.reviewVersion, VINTED_REVIEW_VERSION,
    'The versioned producer must publish the review-version stamp inside its completed generation.');
  const queue = JSON.parse(await fs.readFile(path.join(root, 'data/vinted-review-queue.json'), 'utf8'));
  assert.equal(queue.meta.reviewVersion, VINTED_REVIEW_VERSION, 'The queue lifecycle retains its review-version stamp.');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Vinted review-version regression tests passed.');
