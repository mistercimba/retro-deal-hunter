import { classifyOlxHttpPhase, createPhaseSpanRecorder, formatOlxPhaseTiming } from './olx-phase-timing.mjs';
import { olxPlaywrightEdgeFetchResponse } from './olx-playwright-fetch.mjs';

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = 500;
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const phaseTimingEnabled = process.env.OLX_PHASE_TIMING === '1';
const phaseTiming = phaseTimingEnabled ? createPhaseSpanRecorder() : null;

if (phaseTiming) {
  process.once('beforeExit', () => {
    for (const phase of ['search', 'detail']) {
      const timing = phaseTiming.snapshot(phase);
      if (!timing?.calls) continue;
      console.log(formatOlxPhaseTiming(phase, {
        wallMs: Math.round(timing.wallMs),
        requestMs: Math.round(timing.requestMs),
        calls: timing.calls,
        completed: timing.completed,
        maxConcurrent: timing.maxConcurrent
      }));
    }
  });
}

function positiveNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : fallback;
}

function positiveInteger(value, fallback) {
  const number = Math.trunc(Number(value));
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

function configuredFetchImpl(options = {}) {
  if (options.fetchImpl) return options.fetchImpl;
  if (process.env.OLX_FETCH_TRANSPORT === 'edge-playwright-headful') return olxPlaywrightEdgeFetchResponse;
  return fetch;
}

export function isRetryableOlxStatus(status) {
  return RETRYABLE_STATUS.has(Number(status));
}

export async function fetchOlxText(url, options = {}) {
  const fetchImpl = configuredFetchImpl(options);
  const sleepImpl = options.sleepImpl ?? defaultSleep;
  const timeoutMs = positiveNumber(options.timeoutMs ?? process.env.OLX_FETCH_TIMEOUT_MS, DEFAULT_TIMEOUT_MS);
  const maxAttempts = positiveInteger(options.maxAttempts ?? process.env.OLX_FETCH_MAX_ATTEMPTS, DEFAULT_MAX_ATTEMPTS);
  const backoffMs = positiveNumber(options.backoffMs ?? process.env.OLX_FETCH_BACKOFF_MS, DEFAULT_BACKOFF_MS);
  const requestOptions = options.requestOptions ?? {};
  const beforeAttempt = options.beforeAttempt;
  let lastError = null;
  const timingPhase = classifyOlxHttpPhase(url);
  const finishTiming = timingPhase && phaseTiming ? phaseTiming.start(timingPhase) : null;

  try {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const attemptGate = beforeAttempt ? await beforeAttempt({ url, attempt }) : true;
      if (attemptGate === false) {
        const error = new Error(`OLX HTTP attempt budget exhausted for ${url}`);
        error.code = 'OLX_ATTEMPT_BUDGET_EXHAUSTED';
        error.retryable = true;
        throw error;
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(new Error(`OLX request timed out after ${timeoutMs} ms`)), timeoutMs);

      try {
        const response = await fetchImpl(url, {
          ...requestOptions,
          signal: controller.signal
        });

        if (response.ok) return await response.text();

        const error = new Error(`${response.status} ${response.statusText || 'HTTP error'} for ${url}`);
        error.status = Number(response.status);
        error.retryable = isRetryableOlxStatus(response.status);
        lastError = error;

        if (!error.retryable || attempt >= maxAttempts) throw error;
      } catch (error) {
        const normalized = error instanceof Error ? error : new Error(String(error));
        if (controller.signal.aborted && !normalized.code) normalized.code = 'OLX_FETCH_TIMEOUT';
        normalized.retryable = normalized.retryable ?? true;
        lastError = normalized;

        if (normalized.retryable === false || attempt >= maxAttempts) throw normalized;
      } finally {
        clearTimeout(timeout);
      }

      await sleepImpl(backoffMs * (2 ** (attempt - 1)));
    }

    throw lastError ?? new Error(`OLX request failed for ${url}`);
  } finally {
    finishTiming?.();
  }
}
