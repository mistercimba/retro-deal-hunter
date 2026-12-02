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

// Frozen pre-fix policy, compared with the actual published IDs and order.
// The normalized full set has no age evictions in this production fixture.
const normalized = pruneVintedReviewQueue(eligible, { maxItems: 2000 });
assert.equal(normalized.stats.staleEvictedCount, 0);
function legacyTier(item) {
  const { category = '', platform, isBundle, isConsoleLead } = item.triage;
  const priority = reviewPriority(item);
  if (category.startsWith('zelda-') || platform === 'GameCube' ||
      (isBundle && priority >= 720) || (isConsoleLead && priority >= 740) || priority >= 800) return 2;
  return ['PS1', 'PS2', 'NES', 'SNES', 'N64', 'Game Boy', 'GBC', 'GBA', 'GBA SP', 'DS', '3DS', 'Wii', 'Wii U', 'Switch'].includes(platform) ? 1 : 0;
}
const legacyItems = [...normalized.items].sort((a, b) =>
  legacyTier(b) - legacyTier(a) ||
  reviewSelectionPriority(b) - reviewSelectionPriority(a) ||
  reviewPriority(b) - reviewPriority(a) ||
  (a._reviewQueue?.deferredRuns ?? 0) - (b._reviewQueue?.deferredRuns ?? 0) ||
  Number(a.price) - Number(b.price)
).slice(0, fixture.expected.retainedCount);
const oldSelected = selectForDetails(legacyItems, 1)[0];
assert.equal(String(oldSelected.id), fixture.expected.selectedId);
assert.deepEqual(legacyItems.filter((item) => item.id !== oldSelected.id).map((item) => String(item.id)), fixture.expected.publishedPendingIds);
assert.equal(legacyItems.filter((item) => freshIds.has(String(item.id))).length, fixture.expected.newRetainedCount);

const fixed = pruneVintedReviewQueue(eligible);
assert.equal(fixed.stats.policyVersion, 2);
assert.equal(fixed.items.length, fixture.expected.retainedCount, 'storage budget stays at 300');
assert.equal(fixed.stats.capEvictedCount, fixture.expected.capEvictedCount);
const retainedFresh = fixed.items.filter((item) => freshIds.has(String(item.id)));
assert.equal(retainedFresh.length, 32, 'the same evidence retains 32 fresh leads instead of one');
const lostFreshZelda = eligible.filter((item) => freshIds.has(String(item.id)) && item.triage.category.startsWith('zelda-') && !legacyItems.some((old) => old.id === item.id));
assert.equal(lostFreshZelda.length, 19);
for (const item of lostFreshZelda) {
  assert.ok(fixed.items.some((kept) => kept.id === item.id), `higher-priority fresh Zelda ${item.id} survives`);
}
assert.equal(String(selectForDetails(fixed.items, 1)[0].id), fixture.expected.selectedId,
  'the existing age-based detail fairness and one-attempt selection stay intact');
assert.equal(new Set(fixed.items.map((item) => String(item.id))).size, fixed.items.length);
assert.equal(JSON.stringify(fixture), frozenBefore,
  'retention and selection do not mutate the frozen queue');

console.log('Vinted frozen production retention regression passed: 1 -> 32 fresh retained, unchanged 300-item cap and detail selection.');
