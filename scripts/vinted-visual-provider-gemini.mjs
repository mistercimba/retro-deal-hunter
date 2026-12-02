import { createResilientGeminiOlxVisualProvider } from './olx-visual-provider-gemini-resilient.mjs';

export function mappedVintedVisualEnv(env = process.env) {
  return {
    ...env,
    OLX_VISUAL_PRIMARY_MODEL: env.VINTED_VISUAL_PRIMARY_MODEL ?? env.OLX_VISUAL_PRIMARY_MODEL,
    OLX_VISUAL_FALLBACK_MODEL: env.VINTED_VISUAL_FALLBACK_MODEL ?? env.OLX_VISUAL_FALLBACK_MODEL,
    OLX_VISUAL_MAX_LISTINGS: env.VINTED_VISUAL_MAX_LISTINGS ?? env.OLX_VISUAL_MAX_LISTINGS,
    OLX_VISUAL_MAX_API_REQUESTS: env.VINTED_VISUAL_MAX_API_REQUESTS ?? env.OLX_VISUAL_MAX_API_REQUESTS ?? '6',
    OLX_VISUAL_CACHE_PATH: env.VINTED_VISUAL_CACHE_PATH ?? env.OLX_VISUAL_CACHE_PATH ?? 'data/vinted-visual-cache.json',
    OLX_VISUAL_TIMEOUT_MS: env.VINTED_VISUAL_TIMEOUT_MS ?? env.OLX_VISUAL_TIMEOUT_MS,
    OLX_VISUAL_IMAGE_TIMEOUT_MS: env.VINTED_VISUAL_IMAGE_TIMEOUT_MS ?? env.OLX_VISUAL_IMAGE_TIMEOUT_MS,
    OLX_VISUAL_MAX_INLINE_BYTES: env.VINTED_VISUAL_MAX_INLINE_BYTES ?? env.OLX_VISUAL_MAX_INLINE_BYTES,
    OLX_VISUAL_MIN_REQUEST_INTERVAL_MS: env.VINTED_VISUAL_MIN_REQUEST_INTERVAL_MS ?? env.OLX_VISUAL_MIN_REQUEST_INTERVAL_MS,
    OLX_VISUAL_MAX_TRANSIENT_RETRIES: env.VINTED_VISUAL_MAX_TRANSIENT_RETRIES ?? env.OLX_VISUAL_MAX_TRANSIENT_RETRIES,
    OLX_VISUAL_RETRY_BASE_MS: env.VINTED_VISUAL_RETRY_BASE_MS ?? env.OLX_VISUAL_RETRY_BASE_MS,
    OLX_VISUAL_THINKING_LEVEL: env.VINTED_VISUAL_THINKING_LEVEL ?? env.OLX_VISUAL_THINKING_LEVEL,
    OLX_VISUAL_FALLBACK_ON_429: env.VINTED_VISUAL_FALLBACK_ON_429 ?? env.OLX_VISUAL_FALLBACK_ON_429 ?? 'true'
  };
}

export function createVintedGeminiVisualProvider(options = {}) {
  const base = createResilientGeminiOlxVisualProvider({ ...options, env: mappedVintedVisualEnv(options.env ?? process.env) });
  return {
    ...base,
    name: 'gemini-vinted-visual-resilient'
  };
}

const visualProvider = createVintedGeminiVisualProvider();
export { visualProvider };
export default visualProvider;
