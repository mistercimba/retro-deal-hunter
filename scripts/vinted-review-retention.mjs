import { reviewPriority, reviewSelectionPriority } from './vinted-review-queue.mjs';
import { correctVintedCandidatePlatformFromTitle } from './vinted-platform-evidence.mjs';

export const DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS = 300;
export const VINTED_REVIEW_RETENTION_POLICY_VERSION = 2;
export const VINTED_REVIEW_CORE_MAX_DEFERRED_RUNS = 20;
export const VINTED_REVIEW_LOW_MAX_DEFERRED_RUNS = 8;

const CORE_PLATFORMS = new Set([
  'PS1', 'PS2',
  'NES', 'SNES', 'N64', 'Game Boy', 'GBC', 'GBA', 'GBA SP',
  'DS', '3DS', 'Wii', 'Wii U', 'Switch'
]);

function deferredRuns(candidate) {
  const value = Number(candidate?._reviewQueue?.deferredRuns ?? 0);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

function retentionTier(candidate) {
  const triage = candidate?.triage ?? {};
  const category = String(triage.category ?? '');
  const platform = String(triage.platform ?? '');
  const priority = reviewPriority(candidate);

  if (category.startsWith('zelda-')) return 'protected';
  if (platform === 'GameCube') return 'protected';
  if (triage.isBundle && priority >= 720) return 'protected';
  if (triage.isConsoleLead && priority >= 740) return 'protected';
  if (priority >= 800) return 'protected';
  if (CORE_PLATFORMS.has(platform)) return 'core';
  return 'low';
}

function maxDeferredRunsFor(candidate) {
  const tier = retentionTier(candidate);
  if (tier === 'protected') return Number.POSITIVE_INFINITY;
  if (tier === 'core') return VINTED_REVIEW_CORE_MAX_DEFERRED_RUNS;
  return VINTED_REVIEW_LOW_MAX_DEFERRED_RUNS;
}

function safeMaxItems(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS;
  return Math.max(25, Math.min(Math.floor(parsed), 2000));
}

function tierRank(candidate) {
  const tier = retentionTier(candidate);
  if (tier === 'protected') return 2;
  if (tier === 'core') return 1;
  return 0;
}

function retentionComparator(a, b) {
  return tierRank(b) - tierRank(a)
    || reviewPriority(b) - reviewPriority(a)
    // Aging protects an eventual detail attempt, not a permanent storage claim
    // over a newly discovered candidate with higher objective priority.
    || reviewSelectionPriority(b) - reviewSelectionPriority(a)
    || deferredRuns(a) - deferredRuns(b)
    || Number(a?.price ?? Number.POSITIVE_INFINITY) - Number(b?.price ?? Number.POSITIVE_INFINITY);
}

export function pruneVintedReviewQueue(candidates, { maxItems = DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS } = {}) {
  const input = (Array.isArray(candidates) ? candidates : [])
    .filter((candidate) => candidate?.id)
    .map(correctVintedCandidatePlatformFromTitle);
  const staleEvicted = [];
  const survivors = [];

  for (const candidate of input) {
    const maxDeferredRuns = maxDeferredRunsFor(candidate);
    if (deferredRuns(candidate) > maxDeferredRuns) {
      staleEvicted.push({ candidate, reason: 'stale', tier: retentionTier(candidate), maxDeferredRuns });
    } else {
      survivors.push(candidate);
    }
  }

  const queueCap = safeMaxItems(maxItems);
  const ordered = survivors.sort(retentionComparator);
  const items = ordered.slice(0, queueCap);
  const capEvicted = ordered.slice(queueCap).map((candidate) => ({
    candidate,
    reason: 'capacity',
    tier: retentionTier(candidate),
    maxDeferredRuns: maxDeferredRunsFor(candidate)
  }));

  return {
    items,
    evicted: [...staleEvicted, ...capEvicted],
    stats: {
      policyVersion: VINTED_REVIEW_RETENTION_POLICY_VERSION,
      inputCount: input.length,
      retainedCount: items.length,
      evictedCount: staleEvicted.length + capEvicted.length,
      staleEvictedCount: staleEvicted.length,
      capEvictedCount: capEvicted.length,
      maxItems: queueCap
    }
  };
}
