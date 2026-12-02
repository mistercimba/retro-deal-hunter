import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson, writeGeneration } from './atomic-write.mjs';
import { enrichVintedVisualRows, VINTED_VISUAL_STATE_VERSION } from './vinted-visual-evidence.mjs';
import { buildVintedVisualInput, projectVintedVisualRowsToReview } from './vinted-visual-input.mjs';
import { withVintedPerListingBudget } from './vinted-visual-budget.mjs';

const DATA_DIR = path.resolve('data');
const REVIEW_PATH = path.join(DATA_DIR, 'new-review.json');
const FRESH_CANDIDATES_PATH = path.join(DATA_DIR, 'new-candidates.json');
const REVIEW_MANIFEST_PATH = path.join(DATA_DIR, 'enrich-new-generation.json');
const STATE_PATH = path.join(DATA_DIR, 'vinted-visual-state.json');
const DISCOVERIES_PATH = path.join(DATA_DIR, 'vinted-visual-discoveries.json');

function nonNegativeInt(value, fallback) {
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function configuredProvider() {
  const moduleName = String(process.env.VINTED_VISUAL_PROVIDER_MODULE ?? '').trim();
  if (!moduleName) return null;
  const specifier = moduleName.startsWith('.') || moduleName.startsWith('/')
    ? pathToFileURL(path.resolve(moduleName)).href
    : moduleName;
  const module = await import(specifier);
  const provider = module.default ?? module.visualProvider ?? module;
  if (typeof provider?.analyze !== 'function') throw new TypeError('Vinted visual provider must expose analyze({ images, listingEvidence })');
  return provider;
}

const review = await readJson(REVIEW_PATH, { meta: {}, items: [], skipped: [], deferred: [], errors: [] });
const freshCandidates = await readJson(FRESH_CANDIDATES_PATH, { meta: {}, items: [] });
const state = await readJson(STATE_PATH, { version: VINTED_VISUAL_STATE_VERSION, items: {} });
const rawProvider = await configuredProvider();
const maxListings = nonNegativeInt(process.env.VINTED_VISUAL_MAX_LISTINGS, 4);
const maxImages = positiveInt(process.env.VINTED_VISUAL_MAX_IMAGES_PER_LISTING, 6);
const phaseBudgetMs = positiveInt(process.env.VINTED_VISUAL_PHASE_BUDGET_MS, 120_000);
const listingBudgetMs = positiveInt(process.env.VINTED_VISUAL_LISTING_BUDGET_MS, 25_000);
const provider = withVintedPerListingBudget(rawProvider, { listingBudgetMs });
const signal = AbortSignal.timeout(phaseBudgetMs);
const reviewItems = Array.isArray(review.items) ? review.items : [];
const visualInput = buildVintedVisualInput(reviewItems, Array.isArray(freshCandidates.items) ? freshCandidates.items : []);

const result = await enrichVintedVisualRows(visualInput.rows, {
  provider,
  state,
  maxListings,
  maxImages,
  signal
});

const generatedAt = new Date().toISOString();
const projectedReviewItems = projectVintedVisualRowsToReview(result.rows, reviewItems);
const promotedVisualOnlyReviewCount = Math.max(0, projectedReviewItems.length - reviewItems.length);
const nextReview = {
  ...review,
  meta: {
    ...(review.meta ?? {}),
    visualAnalysis: {
      generatedAt,
      phaseBudgetMs,
      listingBudgetMs,
      sourceCandidatesGeneratedAt: freshCandidates?.meta?.generatedAt ?? null,
      detailBackedInputCount: visualInput.detailBackedInputCount,
      freshCandidateInputCount: visualInput.freshCandidateInputCount,
      visualInputCount: visualInput.visualInputCount,
      ...result.meta,
      discoveryCount: result.discoveries.length,
      promotedVisualOnlyReviewCount
    }
  },
  items: projectedReviewItems
};

await atomicWriteJson(STATE_PATH, result.state);
await atomicWriteJson(DISCOVERIES_PATH, {
  meta: {
    generatedAt,
    sourceReviewGeneratedAt: review?.meta?.generatedAt ?? null,
    sourceCandidatesGeneratedAt: freshCandidates?.meta?.generatedAt ?? null,
    phaseBudgetMs,
    listingBudgetMs,
    detailBackedInputCount: visualInput.detailBackedInputCount,
    freshCandidateInputCount: visualInput.freshCandidateInputCount,
    visualInputCount: visualInput.visualInputCount,
    ...result.meta,
    itemCount: result.discoveries.length,
    promotedVisualOnlyReviewCount
  },
  items: result.discoveries
});
await writeGeneration({
  manifestPath: REVIEW_MANIFEST_PATH,
  json: [{ path: REVIEW_PATH, payload: nextReview }]
});

const listingTimeouts = Number(result.meta?.providerStats?.listingTimeouts ?? 0);
console.log(`Vinted visual deep discovery: ${result.meta.selectedCount} selected from ${visualInput.detailBackedInputCount} detail-backed + ${visualInput.freshCandidateInputCount} fresh-thumbnail inputs, ${result.meta.completedCount} completed, ${result.meta.cachedReuseCount} cached, ${result.meta.failedCount} failed, ${result.meta.deferredCount + result.meta.deferredByBudget} deferred, ${listingTimeouts} listing timeouts (cap ${listingBudgetMs}ms), ${result.discoveries.length} discoveries, ${promotedVisualOnlyReviewCount} visual-only review promotions.`);
