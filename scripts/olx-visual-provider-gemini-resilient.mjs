import { createGeminiOlxVisualProvider } from './olx-visual-provider-gemini.mjs';

export const GEMINI_RESILIENT_PROVIDER_VERSION = 'gemini-olx-resilient-v2';
const DEFAULT_PRIMARY_MODEL = 'gemini-3.7-flash';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_MAX_TRANSIENT_RETRIES = 2;
const DEFAULT_RETRY_BASE_MS = 1500;
const DEFAULT_MAX_LISTINGS = 8;

function nonNegativeInt(value, fallback) {
  if (value === '' || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function enabledFlag(value, fallback = false) {
  if (value === '' || value === null || value === undefined) return fallback;
  return /^(?:1|true|yes|on)$/i.test(String(value).trim());
}

function sleep(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function deadlineError(cause) {
  return new Error('OLX visual phase deadline exceeded', cause ? { cause } : undefined);
}

async function sleepBeforeRetry(ms, signal, sleepClient) {
  if (signal?.aborted) throw deadlineError(signal.reason);
  if (!(ms > 0)) return;
  let abortListener;
  const aborted = new Promise((_, reject) => {
    abortListener = () => reject(deadlineError(signal?.reason));
    signal?.addEventListener('abort', abortListener, { once: true });
  });
  try {
    await Promise.race([sleepClient(ms, { signal }), aborted]);
  } finally {
    signal?.removeEventListener('abort', abortListener);
  }
  if (signal?.aborted) throw deadlineError(signal.reason);
}

function transientGeminiFailure(error) {
  const message = String(error?.message ?? error ?? '');
  const name = String(error?.name ?? '');
  return /Gemini visual provider HTTP (?:408|500|502|503|504):/i.test(message)
    || /^(?:TimeoutError|AbortError)$/i.test(name)
    || /operation was aborted due to timeout|request timed out/i.test(message);
}

function modelUnavailableFailure(error) {
  return /Gemini visual provider HTTP 404:/i.test(String(error?.message ?? error ?? ''));
}

function quotaGeminiFailure(error) {
  return /Gemini visual provider HTTP 429:/i.test(String(error?.message ?? error ?? ''));
}

function runBlockingGeminiFailure(error) {
  return /(?:Gemini OLX visual provider disabled for this run|Gemini visual provider HTTP (?:401|403|429):)/i
    .test(String(error?.message ?? error ?? ''));
}

function failureReason(error) {
  return String(error?.message ?? error ?? 'Gemini visual provider failure').slice(0, 500);
}

export function createResilientGeminiOlxVisualProvider({
  env = process.env,
  primaryProvider = null,
  fallbackProvider = null,
  baseProviderFactory = createGeminiOlxVisualProvider,
  sleepClient = sleep,
  random = Math.random
} = {}) {
  const primaryModel = String(env.OLX_VISUAL_PRIMARY_MODEL ?? env.OLX_VISUAL_MODEL ?? '').trim() || DEFAULT_PRIMARY_MODEL;
  const fallbackModel = String(env.OLX_VISUAL_FALLBACK_MODEL ?? '').trim() || DEFAULT_FALLBACK_MODEL;
  const maxTransientRetries = nonNegativeInt(env.OLX_VISUAL_MAX_TRANSIENT_RETRIES, DEFAULT_MAX_TRANSIENT_RETRIES);
  const retryBaseMs = positiveInt(env.OLX_VISUAL_RETRY_BASE_MS, DEFAULT_RETRY_BASE_MS);
  const maxListings = nonNegativeInt(env.OLX_VISUAL_MAX_LISTINGS, DEFAULT_MAX_LISTINGS);
  const maxApiRequests = nonNegativeInt(env.OLX_VISUAL_MAX_API_REQUESTS, maxListings);
  const fallbackOn429 = enabledFlag(env.OLX_VISUAL_FALLBACK_ON_429, false);
  let sharedApiRequests = 0;
  const requestBudget = {
    limit: maxApiRequests,
    tryConsume() {
      if (sharedApiRequests >= maxApiRequests) return false;
      sharedApiRequests += 1;
      return true;
    }
  };

  const primaryEnv = { ...env, OLX_VISUAL_MODEL: primaryModel };
  const fallbackEnv = { ...env, OLX_VISUAL_MODEL: fallbackModel };
  const cacheState = {};
  const primary = primaryProvider ?? baseProviderFactory({ env: primaryEnv, requestBudget, cacheState });
  let fallback = fallbackProvider;
  const getFallback = () => {
    fallback ??= baseProviderFactory({ env: fallbackEnv, requestBudget, cacheState });
    return fallback;
  };

  let primaryTransientRetries = 0;
  let fallbackTransientRetries = 0;
  let fallbackActivations = 0;
  let fallbackActive = false;
  let circuitBreakerReason = '';

  const analyzeWithRetries = async (provider, args, lane) => {
    let lastError = null;
    for (let attempt = 0; attempt <= maxTransientRetries; attempt += 1) {
      if (args?.signal?.aborted) throw deadlineError(args.signal.reason);
      try {
        return await provider.analyze(args);
      } catch (error) {
        if (args?.signal?.aborted) throw deadlineError(error);
        lastError = error;
        if (!transientGeminiFailure(error)) throw error;
        if (attempt >= maxTransientRetries) throw error;

        if (lane === 'primary') primaryTransientRetries += 1;
        else fallbackTransientRetries += 1;
        const exponential = retryBaseMs * (2 ** attempt);
        const jitter = Math.floor(Math.max(0, Number(random()) || 0) * Math.min(1000, retryBaseMs));
        await sleepBeforeRetry(exponential + jitter, args?.signal, sleepClient);
      }
    }
    throw lastError ?? new Error('Gemini visual provider retry loop failed unexpectedly');
  };

  const activateFallback = () => {
    if (!fallbackActive) {
      fallbackActive = true;
      fallbackActivations += 1;
    }
    return getFallback();
  };

  const analyzeFallback = async (args) => {
    const provider = activateFallback();
    try {
      return await analyzeWithRetries(provider, args, 'fallback');
    } catch (error) {
      if (transientGeminiFailure(error) || modelUnavailableFailure(error) || runBlockingGeminiFailure(error)) {
        circuitBreakerReason = failureReason(error);
      }
      throw error;
    }
  };

  // Exact-context cache reads consume neither transport nor fallback activation.
  const getCachedFindings = async (args) => {
    const first = fallbackActive ? getFallback() : primary;
    if (typeof first.getCachedFindings === 'function') {
      const findings = await first.getCachedFindings(args);
      if (Array.isArray(findings)) return findings;
    }
    // Providers without the cache-only capability retain lazy fallback setup.
    const second = fallbackActive ? primary
      : typeof primary.getCachedFindings === 'function' ? getFallback() : fallback;
    if (typeof second?.getCachedFindings === 'function') {
      const findings = await second.getCachedFindings(args);
      if (Array.isArray(findings)) return findings;
    }
    return null;
  };

  return {
    name: 'gemini-olx-visual-resilient',
    version: `${GEMINI_RESILIENT_PROVIDER_VERSION}+${primary.version ?? 'base'}`,
    model: primaryModel,
    getCachedFindings,
    async analyze(args = {}) {
      const callArgs = { ...args, imageCache: args.imageCache instanceof Map ? args.imageCache : new Map() };
      const cached = await getCachedFindings(callArgs);
      if (cached !== null) return cached;
      if (circuitBreakerReason) {
        throw new Error(`Gemini OLX visual provider disabled for this run after fallback failure: ${circuitBreakerReason}`);
      }
      if (fallbackActive) return analyzeFallback(callArgs);

      try {
        return await analyzeWithRetries(primary, callArgs, 'primary');
      } catch (error) {
        if (callArgs.signal?.aborted) throw deadlineError(error);
        if (quotaGeminiFailure(error) && fallbackOn429) {
          return analyzeFallback(callArgs);
        }
        if (runBlockingGeminiFailure(error)) {
          circuitBreakerReason = failureReason(error);
          throw error;
        }
        if (transientGeminiFailure(error) || modelUnavailableFailure(error)) {
          return analyzeFallback(callArgs);
        }
        throw error;
      }
    },
    stats() {
      const primaryStats = typeof primary.stats === 'function' ? primary.stats() : {};
      const fallbackStats = fallback && typeof fallback.stats === 'function' ? fallback.stats() : {};
      const activeStats = fallbackActive ? fallbackStats : primaryStats;
      return {
        ...primaryStats,
        apiRequests: sharedApiRequests,
        maxListings,
        maxApiRequests,
        primaryModel,
        fallbackModel,
        activeModel: fallbackActive ? fallbackModel : primaryModel,
        primaryApiRequests: Number(primaryStats.apiRequests ?? 0),
        fallbackApiRequests: Number(fallbackStats.apiRequests ?? 0),
        primaryTransientRetries,
        fallbackTransientRetries,
        transientRetries: primaryTransientRetries + fallbackTransientRetries,
        maxTransientRetries,
        retryBaseMs,
        fallbackOn429,
        fallbackActive,
        fallbackActivations,
        primaryCircuitBreakerOpen: Boolean(primaryStats.circuitBreakerOpen),
        fallbackCircuitBreakerOpen: Boolean(fallbackStats.circuitBreakerOpen),
        circuitBreakerOpen: Boolean(activeStats.circuitBreakerOpen) || Boolean(circuitBreakerReason),
        circuitBreakerReason: circuitBreakerReason || null,
        resilienceCircuitBreakerOpen: Boolean(circuitBreakerReason),
        resilienceCircuitBreakerReason: circuitBreakerReason || null
      };
    }
  };
}

const visualProvider = createResilientGeminiOlxVisualProvider();
export { visualProvider };
export default visualProvider;
