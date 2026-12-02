import fs from 'node:fs/promises';
import path from 'node:path';
import { writeGeneration } from './atomic-write.mjs';
import {
  isTerminalDetailStatus,
  mergeReviewQueue,
  pendingReviewCandidates,
  preDetailRejectReason,
  selectForDetails
} from './vinted-review-queue.mjs';
import {
  DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS,
  pruneVintedReviewQueue
} from './vinted-review-retention.mjs';
import { createVintedDetailProvider } from './vinted-detail-provider.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { partitionByFeedback } from './feedback-integration.mjs';
import { normalizeVintedDetail, vintedPlatformCheck } from './vinted-detail.mjs';

const DATA_DIR = path.resolve('data');
const NEW_CANDIDATES_PATH = path.join(DATA_DIR, 'new-candidates.json');
const CACHE_PATH = path.join(DATA_DIR, 'detail-cache.json');
const QUEUE_PATH = path.join(DATA_DIR, 'vinted-review-queue.json');
const REVIEW_JSON_PATH = path.join(DATA_DIR, 'new-review.json');
const REVIEW_MD_PATH = path.join(DATA_DIR, 'new-review.md');
const FEEDBACK_PATH = path.resolve('config/feedback.json');
const GENERATION_MANIFEST_PATH = path.join(DATA_DIR, 'enrich-new-generation.json');
const DETAIL_REQUEST_BUDGET = Math.min(Math.max(Number(
  process.env.VINTED_DETAIL_REQUEST_BUDGET ?? process.env.NEW_DETAIL_LIMIT ?? 4
), 0), 6);
const configuredQueueMax = Number(process.env.VINTED_REVIEW_QUEUE_MAX_ITEMS ?? DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS);
const REVIEW_QUEUE_MAX_ITEMS = Number.isFinite(configuredQueueMax) && configuredQueueMax > 0
  ? Math.max(25, Math.min(Math.floor(configuredQueueMax), 2000))
  : DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS;

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function escapeTable(value) {
  return String(value ?? '—').replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function excerpt(value, max = 200) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '—';
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function buildReport(meta, rows, skipped, deferred, errors) {
  const lines = [
    '# New Vinted candidates — detailed review',
    '',
    `Generated: ${meta.generatedAt}`,
    `Detail provider: ${meta.detailProvider}`,
    `New candidates received: ${meta.inputCount}`,
    `Carried from previous queue: ${meta.carriedInputCount}`,
    `Review queue considered: ${meta.queueInputCount}`,
    `Uncached candidates before retention: ${meta.queueBeforeRetentionCount}`,
    `Retained for detail queue: ${meta.retainedForDetailCount}/${meta.queueRetentionMaxItems} max`,
    `Evicted by queue retention: ${meta.queueEvictedCount} (${meta.queueStaleEvictedCount} stale + ${meta.queueCapEvictedCount} over capacity)`,
    `Reviewed with item details: ${rows.length}`,
    `Enriched now: ${meta.enrichedNowCount}`,
    `Reused cached details: ${meta.cachedReuseCount}`,
    `Pending after run: ${meta.pendingQueueCount}`,
    `Deferred for detail budget: ${deferred.length}`,
    `Detail attempts: ${meta.detailAttemptsUsed}/${meta.detailRequestBudget}`,
    `Skipped before detail request: ${skipped.length}`,
    `Non-terminal detail failures retained: ${meta.retainedFailureCount}`,
    `Terminal detail failures evicted: ${meta.terminalFailureCount}`,
    '',
    '> Bounded persistent deal-hunter queue: Zelda, GameCube, strong bundles and high-value console leads are protected; lower-EV stale candidates expire and capacity pruning keeps the best remaining targets.',
    ''
  ];

  if (rows.length === 0) lines.push('No queued candidates have item details available yet.', '');
  else {
    lines.push('| Target | Title | Price | Category | Platform check | Description | Seller | Link |');
    lines.push('|---|---|---:|---|---|---|---|---|');
    for (const row of rows) {
      const price = row.detail.price ? `${row.detail.price}${row.detail.currency ? ` ${row.detail.currency}` : ''}` : '—';
      lines.push(`| ${escapeTable(row.candidate.triage?.label)} | ${escapeTable(row.detail.title)} | ${escapeTable(price)} | ${escapeTable(row.detail.category)} | ${escapeTable(row.platformCheck)} | ${escapeTable(excerpt(row.detail.description))} | ${escapeTable(row.detail.seller?.username)} | [Open on Vinted](${row.detail.url ?? row.candidate.url}) |`);
    }
    lines.push('');
  }

  if (deferred.length > 0) {
    lines.push('## Deferred', '');
    for (const item of deferred) lines.push(`- ${item.title} — remains in bounded persistent queue; detail budget exhausted for this run`);
    lines.push('');
  }

  if (errors.length > 0) {
    lines.push('## Detail errors', '');
    for (const error of errors) {
      const disposition = error.terminal ? 'removed from persistent queue' : 'retained in persistent queue';
      lines.push(`- ${error.title} — ${error.error}; ${disposition}`);
    }
    lines.push('');
  }

  if (skipped.length > 0) {
    lines.push('## Skipped before details', '');
    for (const item of skipped) lines.push(`- ${item.title} — ${item.skipReason}`);
    lines.push('');
  }

  return lines.join('\n');
}

const payload = await readJson(NEW_CANDIDATES_PATH, { meta: {}, items: [] });
const previousReview = await readJson(REVIEW_JSON_PATH, { deferred: [] });
const queuePayload = await readJson(QUEUE_PATH, { version: 1, items: [] });
const cachePayload = await readJson(CACHE_PATH, { version: 1, items: {} });
const cache = cachePayload?.items && typeof cachePayload.items === 'object' ? cachePayload.items : {};
const currentInput = Array.isArray(payload.items) ? payload.items : [];
const previousQueue = Array.isArray(queuePayload.items) ? queuePayload.items : [];
const bootstrapDeferred = Array.isArray(previousReview.deferred) ? previousReview.deferred : [];
const mergedInput = mergeReviewQueue(previousQueue, bootstrapDeferred, currentInput);
const feedback = normalizeFeedbackState(await readJson(FEEDBACK_PATH, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
const feedbackPartition = partitionByFeedback(mergedInput, feedback, 'vinted', cache);
const input = feedbackPartition.allowed;
const currentIds = new Set(currentInput.filter((item) => item?.id).map((item) => String(item.id)));
const country = String(payload.meta?.country ?? 'PT').toUpperCase();

const skipped = [];
const eligible = [];
for (const item of input) {
  const skipReason = preDetailRejectReason(item);
  if (skipReason) skipped.push({ ...item, skipReason });
  else eligible.push(item);
}

const cachedBefore = new Set(eligible.filter((item) => cache[String(item.id)]).map((item) => String(item.id)));
const uncachedBeforeRetention = eligible.filter((item) => !cache[String(item.id)]);
const retention = pruneVintedReviewQueue(uncachedBeforeRetention, { maxItems: REVIEW_QUEUE_MAX_ITEMS });
const uncached = retention.items;
const selected = selectForDetails(uncached, DETAIL_REQUEST_BUDGET);
const detailProvider = createVintedDetailProvider({ budget: DETAIL_REQUEST_BUDGET });
const attemptedIds = new Set();
const errors = [];
let enrichedNowCount = 0;

for (const candidate of selected) {
  if (detailProvider.remainingBudget === 0) break;
  attemptedIds.add(String(candidate.id));
  try {
    const raw = await detailProvider.fetch({ id: candidate.id, country, url: candidate.url });
    cache[String(candidate.id)] = normalizeVintedDetail(raw, candidate);
    enrichedNowCount += 1;
  } catch (error) {
    const status = Number.isFinite(Number(error?.status)) ? Number(error.status) : null;
    errors.push({
      id: String(candidate.id),
      title: candidate.title,
      error: error.message,
      status,
      retryable: error?.retryable !== false,
      terminal: error?.terminal === true || isTerminalDetailStatus(status)
    });
  }
}

const pendingQueue = pendingReviewCandidates(uncached, cache, errors);
const deferred = pendingQueue.filter((candidate) => !attemptedIds.has(String(candidate.id)));
const rows = eligible
  .filter((candidate) => cache[String(candidate.id)])
  .map((candidate) => {
    const detail = cache[String(candidate.id)];
    return { candidate, detail, platformCheck: vintedPlatformCheck(candidate, detail) };
  });

const retainedFailureCount = errors.filter((error) => !error.terminal).length;
const terminalFailureCount = errors.filter((error) => error.terminal).length;
const generatedAt = new Date().toISOString();
const meta = {
  generatedAt,
  country,
  detailProvider: detailProvider.id,
  inputCount: currentInput.length,
  carriedInputCount: input.filter((item) => !currentIds.has(String(item.id))).length,
  queueInputCount: input.length,
  feedbackSuppressedCount: feedbackPartition.suppressed.length,
  eligibleCount: eligible.length,
  queueBeforeRetentionCount: retention.stats.inputCount,
  retainedForDetailCount: retention.stats.retainedCount,
  queueRetentionMaxItems: retention.stats.maxItems,
  queueEvictedCount: retention.stats.evictedCount,
  queueStaleEvictedCount: retention.stats.staleEvictedCount,
  queueCapEvictedCount: retention.stats.capEvictedCount,
  selectedCount: selected.length,
  reviewedCount: rows.length,
  enrichedNowCount,
  cachedReuseCount: cachedBefore.size,
  pendingQueueCount: pendingQueue.length,
  deferredCount: deferred.length,
  skippedCount: skipped.length,
  failedCount: errors.length,
  retainedFailureCount,
  terminalFailureCount,
  detailRequestBudget: DETAIL_REQUEST_BUDGET,
  detailAttemptsUsed: detailProvider.attemptsUsed
};

await writeGeneration({
  manifestPath: GENERATION_MANIFEST_PATH,
  json: [
    { path: CACHE_PATH, payload: { version: 1, items: cache } },
    { path: QUEUE_PATH, payload: { version: 1, meta: { generatedAt, country, pendingCount: pendingQueue.length, retention: retention.stats }, items: pendingQueue } },
    { path: REVIEW_JSON_PATH, payload: { meta, items: rows, skipped, deferred, errors } }
  ],
  text: [{ path: REVIEW_MD_PATH, contents: buildReport(meta, rows, skipped, deferred, errors) }]
});
await detailProvider.close?.();

console.log(`Review queue retention: ${retention.stats.inputCount} uncached -> ${retention.stats.retainedCount} retained; ${retention.stats.evictedCount} evicted (${retention.stats.staleEvictedCount} stale + ${retention.stats.capEvictedCount} over capacity), max ${retention.stats.maxItems}.`);
console.log(`New details: ${rows.length} reviewed, ${enrichedNowCount} enriched now, ${cachedBefore.size} cache hits, ${pendingQueue.length} pending, ${deferred.length} deferred, ${skipped.length} skipped, ${retainedFailureCount} retained failures, ${terminalFailureCount} terminal failures evicted.`);
console.log(`Detail provider ${detailProvider.id}: ${detailProvider.attemptsUsed}/${DETAIL_REQUEST_BUDGET} attempts.`);
