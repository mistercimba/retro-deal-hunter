import assert from 'node:assert/strict';
import './test-olx-visual-cache-budget.mjs';
import { createOlxListingEvidence } from './olx-listing-evidence.mjs';
import {
  applyPrioritizedOlxVisualEvidence,
  olxVisualEvidencePriority,
  rankOlxVisualEvidenceCandidates
} from './olx-visual-budget-policy.mjs';

const image = (name) => `https://img.olx.pt/${name}.jpg`;

function detail({ title, description, price = 50, images = [image('a')], status = 'not-configured' }) {
  const listingEvidence = createOlxListingEvidence({ title, description, price, images });
  listingEvidence.visualEvidenceStatus = status;
  return { title, description, price, images, listingEvidence };
}

const entries = [
  { id: 'single', title: 'Nintendo Switch OLED', firstDiscoveredAt: '2026-09-01T00:00:01Z', searchMatches: [{ label: 'Console Lead', query: 'nintendo switch consola' }] },
  { id: 'bundle', title: 'Lote GameCube', firstDiscoveredAt: '2026-09-01T00:00:02Z', searchMatches: [{ label: 'Bundle', query: 'lote gamecube' }] },
  { id: 'excluded', title: 'Jogos PS2', firstDiscoveredAt: '2026-09-01T00:00:03Z', searchMatches: [{ label: 'PS2', query: 'jogos ps2' }] }
];

const cache = { items: {
  single: detail({ title: 'Nintendo Switch OLED', description: 'Consola em bom estado.', price: 180 }),
  bundle: detail({ title: 'Lote GameCube', description: 'Material das fotos. Lote com 6 jogos.', price: 55, images: [image('b1'), image('b2'), image('b3')] }),
  excluded: detail({ title: 'Jogos PS2', description: 'Inclui os jogos das fotos. Não inclui God of War.', price: 40, images: [image('e1'), image('e2')] })
} };

assert.ok(olxVisualEvidencePriority(entries[1], cache.items.bundle) > olxVisualEvidencePriority(entries[0], cache.items.single));
assert.ok(olxVisualEvidencePriority(entries[2], cache.items.excluded) > olxVisualEvidencePriority(entries[0], cache.items.single));
assert.deepEqual(rankOlxVisualEvidenceCandidates(entries, cache).map((candidate) => candidate.entry.id), ['bundle', 'excluded', 'single']);

let apiRequests = 0;
const calls = [];
const provider = {
  async analyze({ listingEvidence }) {
    calls.push(listingEvidence.advertisedTitle);
    apiRequests += 1;
    return [{
      type: 'game', label: listingEvidence.advertisedTitle, confidence: 0.95,
      sourceImageIndex: 0, count: null, excluded: false,
      blocksAutomatedValuation: false, reproRisk: false, fakeRisk: false, packagingOnly: false
    }];
  },
  stats() {
    return {
      apiRequests,
      maxListings: 2,
      primaryModel: 'gemini-3.7-flash',
      fallbackModel: 'gemini-3.5-flash-lite',
      activeModel: 'gemini-3.7-flash',
      primaryApiRequests: apiRequests,
      fallbackApiRequests: 0,
      transientRetries: 0,
      fallbackActive: false,
      circuitBreakerOpen: false
    };
  }
};

const run = await applyPrioritizedOlxVisualEvidence(entries, cache, provider);
assert.deepEqual(calls, ['Lote GameCube', 'Jogos PS2'], 'the scarce budget must go to the highest-value visual reviews first');
assert.equal(cache.items.excluded.listingEvidence.visualEvidenceStatus, 'completed');
assert.equal(cache.items.bundle.listingEvidence.visualEvidenceStatus, 'completed');
assert.equal(cache.items.single.listingEvidence.visualEvidenceStatus, 'deferred');
assert.match(cache.items.single.listingEvidence.visualEvidenceError, /budget exhausted/i);
assert.equal(run.attemptedListings, 2);
assert.equal(run.completedThisRun, 2);
assert.equal(run.deferredThisRun, 1);
assert.equal(run.provider.apiRequests, 2);
assert.equal(run.provider.maxListings, 2);
assert.deepEqual(run.statusCounts, { deferred: 1, completed: 2 });

// A wall-clock budget must bound the whole visual phase and cap images before the provider.
const wallEntries = [
  { id: 'wall-a', title: 'Lote GameCube', firstDiscoveredAt: '2026-09-01T00:00:01Z', searchMatches: [{ label: 'Bundle', query: 'lote gamecube' }] },
  { id: 'wall-b', title: 'Jogos PS2', firstDiscoveredAt: '2026-09-01T00:00:02Z', searchMatches: [{ label: 'PS2', query: 'jogos ps2' }] }
];
const manyImages = Array.from({ length: 9 }, (_, index) => image(`wall-${index}`));
const wallCache = { items: {
  'wall-a': detail({ title: 'Lote GameCube', description: 'Material das fotos. Lote.', images: manyImages }),
  'wall-b': detail({ title: 'Jogos PS2', description: 'Jogos das fotos.', images: manyImages })
} };
let wallNow = 0;
const selectedImageCounts = [];
const wallRun = await applyPrioritizedOlxVisualEvidence(wallEntries, wallCache, { stats: () => ({ apiRequests: 0, maxListings: 8 }) }, {
  phaseBudgetMs: 100,
  maxImagesPerListing: 3,
  nowClient: () => wallNow,
  analyzeClient: async (evidence, _provider, options) => {
    selectedImageCounts.push(options.images.length);
    wallNow = 120;
    return { ...evidence, visualEvidenceStatus: 'completed' };
  }
});
assert.deepEqual(selectedImageCounts, [3], 'only the capped image subset should reach visual analysis');
assert.equal(wallRun.attemptedListings, 1, 'phase deadline must stop starting lower-priority visual work');
assert.equal(wallRun.phaseBudgetExhausted, true);
assert.equal(wallCache.items['wall-b'].listingEvidence.visualEvidenceStatus, 'deferred');
assert.match(wallCache.items['wall-b'].listingEvidence.visualEvidenceError, /wall-clock budget exhausted/i);

// One slow listing must yield at its own deadline so the next ranked candidate can run.
const cappedEntries = [
  { id: 'capped-a', firstDiscoveredAt: '2026-09-01T00:00:01Z', searchMatches: [{ label: 'Bundle' }] },
  { id: 'capped-b', firstDiscoveredAt: '2026-09-01T00:00:02Z', searchMatches: [{ label: 'PS2' }] }
];
const cappedCache = { items: {
  'capped-a': detail({ title: 'Lote lento', description: 'Material das fotos. Lote com jogos.' }),
  'capped-b': detail({ title: 'Jogos seguintes', description: 'Jogos das fotos.' })
} };
let cappedRequests = 0;
const cappedProgress = [];
const cappedProvider = {
  async analyze({ listingEvidence, signal }) {
    cappedRequests += 1;
    if (listingEvidence.advertisedTitle === 'Lote lento') {
      await new Promise((resolve, reject) => {
        const slowCall = setTimeout(resolve, 180);
        signal.addEventListener('abort', () => {
          clearTimeout(slowCall);
          reject(signal.reason);
        }, { once: true });
      });
    }
    return [];
  },
  stats: () => ({ apiRequests: cappedRequests, maxListings: 8 })
};
const cappedRun = await applyPrioritizedOlxVisualEvidence(cappedEntries, cappedCache, cappedProvider, {
  phaseBudgetMs: 500,
  listingBudgetMs: 20,
  onProgress: (event) => cappedProgress.push(event)
});
assert.equal(cappedRequests, 2, 'the next high-priority candidate must run immediately after a listing timeout');
assert.equal(cappedCache.items['capped-a'].listingEvidence.visualEvidenceStatus, 'deferred');
assert.match(cappedCache.items['capped-a'].listingEvidence.visualEvidenceError, /per-listing wall-clock cap exceeded \(20 ms\)/i);
assert.equal(cappedCache.items['capped-b'].listingEvidence.visualEvidenceStatus, 'completed');
assert.equal(cappedRun.failedThisRun, 0);
assert.equal(cappedRun.deferredThisRun, 1);
assert.equal(cappedRun.phaseBudgetMs, 500);
assert.equal(cappedRun.listingBudgetMs, 20);
assert.equal(cappedProgress.find((event) => event.id === 'capped-a' && event.type === 'attempt').deadlineMs, 20);
assert.equal(cappedProgress.find((event) => event.id === 'capped-a' && event.type === 'result').outcome, 'listing-timeout-deferred');

console.log('OLX visual budget priority policy tests passed.');
