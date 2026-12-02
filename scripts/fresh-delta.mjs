import path from 'node:path';
import { atomicWriteText } from './atomic-write.mjs';
import { FRESH_LISTINGS_VERSION, freshListingKey } from './fresh-listings.mjs';

export const FRESH_DELTA_VERSION = 1;
export const FRESH_DELTA_CHANGE_SEMANTICS = 'new-additions-only';
export const FRESH_DELTA_ITEM_PROJECTION = 'alert-v1';
export const FRESH_DELTA_SERIALIZATION = 'one-item-per-line';

const FRESH_DELTA_ITEM_FIELDS = [
  'key',
  'source',
  'listingId',
  'title',
  'price',
  'currency',
  'platform',
  'url',
  'category',
  'priority',
  'confidence',
  'detailStatus',
  'evaluationConfidence',
  'evidenceVersion',
  'evidence',
  'isBundle'
];

function text(value) {
  return String(value ?? '').trim();
}

function validIso(value) {
  const parsed = Date.parse(value ?? '');
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function nonNegativeInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

function sourceCounts(items) {
  const counts = { olx: 0, vinted: 0 };
  for (const item of items) {
    if (Object.prototype.hasOwnProperty.call(counts, item.source)) counts[item.source] += 1;
  }
  return counts;
}

function compactDeltaItem(item) {
  const compact = {};
  for (const key of FRESH_DELTA_ITEM_FIELDS) {
    const value = item?.[key];
    if (value !== null && value !== undefined) compact[key] = value;
  }
  compact.changeType = 'new';
  return compact;
}

function assertSupportedSource(source) {
  if (!['olx', 'vinted'].includes(source)) {
    throw new Error(`Unsupported Fresh delta source: ${source || '(missing)'}`);
  }
  return source;
}

export function freshDeltaPathForSource(source, { cwd = process.cwd() } = {}) {
  const normalized = assertSupportedSource(source);
  return path.resolve(cwd, 'data', `fresh-delta-${normalized}.json`);
}

export function freshProducerProvenance(env = process.env) {
  return {
    workflow: text(env.GITHUB_WORKFLOW) || null,
    runId: text(env.GITHUB_RUN_ID) || null,
    runAttempt: text(env.GITHUB_RUN_ATTEMPT) || null,
    githubSha: text(env.GITHUB_SHA) || null,
    publishBasisSha: text(env.PUBLISH_BASIS_SHA) || null
  };
}

function previousKeys(payload) {
  const keys = new Set();
  for (const item of Array.isArray(payload?.items) ? payload.items : []) {
    const key = freshListingKey(item?.source, item?.listingId ?? item?.id);
    if (key) keys.add(key);
  }
  return keys;
}

export function assertFreshFeedPublishComplete(previousPayload, payload, source = null) {
  if (!previousPayload || Array.isArray(previousPayload) || typeof previousPayload !== 'object') {
    throw new Error('Fresh delta requires the previously published retained feed.');
  }
  if (!Array.isArray(previousPayload?.items)) throw new Error('Previous Fresh retained-feed items must be an array.');

  const generatedAt = validIso(payload?.meta?.generatedAt);
  const observedThisRun = nonNegativeInteger(payload?.meta?.observedThisRun);
  const addedThisRun = nonNegativeInteger(payload?.meta?.addedThisRun);
  if (!generatedAt) throw new Error('Fresh delta requires a valid retained-feed generatedAt timestamp.');
  if (!Array.isArray(payload?.items)) throw new Error('Fresh delta requires retained-feed items to be an array.');
  if (observedThisRun === null || addedThisRun === null) {
    throw new Error('Fresh delta requires observedThisRun and addedThisRun counters from a completed Fresh publish.');
  }
  if (addedThisRun > observedThisRun) {
    throw new Error(`Fresh delta counters are inconsistent: addedThisRun=${addedThisRun} > observedThisRun=${observedThisRun}.`);
  }

  const current = [];
  const currentKeys = new Set();
  for (const item of payload.items) {
    if (source && item?.source !== source) continue;
    if (validIso(item?.lastSeenAt) !== generatedAt) continue;
    const key = freshListingKey(item?.source, item?.listingId ?? item?.id);
    if (!key || currentKeys.has(key)) continue;
    currentKeys.add(key);
    current.push(item);
  }

  const surface = source ?? 'mixed';
  if (current.length !== observedThisRun) {
    throw new Error(
      `Fresh delta cannot prove the current ${surface} publish surface: retained current items=${current.length}, observedThisRun=${observedThisRun}.`
    );
  }

  const prior = previousKeys(previousPayload);
  const added = current.filter((item) => !prior.has(freshListingKey(item?.source, item?.listingId ?? item?.id)));
  if (added.length !== addedThisRun) {
    throw new Error(
      `Fresh delta new-item classification mismatch: computed=${added.length}, addedThisRun=${addedThisRun}. Refusing publication.`
    );
  }

  return { generatedAt, observedThisRun, addedThisRun, current, added };
}

export function buildFreshDelta(previousPayload, payload, {
  source = null,
  producer = source ? `${source}-fresh` : 'fresh-mixed',
  provenance = freshProducerProvenance()
} = {}) {
  if (source !== null) assertSupportedSource(source);
  const completed = assertFreshFeedPublishComplete(previousPayload, payload, source);
  const items = completed.added.map(compactDeltaItem);
  const counts = sourceCounts(items);
  return {
    version: FRESH_DELTA_VERSION,
    meta: {
      generatedAt: completed.generatedAt,
      itemCount: items.length,
      sourceCounts: counts,
      changeCounts: { new: items.length, updated: 0 },
      observedThisRun: completed.observedThisRun,
      changeSemantics: FRESH_DELTA_CHANGE_SEMANTICS,
      retainedFeedVersion: FRESH_LISTINGS_VERSION,
      itemProjection: FRESH_DELTA_ITEM_PROJECTION,
      serialization: FRESH_DELTA_SERIALIZATION,
      producer,
      provenance
    },
    items
  };
}

export function serializeFreshDelta(delta) {
  if (!delta || Array.isArray(delta) || typeof delta !== 'object') throw new TypeError('Fresh delta must be an object');
  if (!Array.isArray(delta.items)) throw new TypeError('Fresh delta items must be an array');
  const lines = [
    '{',
    `  "version": ${JSON.stringify(delta.version)},`,
    `  "meta": ${JSON.stringify(delta.meta)},`,
    '  "items": ['
  ];
  delta.items.forEach((item, index) => {
    const suffix = index + 1 < delta.items.length ? ',' : '';
    lines.push(`    ${JSON.stringify(item)}${suffix}`);
  });
  lines.push('  ]', '}', '');
  return lines.join('\n');
}

export async function publishFreshDelta(previousPayload, payload, {
  source,
  file,
  cwd = process.cwd(),
  producer,
  provenance
} = {}) {
  const normalizedSource = assertSupportedSource(source);
  const delta = buildFreshDelta(previousPayload, payload, {
    source: normalizedSource,
    producer,
    provenance
  });
  if (delta.meta.itemCount !== delta.items.length) throw new Error('Fresh delta itemCount mismatch.');
  const outputFile = file ?? freshDeltaPathForSource(normalizedSource, { cwd });
  await atomicWriteText(outputFile, serializeFreshDelta(delta));
  return delta;
}
