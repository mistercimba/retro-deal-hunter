import assert from 'node:assert/strict';
import { buildGeminiOlxVisualRequest } from './olx-visual-provider-gemini.mjs';
import { createResilientGeminiOlxVisualProvider } from './olx-visual-provider-gemini-resilient.mjs';
import { mappedVintedVisualEnv } from './vinted-visual-provider-gemini.mjs';

const PRIMARY = 'gemini-3.7-flash';
const FALLBACK = 'gemini-3.5-flash-lite';
const transient503 = () => new Error('Gemini visual provider HTTP 503: UNAVAILABLE: model high demand');

const gemini37Request = buildGeminiOlxVisualRequest({
  imageParts: [{ mimeType: 'image/jpeg', data: Buffer.from('image').toString('base64') }],
  imageCount: 1,
  listingEvidence: { advertisedTitle: 'GameCube lot', description: 'Jogos das fotos.' },
  model: PRIMARY,
  thinkingLevel: 'low'
});
assert.equal(gemini37Request.generationConfig.temperature, undefined, 'Gemini 3.7 request must not send deprecated temperature');
assert.equal(gemini37Request.generationConfig.topP, undefined);
assert.equal(gemini37Request.generationConfig.topK, undefined);
assert.deepEqual(gemini37Request.generationConfig.thinkingConfig, { thinkingLevel: 'low' });
assert.equal(gemini37Request.generationConfig.responseMimeType, 'application/json');
assert.equal(gemini37Request.generationConfig.responseJsonSchema.type, 'object');

const fallbackRequest = buildGeminiOlxVisualRequest({
  imageParts: [{ mimeType: 'image/jpeg', data: Buffer.from('image').toString('base64') }],
  imageCount: 1,
  listingEvidence: {},
  model: FALLBACK,
  thinkingLevel: 'low'
});
assert.deepEqual(fallbackRequest.generationConfig.thinkingConfig, { thinkingLevel: 'low' });

assert.equal(mappedVintedVisualEnv({}).OLX_VISUAL_FALLBACK_ON_429, 'true', 'Vinted opts into a one-time model fallback for primary 429s.');
assert.equal(mappedVintedVisualEnv({ VINTED_VISUAL_FALLBACK_ON_429: 'false' }).OLX_VISUAL_FALLBACK_ON_429, 'false', 'Vinted 429 fallback remains explicitly overridable.');

function fakeBase(sequence, { model = PRIMARY, requestBudget = null } = {}) {
  let calls = 0;
  return {
    name: 'fake-gemini',
    version: 'fake-v1',
    model,
    async analyze() {
      if (requestBudget && !requestBudget.tryConsume()) {
        throw new Error(`OLX visual analysis shared budget exhausted (${requestBudget.limit} Gemini API requests per run)`);
      }
      const step = sequence[Math.min(calls, sequence.length - 1)];
      calls += 1;
      if (step instanceof Error) throw step;
      return step;
    },
    stats() { return { apiRequests: calls, circuitBreakerOpen: false }; },
    calls: () => calls
  };
}

function factoryFromSequences(primarySequence, fallbackSequence, created = {}) {
  return ({ env, requestBudget }) => {
    const model = env.OLX_VISUAL_MODEL;
    const sequence = model === FALLBACK ? fallbackSequence : primarySequence;
    const provider = fakeBase(sequence, { model, requestBudget });
    created[model] = provider;
    return provider;
  };
}

// Transient primary failures recover in place before fallback is needed.
const recoverySleeps = [];
const recoveringCreated = {};
const recovering = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '2',
    OLX_VISUAL_RETRY_BASE_MS: '100'
  },
  baseProviderFactory: factoryFromSequences(
    [transient503(), transient503(), [{ type: 'game', label: 'Mario Kart' }]],
    [[{ type: 'game', label: 'must-not-run' }]],
    recoveringCreated
  ),
  sleepClient: async (ms) => recoverySleeps.push(ms),
  random: () => 0
});
assert.deepEqual(await recovering.analyze({}), [{ type: 'game', label: 'Mario Kart' }]);
assert.equal(recoveringCreated[PRIMARY].calls(), 3, 'primary 503 should retry before fallback');
assert.equal(recoveringCreated[FALLBACK], undefined, 'fallback should stay lazy when primary recovers');
assert.deepEqual(recoverySleeps, [100, 200]);
assert.equal(recovering.stats().primaryTransientRetries, 2);
assert.equal(recovering.stats().fallbackActive, false);
assert.equal(recovering.stats().apiRequests, 3);

// Persistent primary unavailability activates fallback for the same listing and the rest of the run.
const fallbackCreated = {};
const fallbackProvider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '2',
    OLX_VISUAL_RETRY_BASE_MS: '1'
  },
  baseProviderFactory: factoryFromSequences(
    [transient503(), transient503(), transient503(), [{ type: 'game', label: 'primary-must-stay-off' }]],
    [
      [{ type: 'game', label: 'Fallback Mario' }],
      [{ type: 'game', label: 'Fallback Zelda' }]
    ],
    fallbackCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
assert.deepEqual(await fallbackProvider.analyze({ listing: 1 }), [{ type: 'game', label: 'Fallback Mario' }]);
assert.equal(fallbackCreated[PRIMARY].calls(), 3);
assert.equal(fallbackCreated[FALLBACK].calls(), 1);
assert.equal(fallbackProvider.stats().fallbackActive, true);
assert.equal(fallbackProvider.stats().fallbackActivations, 1);
assert.equal(fallbackProvider.stats().activeModel, FALLBACK);
assert.equal(fallbackProvider.stats().apiRequests, 4);
assert.deepEqual(await fallbackProvider.analyze({ listing: 2 }), [{ type: 'game', label: 'Fallback Zelda' }]);
assert.equal(fallbackCreated[PRIMARY].calls(), 3, 'primary must remain disabled after fallback activation');
assert.equal(fallbackCreated[FALLBACK].calls(), 2);

// A missing/unavailable primary model falls back immediately instead of retrying a 404.
const unavailableCreated = {};
const unavailable = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '2'
  },
  baseProviderFactory: factoryFromSequences(
    [new Error('Gemini visual provider HTTP 404: NOT_FOUND: model unavailable')],
    [[{ type: 'game', label: 'Fallback works' }]],
    unavailableCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
assert.deepEqual(await unavailable.analyze({}), [{ type: 'game', label: 'Fallback works' }]);
assert.equal(unavailableCreated[PRIMARY].calls(), 1);
assert.equal(unavailableCreated[FALLBACK].calls(), 1);

// Persistent failure on both models opens the run circuit breaker.
const bothFailCreated = {};
const bothFail = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '2',
    OLX_VISUAL_RETRY_BASE_MS: '1'
  },
  baseProviderFactory: factoryFromSequences(
    [transient503(), transient503(), transient503()],
    [transient503(), transient503(), transient503()],
    bothFailCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
await assert.rejects(bothFail.analyze({}), /HTTP 503/);
assert.equal(bothFailCreated[PRIMARY].calls(), 3);
assert.equal(bothFailCreated[FALLBACK].calls(), 3);
assert.equal(bothFail.stats().circuitBreakerOpen, true);
assert.match(bothFail.stats().circuitBreakerReason, /HTTP 503/);
await assert.rejects(bothFail.analyze({}), /disabled for this run after fallback failure/);
assert.equal(bothFailCreated[PRIMARY].calls(), 3);
assert.equal(bothFailCreated[FALLBACK].calls(), 3, 'open circuit must stop further model calls');

// Listing-specific client errors do not retry, fall back, or poison the run.
const clientCreated = {};
const clientErrorProvider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '2'
  },
  baseProviderFactory: factoryFromSequences(
    [
      new Error('Gemini visual provider HTTP 400: INVALID_ARGUMENT: bad listing request'),
      [{ type: 'game', label: 'next listing still allowed' }]
    ],
    [[{ type: 'game', label: 'must-not-run' }]],
    clientCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
await assert.rejects(clientErrorProvider.analyze({}), /HTTP 400/);
assert.equal(clientCreated[PRIMARY].calls(), 1);
assert.equal(clientCreated[FALLBACK], undefined);
assert.deepEqual(await clientErrorProvider.analyze({}), [{ type: 'game', label: 'next listing still allowed' }]);
assert.equal(clientCreated[PRIMARY].calls(), 2);

// Auth/quota failures remain run-blocking by default, preserving the shared OLX behavior.
const quotaCreated = {};
const quotaProvider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8'
  },
  baseProviderFactory: factoryFromSequences(
    [new Error('Gemini visual provider HTTP 429: RESOURCE_EXHAUSTED: quota exceeded')],
    [[{ type: 'game', label: 'must-not-run' }]],
    quotaCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
await assert.rejects(quotaProvider.analyze({}), /429/);
assert.equal(quotaCreated[PRIMARY].calls(), 1);
assert.equal(quotaCreated[FALLBACK], undefined);
assert.equal(quotaProvider.stats().fallbackOn429, false);
assert.equal(quotaProvider.stats().circuitBreakerOpen, true);
assert.match(quotaProvider.stats().circuitBreakerReason, /429/);
await assert.rejects(quotaProvider.analyze({}), /disabled for this run after fallback failure/);

// Vinted can opt into trying the fallback model once when the primary hits a 429.
const quotaFallbackCreated = {};
const quotaFallbackProvider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_FALLBACK_ON_429: 'true'
  },
  baseProviderFactory: factoryFromSequences(
    [new Error('Gemini visual provider HTTP 429: RESOURCE_EXHAUSTED: primary model quota')],
    [[{ type: 'game', label: 'Fallback survives quota' }]],
    quotaFallbackCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
assert.deepEqual(await quotaFallbackProvider.analyze({}), [{ type: 'game', label: 'Fallback survives quota' }]);
assert.equal(quotaFallbackCreated[PRIMARY].calls(), 1);
assert.equal(quotaFallbackCreated[FALLBACK].calls(), 1);
assert.equal(quotaFallbackProvider.stats().fallbackOn429, true);
assert.equal(quotaFallbackProvider.stats().fallbackActive, true);
assert.equal(quotaFallbackProvider.stats().activeModel, FALLBACK);
assert.equal(quotaFallbackProvider.stats().circuitBreakerOpen, false, 'a healthy active fallback must keep the resilient provider open');
assert.equal(quotaFallbackProvider.stats().circuitBreakerReason, null);

// If both models return 429, persist the exact fallback reason and stop further calls.
const quotaBothCreated = {};
const quotaBothProvider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_FALLBACK_ON_429: 'true'
  },
  baseProviderFactory: factoryFromSequences(
    [new Error('Gemini visual provider HTTP 429: RESOURCE_EXHAUSTED: primary model quota')],
    [new Error('Gemini visual provider HTTP 429: RESOURCE_EXHAUSTED: fallback quota too')],
    quotaBothCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
await assert.rejects(quotaBothProvider.analyze({}), /fallback quota too/);
assert.equal(quotaBothCreated[PRIMARY].calls(), 1);
assert.equal(quotaBothCreated[FALLBACK].calls(), 1);
assert.equal(quotaBothProvider.stats().circuitBreakerOpen, true);
assert.match(quotaBothProvider.stats().circuitBreakerReason, /fallback quota too/);
assert.match(quotaBothProvider.stats().resilienceCircuitBreakerReason, /HTTP 429/);
await assert.rejects(quotaBothProvider.analyze({}), /disabled for this run after fallback failure/);
assert.equal(quotaBothCreated[PRIMARY].calls(), 1);
assert.equal(quotaBothCreated[FALLBACK].calls(), 1);

// 401/403 remain fail-closed even when quota fallback is enabled.
const authCreated = {};
const authProvider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_FALLBACK_ON_429: 'true'
  },
  baseProviderFactory: factoryFromSequences(
    [new Error('Gemini visual provider HTTP 403: PERMISSION_DENIED: invalid key permission')],
    [[{ type: 'game', label: 'must-not-run' }]],
    authCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
await assert.rejects(authProvider.analyze({}), /403/);
assert.equal(authCreated[PRIMARY].calls(), 1);
assert.equal(authCreated[FALLBACK], undefined, 'auth failures must never multiply through fallback');
assert.match(authProvider.stats().circuitBreakerReason, /403/);

// Primary retries plus fallback share one hard API-request budget.
const budgetCreated = {};
const budgeted = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '4',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '2',
    OLX_VISUAL_RETRY_BASE_MS: '1'
  },
  baseProviderFactory: factoryFromSequences(
    [transient503(), transient503(), transient503()],
    [
      [{ type: 'game', label: 'fourth request succeeds' }],
      [{ type: 'game', label: 'fifth request must not happen' }]
    ],
    budgetCreated
  ),
  sleepClient: async () => {},
  random: () => 0
});
assert.deepEqual(await budgeted.analyze({ listing: 1 }), [{ type: 'game', label: 'fourth request succeeds' }]);
assert.equal(budgeted.stats().apiRequests, 4);
await assert.rejects(budgeted.analyze({ listing: 2 }), /shared budget exhausted/);
assert.equal(budgetCreated[FALLBACK].calls(), 1, 'fallback must not make a fifth API request');
assert.equal(budgeted.stats().apiRequests, 4);

// Abort must interrupt backoff and prevent both another primary request and fallback.
let deadlinePrimaryCalls = 0;
let deadlineFallbackCalls = 0;
const deadlineProvider = createResilientGeminiOlxVisualProvider({
  env: {
    OLX_VISUAL_PRIMARY_MODEL: PRIMARY,
    OLX_VISUAL_FALLBACK_MODEL: FALLBACK,
    OLX_VISUAL_MAX_LISTINGS: '8',
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: '2',
    OLX_VISUAL_RETRY_BASE_MS: '1000'
  },
  primaryProvider: {
    version: 'fake-v1',
    async analyze() { deadlinePrimaryCalls += 1; throw transient503(); },
    stats: () => ({ apiRequests: deadlinePrimaryCalls })
  },
  fallbackProvider: {
    async analyze() { deadlineFallbackCalls += 1; return []; },
    stats: () => ({ apiRequests: deadlineFallbackCalls })
  },
  sleepClient: () => new Promise(() => {}),
  random: () => 0
});
const deadlineController = new AbortController();
const deadlineAnalysis = deadlineProvider.analyze({ signal: deadlineController.signal });
setTimeout(() => deadlineController.abort(), 10);
await assert.rejects(deadlineAnalysis, /phase deadline exceeded/i);
assert.equal(deadlinePrimaryCalls, 1, 'deadline must prevent a retry after interrupted backoff');
assert.equal(deadlineFallbackCalls, 0, 'deadline must prevent fallback activation');
assert.equal(deadlineProvider.stats().fallbackActive, false);

console.log('Gemini resilient OLX visual provider tests passed.');
