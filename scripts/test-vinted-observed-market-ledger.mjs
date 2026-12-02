import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteText } from './atomic-write.mjs';
import {
  buildVintedObservedMarketLedger,
  updateVintedObservedMarketLedger,
  VINTED_OBSERVED_LEDGER_POLICY,
  parseVintedObservedMarketLedger,
  serializeVintedObservedMarketLedger
} from './vinted-observed-market-ledger.mjs';

const NOW = Date.parse('2026-09-24T08:00:00.000Z');
const stamp = (ageMs = 0) => new Date(NOW - ageMs).toISOString();
const fixtureCandidate = (id, price, observedAt = stamp(), extra = {}) => ({
  id: String(id),
  title: 'Seller supplied title must not be copied',
  url: `https://www.vinted.pt/items/${id}-seller-title`,
  photoUrl: 'https://images.example/private-large-payload.webp',
  seller: { username: 'seller-name', feedbackCount: 20 },
  price: String(price),
  currency: 'EUR',
  condition: 'Very good',
  triage: { platform: 'Game Boy', category: 'gameboy' },
  ...extra
});

function previousEntry(id, lastSeenAt = stamp(), price = 20) {
  const firstSeenAt = stamp(VINTED_OBSERVED_LEDGER_POLICY.maxAgeMs - 1000);
  const point = { observedAt: firstSeenAt, amount: price, currency: 'EUR' };
  return {
    id: String(id), firstSeenAt, lastSeenAt,
    firstObservedAsk: { amount: price, currency: 'EUR' },
    lastObservedAsk: { amount: price, currency: 'EUR' },
    observedAsks: [point], platform: 'Game Boy', category: 'gameboy', condition: 'Very good',
    presence: 'observed_in_successful_snapshot'
  };
}

function emptyCandidates(generatedAt = stamp()) {
  return { meta: { generatedAt }, items: [] };
}

async function testPriceAndLifecycleEvidence() {
  const first = buildVintedObservedMarketLedger({
    candidates: { meta: { generatedAt: stamp() }, items: [fixtureCandidate('101', 25)] },
    now: NOW
  });
  assert.deepEqual(first.items['101'].firstObservedAsk, { amount: 25, currency: 'EUR' });
  assert.deepEqual(first.items['101'].lastObservedAsk, { amount: 25, currency: 'EUR' });
  assert.equal(first.items['101'].presence, 'observed_in_successful_snapshot');
  assert.equal(first.items['101'].platform, 'Game Boy');
  assert.equal(first.items['101'].category, 'gameboy');
  assert.equal(first.items['101'].condition, 'Very good');
  assert.equal(JSON.stringify(first).includes('seller supplied title'), false);
  assert.equal(JSON.stringify(first).includes('seller-name'), false);
  assert.equal(JSON.stringify(first).includes('vinted.pt/items'), false);
  assert.equal(JSON.stringify(first).includes('images.example'), false);

  const samePrice = buildVintedObservedMarketLedger({
    previous: first,
    candidates: { meta: { generatedAt: stamp(-60_000) }, items: [fixtureCandidate('101', 25)] },
    now: NOW
  });
  assert.equal(samePrice.items['101'].observedAsks.length, 1, 'unchanged asks do not add history points');
  assert.equal(samePrice.items['101'].lastSeenAt, stamp(-60_000));

  const changedPrice = buildVintedObservedMarketLedger({
    previous: samePrice,
    candidates: { meta: { generatedAt: stamp(-120_000) }, items: [fixtureCandidate('101', 19.5)] },
    now: NOW
  });
  assert.equal(changedPrice.items['101'].observedAsks.length, 2);
  assert.deepEqual(changedPrice.items['101'].lastObservedAsk, { amount: 19.5, currency: 'EUR' });
  assert.deepEqual(
    parseVintedObservedMarketLedger(serializeVintedObservedMarketLedger(changedPrice)).items['101'].observedAsks,
    changedPrice.items['101'].observedAsks,
    'multiple ask points survive compact JSONL serialization and reading'
  );

  const absent = buildVintedObservedMarketLedger({ previous: changedPrice, candidates: emptyCandidates(), now: NOW });
  assert.ok(absent.items['101'], 'absence from a later snapshot is not treated as sold or deleted');
  assert.equal(absent.items['101'].presence, 'observed_in_successful_snapshot');
}

async function testRetentionAndItemBound() {
  const old = previousEntry('1', stamp(VINTED_OBSERVED_LEDGER_POLICY.maxAgeMs + 1));
  const fresh = previousEntry('2', stamp(1_000));
  const expired = buildVintedObservedMarketLedger({
    previous: { version: 1, generatedAt: stamp(), items: { '1': old, '2': fresh } },
    candidates: emptyCandidates(), now: NOW
  });
  assert.equal(expired.items['1'], undefined, 'entries older than the 90-day retention are removed');
  assert.ok(expired.items['2']);

  const items = {};
  for (let i = 0; i < VINTED_OBSERVED_LEDGER_POLICY.maxItems + 12; i += 1) {
    items[String(i + 100)] = previousEntry(String(i + 100), stamp(i * 1000), 10 + i / 100);
  }
  const capped = buildVintedObservedMarketLedger({ previous: { version: 1, items }, candidates: emptyCandidates(), now: NOW });
  assert.equal(Object.keys(capped.items).length, VINTED_OBSERVED_LEDGER_POLICY.maxItems);
  assert.equal(Object.keys(capped.items)[0], String(100), 'newest records sort first; equal timestamps break by ID');

  const inputCapped = buildVintedObservedMarketLedger({
    candidates: {
      meta: { generatedAt: stamp() },
      items: [
        ...Array.from({ length: VINTED_OBSERVED_LEDGER_POLICY.maxInputItems }, (_, index) => fixtureCandidate(50_000 + index, 5)),
        ...Array.from({ length: 25 }, (_, index) => fixtureCandidate(10 + index, 5))
      ]
    },
    now: NOW
  });
  assert.ok(Object.keys(inputCapped.items).length <= VINTED_OBSERVED_LEDGER_POLICY.maxInputItems);
  assert.equal(inputCapped.items['10'], undefined, 'rows after the deterministic input cap are ignored');
}

async function testLargeJsonlRetentionAndRead() {
  const items = {};
  const recordCount = 50_000;
  for (let index = 0; index < recordCount; index += 1) {
    const id = String(1_000_000_000_000 + index);
    items[id] = previousEntry(id, stamp((index % 89) * 24 * 60 * 60 * 1000 + index), 12.34);
  }
  items['99999999999999'] = previousEntry('99999999999999', stamp(VINTED_OBSERVED_LEDGER_POLICY.maxAgeMs + 1));

  const ledger = buildVintedObservedMarketLedger({
    previous: { version: 1, generatedAt: stamp(), items },
    candidates: emptyCandidates(),
    now: NOW
  });
  assert.equal(Object.keys(ledger.items).length, recordCount, '50,000 in-window observations fit the configured bounds');
  assert.equal(ledger.items['99999999999999'], undefined, 'records older than the 90-day window are removed');

  const serialized = serializeVintedObservedMarketLedger(ledger);
  const lines = serialized.trimEnd().split('\n');
  assert.equal(lines.length, recordCount + 1, 'the metadata and each ledger record occupy one line');
  assert.ok(Buffer.byteLength(serialized, 'utf8') <= VINTED_OBSERVED_LEDGER_POLICY.maxFileBytes);
  for (const line of lines) assert.doesNotThrow(() => JSON.parse(line), 'each JSONL line is valid JSON');

  const restored = parseVintedObservedMarketLedger(serialized);
  assert.deepEqual(restored, ledger, 'JSONL reads back to the existing in-memory schema');
  const legacy = parseVintedObservedMarketLedger(JSON.stringify(ledger, null, 2) + '\n');
  assert.deepEqual(legacy, ledger, 'the existing JSON file format remains readable without migration');
}

async function testPricePointAndByteBounds() {
  const id = '500';
  let ledger = buildVintedObservedMarketLedger({
    candidates: { meta: { generatedAt: stamp() }, items: [fixtureCandidate(id, 100)] }, now: NOW
  });
  for (let i = 1; i < VINTED_OBSERVED_LEDGER_POLICY.maxPricePoints + 5; i += 1) {
    ledger = buildVintedObservedMarketLedger({
      previous: ledger,
      candidates: { meta: { generatedAt: stamp(-i * 60_000) }, items: [fixtureCandidate(id, 100 - i)] },
      now: NOW
    });
  }
  const points = ledger.items[id].observedAsks;
  assert.equal(points.length, VINTED_OBSERVED_LEDGER_POLICY.maxPricePoints);
  assert.equal(points[0].amount, 100, 'the first ask is retained');
  assert.equal(points.at(-1).amount, 100 - (VINTED_OBSERVED_LEDGER_POLICY.maxPricePoints + 4), 'the newest ask is retained');

  const bulkyItems = {};
  for (let i = 0; i < VINTED_OBSERVED_LEDGER_POLICY.maxItems; i += 1) {
    const idValue = String(1_000_000_000 + i);
    const row = previousEntry(idValue, stamp(i * 1000), 20);
    row.observedAsks = Array.from({ length: VINTED_OBSERVED_LEDGER_POLICY.maxPricePoints }, (_, point) => ({
      observedAt: stamp(point * 1000), amount: 20 - point / 10, currency: 'EUR'
    }));
    bulkyItems[idValue] = row;
  }
  const bounded = buildVintedObservedMarketLedger({
    previous: { version: 1, generatedAt: stamp(), items: bulkyItems }, candidates: emptyCandidates(), now: NOW
  });
  const serializedBytes = Buffer.byteLength(serializeVintedObservedMarketLedger(bounded), 'utf8');
  assert.ok(serializedBytes <= VINTED_OBSERVED_LEDGER_POLICY.maxFileBytes);
  assert.ok(Object.keys(bounded.items).length < VINTED_OBSERVED_LEDGER_POLICY.maxItems, 'byte cap drops oldest entries when count cap alone is insufficient');
  assert.ok(bounded.items['1000000000'], 'byte cap retains the newest record');
  assert.equal(
    bounded.items[String(1_000_000_000 + VINTED_OBSERVED_LEDGER_POLICY.maxItems - 1)],
    undefined,
    'byte cap evicts oldest records first'
  );
}

async function testShadowWriterIsolation() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vinted-observed-ledger-'));
  try {
    const dataDir = path.join(root, 'data');
    await fs.mkdir(dataDir, { recursive: true });
    const candidatesPath = path.join(dataDir, 'candidates.json');
    const reviewPath = path.join(dataDir, 'new-review.json');
    const seenPath = path.join(dataDir, 'seen.json');
    const ledgerPath = path.join(dataDir, 'vinted-observed-market-ledger.json');
    const candidatePayload = { meta: { generatedAt: stamp() }, items: [fixtureCandidate('777', 34)] };
    const decisionPayload = { selected: ['777'], ranking: [{ id: '777', score: 123, status: 'WATCH' }] };
    const seenPayload = ['777', '778'];
    await fs.writeFile(candidatesPath, JSON.stringify(candidatePayload));
    await fs.writeFile(reviewPath, JSON.stringify(decisionPayload));
    await fs.writeFile(seenPath, JSON.stringify(seenPayload));
    const before = await Promise.all([candidatesPath, reviewPath, seenPath].map((file) => fs.readFile(file, 'utf8')));
    const writes = [];
    const reads = [];
    const result = await updateVintedObservedMarketLedger({
      root,
      now: NOW,
      readJsonFile: async (file, options = {}) => {
        reads.push(file);
        try {
          const text = await fs.readFile(file, 'utf8');
          return options.ledger ? parseVintedObservedMarketLedger(text) : JSON.parse(text);
        } catch (error) {
          if (options.optional && error?.code === 'ENOENT') return null;
          throw error;
        }
      },
      writeText: async (file, text) => {
        writes.push(file);
        return atomicWriteText(file, text);
      }
    });
    const after = await Promise.all([candidatesPath, reviewPath, seenPath].map((file) => fs.readFile(file, 'utf8')));
    assert.deepEqual(after, before, 'candidate, decision and durable seen-state files remain byte-for-byte unchanged');
    assert.deepEqual(writes, [ledgerPath], 'the writer can only persist the dedicated shadow ledger');
    assert.deepEqual(reads.sort(), [candidatesPath, ledgerPath].sort(), 'the writer reads only the candidate snapshot and its own ledger');
    const writtenText = await fs.readFile(ledgerPath, 'utf8');
    const written = parseVintedObservedMarketLedger(writtenText);
    assert.deepEqual(Object.keys(written.items), ['777']);
    assert.ok(writtenText.split('\n').filter(Boolean).every((line) => {
      try { JSON.parse(line); return true; } catch { return false; }
    }), 'the compact file contains only valid JSON records, one per line');
    assert.equal(result.byteLength, Buffer.byteLength(writtenText));
    assert.ok(result.byteLength <= VINTED_OBSERVED_LEDGER_POLICY.maxFileBytes);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
}

async function testUnsupportedStateIsPreserved() {
  const writes = [];
  await assert.rejects(() => updateVintedObservedMarketLedger({
    root: '/unused',
    readJsonFile: async (file) => file.endsWith('candidates.json')
      ? { meta: { generatedAt: stamp() }, items: [] }
      : { version: 99, items: {} },
    writeJson: async (...args) => writes.push(args)
  }), /unsupported or invalid schema/);
  assert.equal(writes.length, 0, 'an unknown ledger schema is never overwritten');
}

async function main() {
  assert.equal(VINTED_OBSERVED_LEDGER_POLICY.maxItems, 55_000);
  assert.equal(VINTED_OBSERVED_LEDGER_POLICY.maxFileBytes, 32 * 1024 * 1024);
  await testPriceAndLifecycleEvidence();
  await testRetentionAndItemBound();
  await testPricePointAndByteBounds();
  await testLargeJsonlRetentionAndRead();
  await testShadowWriterIsolation();
  await testUnsupportedStateIsPreserved();
  console.log('Vinted observed-market shadow ledger regression tests passed.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
