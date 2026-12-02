import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyPrioritizedOlxVisualEvidence } from './olx-visual-budget-policy.mjs';
import { createGeminiOlxVisualProvider, geminiOlxVisualCacheKey } from './olx-visual-provider-gemini.mjs';
import { createResilientGeminiOlxVisualProvider } from './olx-visual-provider-gemini-resilient.mjs';
import { safeVisualComponentsForBundle } from './olx-listing-evidence.mjs';
import { mergeVisualBundleComponents, parseBundleDescription, bundleLookupTargets } from './bundle-parser.mjs';

const fixture = JSON.parse(await readFile(new URL('../test/fixtures/olx-visual-cache-budget-loss.json', import.meta.url), 'utf8'));
let transportCalls = 0;
let writes = 0;
let reads = 0;
const baseProviderFactory = ({ env, requestBudget, cacheState }) => createGeminiOlxVisualProvider({
  env, requestBudget, cacheState,
  fetchClient: async () => { transportCalls += 1; throw new Error('unexpected transport'); },
  fsClient: {
    readFile: async () => { reads += 1; return JSON.stringify(fixture.cache); },
    mkdir: async () => { writes += 1; },
    writeFile: async () => { writes += 1; },
    rename: async () => { writes += 1; }
  }
});
const provider = createResilientGeminiOlxVisualProvider({
  env: { OLX_VISUAL_MAX_LISTINGS: '0', OLX_VISUAL_MAX_API_REQUESTS: '0' },
  baseProviderFactory,
  sleepClient: async () => { throw new Error('unexpected retry'); }
});

function targets(detail) {
  const parsed = parseBundleDescription({ title: detail.title, description: detail.description, effectiveListingPrice: detail.price, marketplace: 'olx' });
  return bundleLookupTargets(mergeVisualBundleComponents(parsed, safeVisualComponentsForBundle(detail.listingEvidence), detail.price), detail.listingEvidence.advertisedPlatform);
}

assert.equal(targets(fixture.detail).length, 0, 'published deferred observation lost both visual targets');
const original = structuredClone(fixture);
const cache = { items: { fixture: structuredClone(fixture.detail) } };
const result = await applyPrioritizedOlxVisualEvidence([{ id: 'fixture' }], cache, provider);
assert.equal(cache.items.fixture.listingEvidence.visualEvidenceStatus, 'completed');
assert.equal(targets(cache.items.fixture).length, 2, 'exact persisted fallback result restores the two real components');
assert.equal(result.cacheHitsThisRun, 1);
assert.equal(result.attemptedListings, 0);
assert.equal(result.provider.apiRequests, 0);
assert.equal(result.provider.fallbackActivations, 0);
assert.deepEqual(fixture, original, 'fixture inputs are not mutated');

const evidence = fixture.detail.listingEvidence;
const args = { listingEvidence: evidence, images: evidence.images.slice(0, 6) };
assert.deepEqual(await provider.analyze(args), Object.values(fixture.cache.entries)[0].findings, 'direct resilient calls also reuse fallback cache before live work');
for (const changed of [
  { ...args, images: [...args.images.slice(0, -1), 'https://example.invalid/different-photo'] },
  { ...args, images: [...args.images].reverse() },
  { ...args, listingEvidence: { ...evidence, advertisedTitle: `${evidence.advertisedTitle} changed` } },
  { ...args, listingEvidence: { ...evidence, description: `${evidence.description} changed` } },
  { ...args, listingEvidence: { ...evidence, advertisedPlatform: 'PS2' } }
]) {
  assert.equal(await provider.getCachedFindings(changed), null, 'changed cache context cannot borrow previous findings');
  const changedCache = { items: { fixture: { ...fixture.detail, listingEvidence: { ...changed.listingEvidence, images: changed.images } } } };
  const deferred = await applyPrioritizedOlxVisualEvidence([{ id: 'fixture' }], changedCache, provider);
  assert.equal(changedCache.items.fixture.listingEvidence.visualEvidenceStatus, 'deferred');
  assert.equal(deferred.cacheHitsThisRun, 0);
  assert.equal(deferred.attemptedListings, 0);
}
const differentModel = baseProviderFactory({ env: { OLX_VISUAL_MODEL: 'different-model', OLX_VISUAL_MAX_LISTINGS: '0' } });
assert.equal(reads, 1, 'primary and fallback cache probes share one cache object');
assert.equal(await differentModel.getCachedFindings(args), null, 'model remains part of the strict cache key');

const cachedOnly = {
  getCachedFindings: (args) => provider.getCachedFindings(args),
  stats: () => ({ apiRequests: 0, maxListings: 0, circuitBreakerOpen: true }),
  analyze: async () => { throw new Error('live provider must remain blocked'); }
};
const blockedCache = { items: { fixture: structuredClone(fixture.detail) } };
let tick = 0;
const blocked = await applyPrioritizedOlxVisualEvidence([{ id: 'fixture' }], blockedCache, cachedOnly, { nowClient: () => tick++ * 200_000 });
assert.equal(blocked.cacheHitsThisRun, 1, 'exact cache result remains readable with elapsed phase and open circuit');
assert.equal(blocked.attemptedListings, 0);
assert.equal(targets(blockedCache.items.fixture).length, 2);

// Persisted empty findings are a completed negative, not a miss or a live request.
const key = geminiOlxVisualCacheKey({ ...args, model: 'gemini-3.7-flash' });
const negative = createGeminiOlxVisualProvider({ env: { OLX_VISUAL_MAX_LISTINGS: '0' }, fsClient: { readFile: async () => JSON.stringify({ version: 1, entries: { [key]: { findings: [] } } }) }, fetchClient: async () => { throw new Error('unexpected transport'); } });
assert.deepEqual(await negative.getCachedFindings(args), []);
assert.deepEqual(await negative.analyze(args), []);
assert.equal(transportCalls, 0, 'cache recovery and exhausted-budget misses cannot download images or send API requests');
assert.equal(writes, 0, 'cache-only recovery does not write or refresh cache timestamps');
console.log('OLX exact-context visual cache recovery under exhausted budget passed.');

// Real JSON parser/read failures must stay local to one listing. Exercise all
// live-work gates and an available-budget control, followed by a healthy row.
for (const failure of ['malformed-json', 'rejected-read']) {
  for (const gate of ['api-budget', 'phase-budget', 'circuit', 'available']) {
    let failureReads = 0;
    let liveCalls = 0;
    const brokenProvider = createGeminiOlxVisualProvider({
      env: { GEMINI_API_KEY: 'synthetic-test-key' },
      fsClient: {
        readFile: async () => {
          failureReads += 1;
          if (failure === 'malformed-json') return '{invalid json';
          throw Object.assign(new Error('synthetic cache read rejected'), { code: 'EACCES' });
        }
      },
      fetchClient: async () => { liveCalls += 1; throw new Error('unexpected transport'); }
    });
    const existing = structuredClone(evidence);
    existing.advertisedTitle = 'synthetic failing cache context';
    existing.visualEvidence = structuredClone(Object.values(fixture.cache.entries)[0].findings);
    const beforeEvidence = structuredClone(existing);
    const rows = { items: {
      a: { ...fixture.detail, listingEvidence: existing },
      z: structuredClone(fixture.detail)
    } };
    const probes = [];
    const isolatedProvider = {
      getCachedFindings: async (input) => {
        probes.push(input.listingEvidence.advertisedTitle);
        return input.listingEvidence.advertisedTitle === existing.advertisedTitle
          ? brokenProvider.getCachedFindings(input) : provider.getCachedFindings(input);
      },
      stats: () => ({ apiRequests: 0, maxListings: gate === 'api-budget' ? 0 : 8, circuitBreakerOpen: gate === 'circuit' }),
      analyze: async () => { liveCalls += 1; throw new Error('cache failure cannot become live work'); }
    };
    let clock = 0;
    const summary = await applyPrioritizedOlxVisualEvidence([{ id: 'a' }, { id: 'z' }], rows, isolatedProvider, {
      nowClient: () => gate === 'phase-budget' ? clock++ * 200_000 : 0
    });
    assert.deepEqual(probes, [existing.advertisedTitle, evidence.advertisedTitle], 'later listing is still processed');
    assert.equal(summary.cacheReadFailuresThisRun, 1);
    assert.equal(summary.cacheHitsThisRun, 1, 'later valid cache remains usable');
    assert.equal(rows.items.z.listingEvidence.visualEvidenceStatus, 'completed');
    assert.equal(rows.items.a.listingEvidence.visualEvidenceStatus, gate === 'available' ? 'failed' : 'deferred');
    const { visualEvidenceStatus, visualEvidenceError, ...remaining } = rows.items.a.listingEvidence;
    const { visualEvidenceStatus: priorStatus, visualEvidenceError: priorError, ...priorRemaining } = beforeEvidence;
    assert.deepEqual(remaining, priorRemaining, 'all existing evidence survives cache read failure');
    if (gate === 'available') assert.match(visualEvidenceError, failure === 'malformed-json' ? /JSON/i : /cache read rejected/);
    else assert.match(visualEvidenceError, gate === 'api-budget' ? /API request budget/ : gate === 'phase-budget' ? /wall-clock budget/ : /unavailable/);
    assert.equal(summary.failedThisRun, gate === 'available' ? 1 : 0);
    assert.equal(summary.deferredThisRun, gate === 'available' ? 0 : 1);
    assert.equal(summary.attemptedListings, 0);
    assert.equal(summary.imagesSelected, 0);
    assert.equal(failureReads, 1, 'failed probe is not retried as live analysis');
    assert.equal(liveCalls, 0, 'no image download or provider transport after cache failure');
  }
}
console.log('OLX malformed/rejected cache isolation and unchanged live-work gates passed.');
