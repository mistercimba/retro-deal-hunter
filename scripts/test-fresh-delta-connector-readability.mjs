import assert from 'node:assert/strict';
import { buildFreshDelta, serializeFreshDelta } from './fresh-delta.mjs';

const OLD_AT = '2026-09-16T08:00:00.000Z';
const NOW = '2026-09-17T10:00:00.000Z';

function item(source, id, lastSeenAt = NOW) {
  return {
    key: `${source}:${id}`,
    source,
    listingId: String(id),
    title: `Fresh connector regression item ${id} with a deliberately descriptive but normal title`,
    price: 19.99,
    currency: 'EUR',
    platform: id % 2 ? 'PS2' : 'GameCube',
    url: `https://example.test/${source}/${id}`,
    firstSeenAt: lastSeenAt,
    lastSeenAt,
    category: id % 3 ? 'Console Lead' : 'Bundle',
    priority: 100 + (id % 40),
    confidence: 'high',
    detailStatus: 'pending',
    evaluationConfidence: 'limited',
    evidenceVersion: 2,
    evidence: 'title-platform',
    isBundle: id % 3 === 0,
    localMatch: {
      title: `Irrelevant retained valuation ${id}`,
      normalizedTitle: `irrelevant retained valuation ${id}`,
      pricechartingUrl: `https://www.pricecharting.com/game/example/${id}`
    },
    localCurrency: 'USD',
    localLoose: 10,
    localCib: 20,
    localNew: 30,
    localFxUsdEur: 0.86,
    localFxSource: 'example',
    localFxFetchedAt: NOW,
    localLooseEur: 8.6,
    localCibEur: 17.2,
    localNewEur: 25.8,
    description: 'x'.repeat(5000)
  };
}

function feed(items, observedThisRun, addedThisRun, generatedAt) {
  return {
    version: 2,
    meta: {
      generatedAt,
      itemCount: items.length,
      observedThisRun,
      addedThisRun
    },
    items
  };
}

const previous = feed([], 0, 0, OLD_AT);
const currentItems = Array.from({ length: 250 }, (_, index) => item('vinted', index + 1));
const current = feed(currentItems, currentItems.length, currentItems.length, NOW);
const delta = buildFreshDelta(previous, current, {
  source: 'vinted',
  provenance: {
    workflow: 'Connector Readability Regression',
    runId: '123',
    runAttempt: '1',
    githubSha: 'abc',
    publishBasisSha: 'abc'
  }
});

assert.equal(delta.meta.itemCount, 250);
assert.equal(delta.meta.itemProjection, 'alert-v1');
assert.equal(delta.meta.serialization, 'one-item-per-line');
assert.ok(delta.items.every((entry) => !Object.hasOwn(entry, 'localMatch')),
  'retained local valuation detail must stay out of the low-latency consumer projection');
assert.ok(delta.items.every((entry) => !Object.hasOwn(entry, 'localLooseEur')));
assert.ok(delta.items.every((entry) => !Object.hasOwn(entry, 'firstSeenAt') && !Object.hasOwn(entry, 'lastSeenAt')),
  'per-item timestamps are redundant with a successful new-additions-only publication');
assert.ok(delta.items.every((entry) => !Object.hasOwn(entry, 'description')),
  'arbitrary retained-feed fields must not inflate the connector-facing delta');

const serialized = serializeFreshDelta(delta);
assert.deepEqual(JSON.parse(serialized), delta, 'line-oriented serialization must remain ordinary valid JSON');
const lines = serialized.split('\n');
assert.equal(lines.filter((line) => line.includes('"changeType":"new"')).length, 250,
  'each projected item must occupy exactly one connector-pageable line');

const chunkSize = 50;
let maxChunkBytes = 0;
for (let index = 0; index < lines.length; index += chunkSize) {
  const bytes = Buffer.byteLength(lines.slice(index, index + chunkSize).join('\n'), 'utf8');
  maxChunkBytes = Math.max(maxChunkBytes, bytes);
}
assert.ok(maxChunkBytes < 32 * 1024,
  `50-line connector chunks must remain comfortably bounded; got ${maxChunkBytes} bytes`);

console.log(`Fresh delta connector readability regression passed; max 50-line chunk ${maxChunkBytes} bytes.`);
