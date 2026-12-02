import assert from 'node:assert/strict';
import { createResilientGeminiOlxVisualProvider } from './olx-visual-provider-gemini-resilient.mjs';
import { mappedVintedVisualEnv } from './vinted-visual-provider-gemini.mjs';

const PRIMARY = 'gemini-3.7-flash';
const FALLBACK = 'gemini-3.5-flash-lite';

assert.equal(
  mappedVintedVisualEnv({}).OLX_VISUAL_MAX_API_REQUESTS,
  '6',
  'Vinted should default to six Gemini API requests while keeping its listing cap separate.'
);
assert.equal(
  mappedVintedVisualEnv({ VINTED_VISUAL_MAX_API_REQUESTS: '5' }).OLX_VISUAL_MAX_API_REQUESTS,
  '5',
  'The Vinted Gemini API request cap must remain explicitly overridable.'
);

const defaultOlx = createResilientGeminiOlxVisualProvider({
  env: { OLX_VISUAL_MAX_LISTINGS: '4' },
  baseProviderFactory: ({ env }) => ({
    version: 'fake-v1',
    model: env.OLX_VISUAL_MODEL,
    async analyze() { return []; },
    stats() { return { apiRequests: 0, circuitBreakerOpen: false }; }
  })
});
assert.equal(defaultOlx.stats().maxListings, 4);
assert.equal(
  defaultOlx.stats().maxApiRequests,
  4,
  'Shared OLX behavior must stay unchanged when no separate API request cap is configured.'
);

const created = {};
const primary429 = new Error('Gemini visual provider HTTP 429: RESOURCE_EXHAUSTED: primary quota');
const fallback503 = new Error('Gemini visual provider HTTP 503: UNAVAILABLE: transient fallback load');
const sequences = {
  [PRIMARY]: [primary429],
  [FALLBACK]: [
    [{ type: 'game', label: 'listing-1' }],
    fallback503,
    [{ type: 'game', label: 'listing-2' }],
    [{ type: 'game', label: 'listing-3' }],
    [{ type: 'game', label: 'listing-4' }]
  ]
};

const provider = createResilientGeminiOlxVisualProvider({
  env: mappedVintedVisualEnv({
    VINTED_VISUAL_PRIMARY_MODEL: PRIMARY,
    VINTED_VISUAL_FALLBACK_MODEL: FALLBACK,
    VINTED_VISUAL_MAX_LISTINGS: '4',
    VINTED_VISUAL_MAX_API_REQUESTS: '6',
    VINTED_VISUAL_MAX_TRANSIENT_RETRIES: '1',
    VINTED_VISUAL_RETRY_BASE_MS: '1',
    VINTED_VISUAL_FALLBACK_ON_429: 'true'
  }),
  baseProviderFactory: ({ env, requestBudget }) => {
    const model = env.OLX_VISUAL_MODEL;
    let calls = 0;
    const fake = {
      version: 'fake-v1',
      model,
      async analyze() {
        if (!requestBudget.tryConsume()) {
          throw new Error(`OLX visual analysis shared budget exhausted (${requestBudget.limit} Gemini API requests per run)`);
        }
        const step = sequences[model][Math.min(calls, sequences[model].length - 1)];
        calls += 1;
        if (step instanceof Error) throw step;
        return step;
      },
      stats() {
        return { apiRequests: calls, circuitBreakerOpen: false };
      },
      calls: () => calls
    };
    created[model] = fake;
    return fake;
  },
  sleepClient: async () => {},
  random: () => 0
});

assert.deepEqual(await provider.analyze({ listing: 1 }), [{ type: 'game', label: 'listing-1' }]);
assert.deepEqual(await provider.analyze({ listing: 2 }), [{ type: 'game', label: 'listing-2' }]);
assert.deepEqual(await provider.analyze({ listing: 3 }), [{ type: 'game', label: 'listing-3' }]);
assert.deepEqual(await provider.analyze({ listing: 4 }), [{ type: 'game', label: 'listing-4' }]);

const stats = provider.stats();
assert.equal(created[PRIMARY].calls(), 1, 'The primary 429 should consume one request before fallback activation.');
assert.equal(created[FALLBACK].calls(), 5, 'Fallback should have enough headroom for one retry plus all four listings.');
assert.equal(stats.apiRequests, 6);
assert.equal(stats.maxListings, 4);
assert.equal(stats.maxApiRequests, 6);
assert.equal(stats.fallbackActive, true);
assert.equal(stats.activeModel, FALLBACK);
assert.equal(stats.transientRetries, 1);
assert.equal(stats.circuitBreakerOpen, false);

console.log('Vinted Gemini request-headroom regression passed.');
