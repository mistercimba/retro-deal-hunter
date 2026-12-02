import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson } from './atomic-write.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

export const RETENTION_POLICIES = Object.freeze({
  cex: Object.freeze({ path: 'data/cex-cache.json', maxAgeMs: 7 * DAY_MS, label: 'CeX marketplace query cache' }),
  olxDetails: Object.freeze({ path: 'data/olx-detail-cache.json', maxAgeMs: 30 * DAY_MS, label: 'OLX detail cache' }),
  pricecharting: Object.freeze({ path: 'data/cex-value-cache.json', maxAgeMs: 180 * DAY_MS, label: 'PriceCharting value cache' })
});

const MODE_POLICIES = Object.freeze({
  cex: Object.freeze(['cex']),
  olx: Object.freeze(['olxDetails', 'cex']),
  scout: Object.freeze(['pricecharting']),
  all: Object.freeze(['cex', 'olxDetails', 'pricecharting'])
});

export function retentionPoliciesForMode(mode) {
  const names = MODE_POLICIES[String(mode ?? '').toLowerCase()];
  if (!names) throw new Error(`Unknown retention mode: ${mode}. Expected one of ${Object.keys(MODE_POLICIES).join(', ')}.`);
  return names.map((name) => ({ name, ...RETENTION_POLICIES[name] }));
}

export function pruneTimestampedItems(items, { now = Date.now(), maxAgeMs } = {}) {
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) throw new Error('maxAgeMs must be a positive number.');
  const source = items && typeof items === 'object' && !Array.isArray(items) ? items : {};
  const kept = {};
  const removed = [];

  for (const [key, entry] of Object.entries(source)) {
    const fetchedAt = Date.parse(entry?.fetchedAt ?? '');
    // Unknown/legacy timestamps are preserved rather than deleted speculatively.
    if (!Number.isFinite(fetchedAt)) {
      kept[key] = entry;
      continue;
    }
    const age = now - fetchedAt;
    if (age >= 0 && age > maxAgeMs) removed.push(key);
    else kept[key] = entry;
  }

  return { items: kept, removed };
}

export function pruneCachePayload(payload, options = {}) {
  const safePayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const result = pruneTimestampedItems(safePayload.items, options);
  return {
    payload: { ...safePayload, items: result.items },
    removed: result.removed,
    changed: result.removed.length > 0
  };
}

async function readJson(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

export async function pruneOperationalState({ mode, root = process.cwd(), now = Date.now(), writeOptions } = {}) {
  const results = [];
  for (const policy of retentionPoliciesForMode(mode)) {
    const file = path.resolve(root, policy.path);
    const existing = await readJson(file);
    if (existing == null) {
      results.push({ ...policy, removed: 0, changed: false, missing: true });
      continue;
    }

    const pruned = pruneCachePayload(existing, { now, maxAgeMs: policy.maxAgeMs });
    if (pruned.changed) {
      await atomicWriteJson(file, pruned.payload, writeOptions);
    }
    results.push({ ...policy, removed: pruned.removed.length, changed: pruned.changed, missing: false });
  }
  return results;
}

async function main() {
  const mode = process.argv[2] ?? 'all';
  const results = await pruneOperationalState({ mode });
  for (const result of results) {
    if (result.missing) console.log(`${result.label}: file absent, nothing to prune.`);
    else console.log(`${result.label}: removed ${result.removed} expired entr${result.removed === 1 ? 'y' : 'ies'}.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
