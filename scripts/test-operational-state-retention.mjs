import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  RETENTION_POLICIES,
  pruneCachePayload,
  pruneTimestampedItems,
  retentionPoliciesForMode,
  pruneOperationalState
} from './prune-operational-state.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const now = Date.parse('2026-08-23T10:00:00Z');
const timestamp = (daysAgo) => new Date(now - daysAgo * DAY_MS).toISOString();

const pruned = pruneTimestampedItems({
  fresh: { fetchedAt: timestamp(1), value: 1 },
  boundary: { fetchedAt: timestamp(7), value: 2 },
  expired: { fetchedAt: timestamp(8), value: 3 },
  future: { fetchedAt: new Date(now + DAY_MS).toISOString(), value: 4 },
  legacy: { value: 5 }
}, { now, maxAgeMs: 7 * DAY_MS });

assert.deepEqual(Object.keys(pruned.items), ['fresh', 'boundary', 'future', 'legacy']);
assert.deepEqual(pruned.removed, ['expired']);
assert.equal(pruned.items.legacy.value, 5, 'Entries without a trustworthy timestamp must be preserved conservatively.');

const payload = pruneCachePayload({
  version: 2,
  fx: { rate: 0.85 },
  metadata: { keep: true },
  items: {
    current: { fetchedAt: timestamp(2), result: { title: 'Zelda' } },
    retired: { fetchedAt: timestamp(200), result: { title: 'Old game' } }
  }
}, { now, maxAgeMs: 180 * DAY_MS });
assert.equal(payload.changed, true);
assert.deepEqual(payload.removed, ['retired']);
assert.equal(payload.payload.version, 2);
assert.deepEqual(payload.payload.fx, { rate: 0.85 });
assert.deepEqual(payload.payload.metadata, { keep: true });
assert.ok(payload.payload.items.current);
assert.equal(payload.payload.items.retired, undefined);

assert.equal(RETENTION_POLICIES.cex.maxAgeMs, 7 * DAY_MS);
assert.equal(RETENTION_POLICIES.olxDetails.maxAgeMs, 30 * DAY_MS);
assert.equal(RETENTION_POLICIES.pricecharting.maxAgeMs, 180 * DAY_MS);
assert.deepEqual(retentionPoliciesForMode('cex').map((x) => x.name), ['cex']);
assert.deepEqual(retentionPoliciesForMode('olx').map((x) => x.name), ['olxDetails', 'cex']);
assert.deepEqual(retentionPoliciesForMode('scout').map((x) => x.name), ['pricecharting']);
assert.deepEqual(retentionPoliciesForMode('all').map((x) => x.name), ['cex', 'olxDetails', 'pricecharting']);
assert.throws(() => retentionPoliciesForMode('nope'), /Unknown retention mode/);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'operational-retention-test-'));
try {
  const cachePath = path.join(root, 'data', 'cex-cache.json');
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  const originalCache = {
    version: 3,
    items: {
      expired: { fetchedAt: timestamp(20), value: 'old' },
      current: { fetchedAt: timestamp(1), value: 'current' }
    }
  };
  await fs.writeFile(cachePath, `${JSON.stringify(originalCache, null, 2)}\n`);
  await assert.rejects(pruneOperationalState({
    mode: 'cex',
    root,
    now,
    writeOptions: { beforeRename() { throw new Error('injected cache interruption'); } }
  }), /injected cache interruption/);
  assert.deepEqual(
    JSON.parse(await fs.readFile(cachePath, 'utf8')),
    originalCache,
    'Interrupted operational cache replacement must preserve its prior valid payload.'
  );
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Operational state retention regressions passed.');
