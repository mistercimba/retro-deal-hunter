import assert from 'node:assert/strict';
import { createResilientGeminiOlxVisualProvider } from './olx-visual-provider-gemini-resilient.mjs';

const PRIMARY = 'gemini-3.7-flash';
const FALLBACK = 'gemini-3.5-flash-lite';
const created = {};
const seenImageCaches = [];

function timeoutError() {
  const error = new Error('The operation was aborted due to timeout');
  error.name = 'TimeoutError';
  return error;
}

const factory = ({ env, requestBudget }) => {
  const model = env.OLX_VISUAL_MODEL;
  const sequence = model === PRIMARY
    ? [timeoutError(), timeoutError()]
    : [[{ type: 'game', label: 'The Legend of Zelda' }]];
  let calls = 0;
  const provider = {
    version: 'fake-v1',
    model,
    async analyze(args = {}) {
      seenImageCaches.push(args.imageCache);
      if (!requestBudget.tryConsume()) throw new Error('shared budget exhausted');
      const step = sequence[Math.min(calls, sequence.length - 1)];
      calls += 1;
      if (step instanceof Error) throw step;
      return step;
    },
    stats() { return { apiRequests: calls, circuitBreakerOpen: false }; },
    calls() { return calls; }
  };
  created[model] = provider;
  return provider;
};

const provider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '3',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '1',
    OLX_VISUAL_RETRY_BASE_MS: '1'
  },
  baseProviderFactory: factory,
  sleepClient: async () => {},
  random: () => 0
});

assert.deepEqual(await provider.analyze({}), [{ type: 'game', label: 'The Legend of Zelda' }]);
assert.equal(created[PRIMARY].calls(), 2, 'network timeout should receive the normal bounded retry');
assert.equal(created[FALLBACK].calls(), 1, 'persistent network timeout should fall back to Flash-Lite');
assert.equal(provider.stats().primaryTransientRetries, 1);
assert.equal(provider.stats().fallbackActive, true);
assert.equal(provider.stats().activeModel, FALLBACK);
assert.equal(provider.stats().apiRequests, 3, 'timeouts and fallback must share the same request budget');
assert.ok(seenImageCaches[0] instanceof Map, 'one per-listing image cache should be created by the resilient wrapper');
assert.ok(seenImageCaches.every((cache) => cache === seenImageCaches[0]), 'primary retries and fallback must reuse the same downloaded-image cache');

console.log('Gemini timeout fallback regression passed.');
