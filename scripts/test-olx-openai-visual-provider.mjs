import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  buildOpenAiOlxVisualRequest,
  createOpenAiOlxVisualProvider,
  openAiOlxVisualCacheKey
} from './olx-visual-provider-openai.mjs';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-openai-visual-'));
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

const request = buildOpenAiOlxVisualRequest({ images, listingEvidence, model: 'gpt-5.6-luna', detail: 'high' });
assert.equal(request.model, 'gpt-5.6-luna');
assert.equal(request.store, false);
assert.equal(request.text.format.type, 'json_schema');
assert.equal(request.text.format.strict, true);
assert.equal(request.input[0].role, 'developer');
assert.ok(request.input[0].content[0].text.includes('untrusted data'));
assert.equal(request.input[1].role, 'user');
assert.ok(request.input[1].content[0].text.startsWith('UNTRUSTED SELLER METADATA'));
assert.ok(request.input[1].content[0].text.includes(listingEvidence.description));
assert.equal(request.input[1].content.filter((part) => part.type === 'input_image').length, 2);
assert.deepEqual(request.input[1].content.filter((part) => part.type === 'input_image').map((part) => part.image_url), images);

const stableKeyA = openAiOlxVisualCacheKey({ listingEvidence, images, model: 'gpt-5.6-luna', detail: 'high' });
const stableKeyB = openAiOlxVisualCacheKey({
  listingEvidence,
  images: ['https://img.olx.pt/a.jpg?w=900&q=95', 'https://img.olx.pt/b.jpg?token=changed&foo=stable'],
  model: 'gpt-5.6-luna', detail: 'high'
});
assert.equal(stableKeyA, stableKeyB, 'volatile OLX image query parameters must not cause a paid re-analysis');
assert.notEqual(stableKeyA, openAiOlxVisualCacheKey({
  listingEvidence: { ...listingEvidence, description: `${listingEvidence.description} Caixa incluída.` },
  images, model: 'gpt-5.6-luna', detail: 'high'
}), 'material seller-text changes must invalidate cached interpretation');

let calls = 0;
const bodies = [];
const fakeFetch = async (_url, options) => {
  calls += 1;
  bodies.push(JSON.parse(options.body));
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ findings }) }] }]
    })
  };
};
const env = {
  OPENAI_API_KEY: 'test-key',
  OLX_VISUAL_MODEL: 'gpt-5.6-luna',
  OLX_VISUAL_IMAGE_DETAIL: 'high',
  OLX_VISUAL_MAX_LISTINGS: '2',
  OLX_VISUAL_CACHE_PATH: cachePath
};
const provider = createOpenAiOlxVisualProvider({ env, fetchClient: fakeFetch, now: () => Date.parse('2026-08-31T18:00:00Z') });
assert.deepEqual(await provider.analyze({ images, listingEvidence }), findings);
assert.equal(calls, 1);
assert.equal(bodies[0].input[1].content.filter((part) => part.type === 'input_image').length, 2, 'all listing photos are sent in one request');
assert.deepEqual(await provider.analyze({
  images: ['https://img.olx.pt/a.jpg?w=999', 'https://img.olx.pt/b.jpg?token=another&foo=stable'],
  listingEvidence
}), findings);
assert.equal(calls, 1, 'stable-image cache hit must avoid a second paid request');
assert.equal(provider.stats().paidRequests, 1);

await provider.analyze({ images, listingEvidence: { ...listingEvidence, description: 'Material das fotos.' } });
assert.equal(calls, 2);
await assert.rejects(
  provider.analyze({ images, listingEvidence: { ...listingEvidence, description: 'Outra descrição material.' } }),
  /budget exhausted/
);
assert.equal(calls, 2, 'budget exhaustion must happen before another API request');

// Failed API responses are not cached and can be retried in the same run.
let retryCalls = 0;
const retryProvider = createOpenAiOlxVisualProvider({
  env: { ...env, OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'retry-cache.json'), OLX_VISUAL_MAX_LISTINGS: '3' },
  fetchClient: async () => {
    retryCalls += 1;
    if (retryCalls === 1) return { ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'temporary limit' } }) };
    return { ok: true, status: 200, text: async () => JSON.stringify({ output_text: JSON.stringify({ findings }) }) };
  }
});
await assert.rejects(retryProvider.analyze({ images, listingEvidence }), /HTTP 429: temporary limit/);
assert.deepEqual(await retryProvider.analyze({ images, listingEvidence }), findings);
assert.equal(retryCalls, 2);

// Malformed successful responses must fail rather than becoming a cached empty completion.
let malformedCalls = 0;
const malformedProvider = createOpenAiOlxVisualProvider({
  env: { ...env, OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'malformed-cache.json'), OLX_VISUAL_MAX_LISTINGS: '2' },
  fetchClient: async () => {
    malformedCalls += 1;
    return { ok: true, status: 200, text: async () => JSON.stringify({ output_text: '{"wrong":true}' }) };
  }
});
await assert.rejects(malformedProvider.analyze({ images, listingEvidence }), /missing findings/);
await assert.rejects(malformedProvider.analyze({ images, listingEvidence }), /missing findings/);
assert.equal(malformedCalls, 2, 'malformed model output must not be cached');

const missingKeyProvider = createOpenAiOlxVisualProvider({
  env: { OLX_VISUAL_CACHE_PATH: path.join(tempRoot, 'missing-key.json') },
  fetchClient: async () => { throw new Error('must not call'); }
});
await assert.rejects(missingKeyProvider.analyze({ images, listingEvidence }), /OPENAI_API_KEY/);

await fs.rm(tempRoot, { recursive: true, force: true });
console.log('OpenAI OLX visual provider tests passed.');
