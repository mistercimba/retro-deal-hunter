import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson, writeGeneration } from './atomic-write.mjs';
import {
  VINTED_REVIEW_VERSION,
  mergeReviewRefreshInput,
  needsVintedReviewRefresh,
  stampVintedReviewVersion
} from './vinted-review-version.mjs';

const DATA_DIR = path.resolve('data');
const CANDIDATES_PATH = path.join(DATA_DIR, 'candidates.json');
const NEW_CANDIDATES_PATH = path.join(DATA_DIR, 'new-candidates.json');
const QUEUE_PATH = path.join(DATA_DIR, 'vinted-review-queue.json');
const REVIEW_PATH = path.join(DATA_DIR, 'new-review.json');
const REVIEW_MANIFEST_PATH = path.join(DATA_DIR, 'enrich-new-generation.json');

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

const queueBefore = await readJson(QUEUE_PATH, { version: 1, items: [] });
const reviewBefore = await readJson(REVIEW_PATH, { meta: {}, items: [], deferred: [] });
const needsRefresh = needsVintedReviewRefresh(queueBefore, reviewBefore);
let originalNewCandidates = null;

if (needsRefresh) {
  const allCandidates = await readJson(CANDIDATES_PATH, { meta: {}, items: [] });
  const newCandidates = await readJson(NEW_CANDIDATES_PATH, { meta: allCandidates.meta ?? {}, items: [] });
  try {
    originalNewCandidates = await fs.readFile(NEW_CANDIDATES_PATH, 'utf8');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  const items = mergeReviewRefreshInput(allCandidates.items, newCandidates.items);
  await fs.writeFile(NEW_CANDIDATES_PATH, `${JSON.stringify({
    ...newCandidates,
    meta: { ...(newCandidates.meta ?? {}), reviewRefreshVersion: VINTED_REVIEW_VERSION },
    items
  }, null, 2)}\n`);
  console.log(`Vinted review version changed; re-evaluating ${items.length} current candidates with cached details reused where available.`);
}

try {
  await import('./enrich-new.mjs');

  const [queueAfter, reviewAfter] = await Promise.all([
    readJson(QUEUE_PATH, { version: 1, items: [] }),
    readJson(REVIEW_PATH, { meta: {}, items: [], deferred: [] })
  ]);
  // The queue remains operational state, while the final review is a completed
  // generation. Publish its manifest last so readers can never observe a new
  // manifest before its matching review component is durable.
  await atomicWriteJson(QUEUE_PATH, stampVintedReviewVersion(queueAfter));
  await writeGeneration({
    manifestPath: REVIEW_MANIFEST_PATH,
    json: [{ path: REVIEW_PATH, payload: stampVintedReviewVersion(reviewAfter) }]
  });
} finally {
  if (needsRefresh) {
    if (originalNewCandidates === null) await fs.rm(NEW_CANDIDATES_PATH, { force: true });
    else await fs.writeFile(NEW_CANDIDATES_PATH, originalNewCandidates);
  }
}
