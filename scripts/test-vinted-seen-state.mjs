import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { atomicWriteJson } from './atomic-write.mjs';
import { isVintedListingNew, mergeVintedSeenIds, normalizeVintedSeenIds } from './vinted-seen-state.mjs';

assert.deepEqual(normalizeVintedSeenIds(['1', 2, '1', null, '']), ['1', '2']);
assert.deepEqual(normalizeVintedSeenIds({ ids: ['3', '4', '3'] }), ['3', '4']);

const historical = Array.from({ length: 10_005 }, (_, index) => String(index + 1));
const oldestId = historical[0];
const nextId = '10006';
const merged = mergeVintedSeenIds(historical, [nextId]);
assert.equal(merged.length, 10_006, 'Seen retention must not silently evict IDs at the old 10k boundary.');
assert.equal(merged[0], oldestId, 'The oldest retained ID must survive normal persistence.');
assert.equal(isVintedListingNew(merged, oldestId), false, 'A retained historical listing must not become new again.');
assert.equal(isVintedListingNew(merged, 'brand-new-id'), true, 'A genuinely unseen listing must still be classified as new.');

const currentSeenSet = new Set(merged);
const rediscovered = [{ id: oldestId }, { id: 'brand-new-id' }].filter((item) => !currentSeenSet.has(item.id));
assert.deepEqual(rediscovered.map((item) => item.id), ['brand-new-id'], 'Only genuinely unseen listings may enter the new/Fresh path.');

const duplicateMerge = mergeVintedSeenIds(['A', 'A'], ['A', 'B', 'B']);
assert.deepEqual(duplicateMerge, ['A', 'B'], 'Duplicate IDs must not grow durable seen state.');

const suppressed = mergeVintedSeenIds(historical, [nextId], [oldestId, nextId]);
assert.equal(suppressed.includes(oldestId), false, 'Explicitly suppressed historical IDs must remain prunable.');
assert.equal(suppressed.includes(nextId), false, 'Encountered suppressed IDs must not be reintroduced by retention merging.');
assert.equal(isVintedListingNew(suppressed, oldestId), true, 'Removing suppression later can allow a deliberately pruned listing to surface as new.');

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'vinted-seen-f5-'));
try {
  const persistedPath = path.join(tempDir, 'seen.json');
  await atomicWriteJson(persistedPath, merged);
  const reloaded = normalizeVintedSeenIds(JSON.parse(await fs.readFile(persistedPath, 'utf8')));
  assert.deepEqual(reloaded, merged, 'Atomic persistence/reload must preserve the full durable seen set.');
  assert.equal(isVintedListingNew(reloaded, oldestId), false, 'Old IDs must remain seen after persistence/reload.');
  assert.equal(isVintedListingNew(reloaded, 'brand-new-id'), true, 'New IDs must remain distinguishable after reload.');

  const collectorSource = await fs.readFile(new URL('./search-vinted.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(collectorSource, /\.slice\(\s*-10_?000\s*\)/, 'Collector must not reintroduce the old arbitrary 10k retention cap.');
  assert.match(collectorSource, /new Set\(normalizeVintedSeenIds\(previousSeen\)\)/, 'Collector must normalize current and legacy seen-state shapes before dedupe.');

  const currentPath = path.resolve('data/seen.json');
  const currentStart = performance.now();
  const currentRaw = await fs.readFile(currentPath, 'utf8');
  const currentParsed = JSON.parse(currentRaw);
  const currentIds = normalizeVintedSeenIds(currentParsed);
  const currentLoadMs = performance.now() - currentStart;

  const fixtureCount = Math.max(100_000, currentIds.length * 4);
  const largeFixture = Array.from({ length: fixtureCount }, (_, index) => `fixture-${index + 1}`);
  const largePath = path.join(tempDir, 'large-seen.json');
  const mergeStart = performance.now();
  const largeMerged = mergeVintedSeenIds(largeFixture, ['fixture-new', 'fixture-new']);
  const mergeMs = performance.now() - mergeStart;
  const writeStart = performance.now();
  await atomicWriteJson(largePath, largeMerged);
  const writeMs = performance.now() - writeStart;
  const readStart = performance.now();
  const largeRaw = await fs.readFile(largePath, 'utf8');
  const largeReloaded = normalizeVintedSeenIds(JSON.parse(largeRaw));
  const readMs = performance.now() - readStart;

  assert.equal(largeReloaded.length, fixtureCount + 1, 'Large durable state must survive update/write/reload without truncation.');
  assert.equal(largeReloaded[0], 'fixture-1', 'Large fixture must retain its oldest ID.');
  assert.equal(largeReloaded.at(-1), 'fixture-new', 'Large fixture must persist a genuinely new ID once.');

  console.log('F5 seen-state benchmark:', JSON.stringify({
    currentSeenCount: currentIds.length,
    currentBytes: Buffer.byteLength(currentRaw),
    currentLoadMs: Number(currentLoadMs.toFixed(2)),
    fixtureSeenCount: largeReloaded.length,
    fixtureBytes: Buffer.byteLength(largeRaw),
    mergeMs: Number(mergeMs.toFixed(2)),
    writeMs: Number(writeMs.toFixed(2)),
    readParseNormalizeMs: Number(readMs.toFixed(2))
  }));
} finally {
  await fs.rm(tempDir, { recursive: true, force: true });
}

console.log('Vinted seen-state retention regression tests passed.');
