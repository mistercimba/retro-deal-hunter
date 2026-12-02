import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson } from './atomic-write.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { consumeEncounteredVintedSuppressedIds, pruneVintedSeenSet } from './feedback-integration.mjs';
import { mergeVintedSeenIds, normalizeVintedSeenIds } from './vinted-seen-state.mjs';

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

// Vinted discovery is bounded by the provider request budget; retries must never bypass it.
const previousLatestPath = '/tmp/vinted-latest-before.json';
const seenPath = path.resolve('data/seen.json');
const feedbackPath = path.resolve('config/feedback.json');
try {
  await fs.copyFile(path.resolve('data/latest.json'), previousLatestPath);
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
  await fs.rm(previousLatestPath, { force: true });
}

// Keep a normalized durable pre-search baseline so legacy seen-state shapes and feedback
// suppression remain consistent around discovery. Exact feedback suppression is pruned before
// retention; encountered ignored-seller IDs are consumed after the search so retention never
// resurrects explicitly suppressed work.
const previousSeen = await readJson(seenPath, []);
const durableBaseline = new Set(normalizeVintedSeenIds(previousSeen));
const feedback = normalizeFeedbackState(await readJson(feedbackPath, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
pruneVintedSeenSet(durableBaseline, feedback);

await import('./search-vinted.mjs');

const searchSeen = await readJson(seenPath, []);
const encounteredSuppressed = consumeEncounteredVintedSuppressedIds();
const durableSeen = mergeVintedSeenIds([...durableBaseline], searchSeen, encounteredSuppressed);
await atomicWriteJson(seenPath, durableSeen);

const { resurfaceVintedPriceDrops } = await import('./resurface-price-drops.mjs');
await resurfaceVintedPriceDrops({ previousLatestPath });
const { syncVintedPriceDropCache } = await import('./sync-vinted-price-drop-cache.mjs');
await syncVintedPriceDropCache();
