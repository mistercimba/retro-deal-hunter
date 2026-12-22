import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  mergeReviewQueue, preDetailRejectReason, reviewPriority,
  reviewSelectionPriority, selectForDetails
} from './vinted-review-queue.mjs';
import { pruneVintedReviewQueue } from './vinted-review-retention.mjs';

const fixture = JSON.parse(await readFile(new URL('../test/fixtures/vinted-review-retention-2026-10-14.json', import.meta.url), 'utf8'));
const frozenBefore = JSON.stringify(fixture);
const freshIds = new Set(fixture.discovered.map((item) => String(item.id)));
const merged = mergeReviewQueue(fixture.previous, fixture.previous, fixture.discovered);
const eligible = merged.filter((item) => !preDetailRejectReason(item));
assert.equal(merged.length, fixture.expected.mergedCount);
assert.equal(eligible.length, fixture.expected.eligibleCount);

// The published IDs of that day depended on the Zelda and console-lead priorities retired in #42,
// so the frozen queue now guards the retention behaviour itself: an old backlog, sorted by
// waiting time first, must not push out the leads discovered in the current run.
const normalized = pruneVintedReviewQueue(eligible, { maxItems: 2000 });
const byWaitingTime = [...normalized.items].sort((a, b) =>
  reviewSelectionPriority(b) - reviewSelectionPriority(a) ||
  reviewPriority(b) - reviewPriority(a)
).slice(0, fixture.expected.retainedCount);
const freshCount = (items) => items.filter((item) => freshIds.has(String(item.id))).length;

const fixed = pruneVintedReviewQueue(eligible);
assert.equal(fixed.stats.policyVersion, 2);
assert.equal(fixed.items.length, fixture.expected.retainedCount, 'storage budget stays at 300');
assert.equal(fixed.stats.capEvictedCount, eligible.length - normalized.stats.staleEvictedCount - fixture.expected.retainedCount);
assert.ok(freshCount(fixed.items) > freshCount(byWaitingTime),
  `fresh leads survive the backlog: ${freshCount(fixed.items)} retained, ${freshCount(byWaitingTime)} when sorted by waiting time`);
assert.equal(String(selectForDetails(fixed.items, 1)[0].id), String(selectForDetails(normalized.items, 1)[0].id),
  'the capacity cut keeps the candidate that the detail selection would pick');
assert.equal(new Set(fixed.items.map((item) => String(item.id))).size, fixed.items.length);
assert.equal(JSON.stringify(fixture), frozenBefore,
  'retention and selection do not mutate the frozen queue');

console.log('Vinted frozen production retention regression passed.');
