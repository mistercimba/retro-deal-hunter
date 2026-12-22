// Bounded, rate-limit-aware transport for CeX catalog queries.
// The caller must keep the previous catalog whenever a category scan is incomplete.
const RETRYABLE_HTTP = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;
const MAX_RETRY_AFTER_MS = 120_000;
export const CEX_RATE_LIMITED = 'rate-limited';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function params(values) {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) p.set(key, String(value));
  return p.toString();
}

function retryAfterMs(header, now) {
  if (typeof header !== 'string' || !header.trim()) return null;
  const value = header.trim();
  if (/^\d+(?:\.\d+)?$/.test(value)) return Math.ceil(Number(value) * 1000);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now()) : null;
}

// A 429 that outlasts the retries carries a code, so the caller stops asking instead of
// repeating the refused request for every remaining category.
function httpError(message, status) {
  const error = new Error(message);
  if (status === 429) error.code = CEX_RATE_LIMITED;
  return error;
}

export async function queryCexSearch(values, {
  api, index, delayMs = 0,
  fetchImpl = fetch,
  sleepImpl = sleep,
  now = Date.now
} = {}) {
  if (!api || !index) throw new Error('CeX search API and index are required.');
  const body = JSON.stringify({ requests: [{ indexName: index, params: params(values) }] });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (delayMs > 0) await sleepImpl(delayMs);
    let response;
    let raw;
    try {
      response = await fetchImpl(api, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json; charset=UTF-8',
          'User-Agent': 'retro-value-scout/3.0'
        },
        body,
        signal: AbortSignal.timeout(25_000)
      });
      raw = await response.text();
    } catch (error) {
      if (attempt === MAX_ATTEMPTS) throw error;
      await sleepImpl(700 * 2 ** (attempt - 1));
      continue;
    }

    if (!response.ok) {
      const message = `CeX HTTP ${response.status}: ${raw.slice(0, 180)}`;
      if (!RETRYABLE_HTTP.has(response.status) || attempt === MAX_ATTEMPTS) {
        throw httpError(message, response.status);
      }
      const serverWait = retryAfterMs(response.headers?.get?.('retry-after'), now);
      if (serverWait !== null && serverWait > MAX_RETRY_AFTER_MS) {
        throw httpError(`${message} (Retry-After ${Math.ceil(serverWait / 1000)}s exceeds bounded retry window; keeping previous catalog)`, response.status);
      }
      const baseWait = (response.status === 429 ? 5000 : 1000) * 2 ** (attempt - 1);
      await sleepImpl(Math.max(baseWait, serverWait ?? 0));
      continue;
    }
    // Invalid JSON cannot certify a complete stock snapshot.
    return (raw ? JSON.parse(raw) : {})?.results?.[0] ?? {};
  }
  throw new Error('CeX query exhausted bounded retries.');
}
