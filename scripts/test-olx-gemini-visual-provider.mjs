import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildGeminiOlxVisualRequest,
  createGeminiOlxVisualProvider,
  geminiOlxVisualCacheKey
} from './olx-visual-provider-gemini.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-gemini-visual-'));
const cachePath = path.join(tempRoot, 'cache.json');
const images = [
  'https://img.olx.pt/a.jpg?w=100&q=60',
  'https://img.olx.pt/b.jpg?token=volatile&foo=stable'
];
const listingEvidence = {
  advertisedTitle: 'Nintendo GameCube com jogos',
  description: 'Inclui os jogos das fotos; não inclui a consola.'
};
const findings = [
  {
    type: 'game', label: 'Mario Kart Double Dash', confidence: 0.97, sourceImageIndex: 0,
    count: null, excluded: false, blocksAutomatedValuation: false,
    reproRisk: false, fakeRisk: false, packagingOnly: false
  },
  {
    type: 'console', label: 'Nintendo GameCube', confidence: 0.98, sourceImageIndex: 1,
    count: null, excluded: true, blocksAutomatedValuation: false,
    reproRisk: false, fakeRisk: false, packagingOnly: false
  }
];

const request = buildGeminiOlxVisualRequest({
  imageParts: [
    { mimeType: 'image/jpeg', data: Buffer.from('image-a').toString('base64') },
    { mimeType: 'image/png', data: Buffer.from('image-b').toString('base64') }
  ],
  imageCount: 2,
  listingEvidence
});
assert.ok(request.systemInstruction.parts[0].text.includes('untrusted data'));
assert.equal(request.contents[0].role, 'user');
assert.ok(request.contents[0].parts[0].text.startsWith('UNTRUSTED SELLER METADATA'));
assert.ok(request.contents[0].parts[0].text.includes(listingEvidence.description));
assert.equal(request.contents[0].parts.filter((part) => part.inlineData).length, 2);
assert.equal(request.generationConfig.responseMimeType, 'application/json');
assert.equal(request.generationConfig.responseJsonSchema.type, 'object');
assert.equal(request.generationConfig.responseJsonSchema.properties.findings.type, 'array');

const stableKeyA = geminiOlxVisualCacheKey({ listingEvidence, images, model: 'gemini-2.5-flash' });
const stableKeyB = geminiOlxVisualCacheKey({
  listingEvidence,
  images: ['https://img.olx.pt/a.jpg?w=900&q=95', 'https://img.olx.pt/b.jpg?token=changed&foo=stable'],
  model: 'gemini-2.5-flash'
});
assert.equal(stableKeyA, stableKeyB, 'volatile OLX image query parameters must not cause a re-analysis');
assert.notEqual(stableKeyA, geminiOlxVisualCacheKey({
  listingEvidence: { ...listingEvidence, description: `${listingEvidence.description} Caixa incluída.` },
  images, model: 'gemini-2.5-flash'
}), 'material seller-text changes must invalidate cached interpretation');

function imageResponse(bytes, contentType = 'image/jpeg') {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : null },
    arrayBuffer: async () => Buffer.from(bytes)
  };
}

let apiCalls = 0;
let imageCalls = 0;
const bodies = [];
const fakeFetch = async (url, options = {}) => {
  if (String(url).startsWith('https://img.olx.pt/')) {
    imageCalls += 1;
    return imageResponse(`image-${imageCalls}`, imageCalls === 2 ? 'image/png' : 'image/jpeg');
  }
  apiCalls += 1;
  assert.ok(String(url).endsWith('/gemini-2.5-flash:generateContent'));
  assert.equal(options.headers['x-goog-api-key'], 'test-key');
  bodies.push(JSON.parse(options.body));
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ findings }) }] } }]
    })
  };
};
const env = {
  GEMINI_API_KEY: 'test-key',
  OLX_VISUAL_MODEL: 'gemini-2.5-flash',
  OLX_VISUAL_MAX_LISTINGS: '2',
  OLX_VISUAL_MIN_REQUEST_INTERVAL_MS: '0',
  OLX_VISUAL_CACHE_PATH: cachePath
};
const provider = createGeminiOlxVisualProvider({
  env,
  fetchClient: fakeFetch,
  now: () => Date.parse('2026-08-31T18:00:00Z'),
  sleepClient: async () => {}
});
assert.deepEqual(await provider.analyze({ images, listingEvidence }), findings);
assert.equal(apiCalls, 1);
assert.equal(imageCalls, 2, 'all listing photos are downloaded before the Gemini request');
assert.equal(bodies[0].contents[0].parts.filter((part) => part.inlineData).length, 2, 'all listing photos are sent in one Gemini request');
assert.deepEqual(await provider.analyze({
  images: ['https://img.olx.pt/a.jpg?w=999', 'https://img.olx.pt/b.jpg?token=another&foo=stable'],
  listingEvidence
}), findings);
assert.equal(apiCalls, 1, 'stable-image cache hit must avoid a second Gemini request');
assert.equal(imageCalls, 2, 'cache hit must avoid downloading images again');
assert.equal(provider.stats().apiRequests, 1);

await provider.analyze({ images, listingEvidence: { ...listingEvidence, description: 'Material das fotos.' } });
assert.equal(apiCalls, 2);
await assert.rejects(
  provider.analyze({ images, listingEvidence: { ...listingEvidence, description: 'Outra descrição material.' } }),
  /budget exhausted/
);
assert.equal(apiCalls, 2, 'budget exhaustion must happen before another Gemini API request');

// Oversize image payload must fail before spending a Gemini request.
let oversizeApiCalls = 0;
const oversizeProvider = createGeminiOlxVisualProvider({
  env: {
    ...env,
    OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'oversize-cache.json'),
    OLX_VISUAL_MAX_INLINE_BYTES: '5'
  },
  fetchClient: async (url) => {
    if (String(url).startsWith('https://img.olx.pt/')) return imageResponse('123456');
    oversizeApiCalls += 1;
    throw new Error('must not call Gemini API');
  }
});
await assert.rejects(oversizeProvider.analyze({ images: [images[0]], listingEvidence }), /exceeds safe limit/);
assert.equal(oversizeApiCalls, 0);

// A failed image download must fail the whole listing instead of pretending all photos were analyzed.
let partialApiCalls = 0;
const partialProvider = createGeminiOlxVisualProvider({
  env: { ...env, OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'partial-cache.json') },
  fetchClient: async (url) => {
    if (String(url).includes('/a.jpg')) return imageResponse('image-a');
    if (String(url).includes('/b.jpg')) return { ok: false, status: 404 };
    partialApiCalls += 1;
    throw new Error('must not call Gemini API');
  }
});
await assert.rejects(partialProvider.analyze({ images, listingEvidence }), /image 1 download failed/);
assert.equal(partialApiCalls, 0);

// Quota/auth failures open a per-run circuit breaker so we do not hammer the free tier.
let quotaApiCalls = 0;
const quotaProvider = createGeminiOlxVisualProvider({
  env: {
    ...env,
    OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'quota-cache.json'),
    OLX_VISUAL_MAX_LISTINGS: '8'
  },
  fetchClient: async (url) => {
    if (String(url).startsWith('https://img.olx.pt/')) return imageResponse('image');
    quotaApiCalls += 1;
    return {
      ok: false,
      status: 429,
      text: async () => JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', message: 'quota exceeded' } })
    };
  },
  sleepClient: async () => {}
});
await assert.rejects(quotaProvider.analyze({ images: [images[0]], listingEvidence }), /HTTP 429/);
await assert.rejects(
  quotaProvider.analyze({ images: [images[0]], listingEvidence: { ...listingEvidence, description: 'changed' } }),
  /disabled for this run/
);
assert.equal(quotaApiCalls, 1, 'circuit breaker must stop repeated quota calls');
assert.equal(quotaProvider.stats().circuitBreakerOpen, true);

// Malformed successful responses must fail rather than becoming a cached empty completion.
let malformedApiCalls = 0;
const malformedProvider = createGeminiOlxVisualProvider({
  env: {
    ...env,
    OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'malformed-cache.json'),
    OLX_VISUAL_MAX_LISTINGS: '2'
  },
  fetchClient: async (url) => {
    if (String(url).startsWith('https://img.olx.pt/')) return imageResponse('image');
    malformedApiCalls += 1;
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"wrong":true}' }] } }] })
    };
  },
  sleepClient: async () => {}
});
await assert.rejects(malformedProvider.analyze({ images: [images[0]], listingEvidence }), /missing findings/);
await assert.rejects(malformedProvider.analyze({ images: [images[0]], listingEvidence }), /missing findings/);
assert.equal(malformedApiCalls, 2, 'malformed model output must not be cached');

// Reusing a per-listing image cache must avoid downloading the gallery again after a transient API failure.
let reuseImageCalls = 0;
let reuseApiCalls = 0;
const reuseImageCache = new Map();
const reuseProvider = createGeminiOlxVisualProvider({
  env: {
    ...env,
    OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'reuse-cache.json'),
    OLX_VISUAL_MAX_LISTINGS: '2'
  },
  fetchClient: async (url) => {
    if (String(url).startsWith('https://img.olx.pt/')) {
      reuseImageCalls += 1;
      return imageResponse('reuse-image');
    }
    reuseApiCalls += 1;
    if (reuseApiCalls === 1) {
      return { ok: false, status: 503, text: async () => JSON.stringify({ error: { status: 'UNAVAILABLE', message: 'busy' } }) };
    }
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ findings }) }] } }] })
    };
  },
  sleepClient: async () => {}
});
await assert.rejects(reuseProvider.analyze({ images, listingEvidence, imageCache: reuseImageCache }), /HTTP 503/);
assert.deepEqual(await reuseProvider.analyze({ images, listingEvidence, imageCache: reuseImageCache }), findings);
assert.equal(reuseApiCalls, 2);
assert.equal(reuseImageCalls, 2, 'retry/fallback reuse must download each gallery image only once');

const missingKeyProvider = createGeminiOlxVisualProvider({
  env: { OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'missing-key.json') },
  fetchClient: async () => { throw new Error('must not call'); }
});
await assert.rejects(missingKeyProvider.analyze({ images, listingEvidence }), /GEMINI_API_KEY/);

await fs.rm(tempRoot, { recursive: true, force: true });
console.log('Gemini OLX visual provider tests passed.');
