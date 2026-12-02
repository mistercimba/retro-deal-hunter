import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  FRESH_DELTA_CHANGE_SEMANTICS,
  FRESH_DELTA_VERSION,
  buildFreshDelta,
  freshDeltaPathForSource,
  publishFreshDelta
} from './fresh-delta.mjs';
import {
  assertVintedFreshInputComplete,
  publishCurrentFreshDelta
} from './publish-fresh-delta.mjs';
import {
  isOlxPublishInvalidatingPath,
  isVintedFreshPublishInvalidatingPath
} from './publish-basis-guard.mjs';

const GENERATED_AT = '2026-09-16T13:30:00.000Z';
const SECOND_AT = '2026-09-16T13:35:00.000Z';
const THIRD_AT = '2026-09-16T13:40:00.000Z';
const OLD_AT = '2026-09-15T12:00:00.000Z';

function item(source, id, lastSeenAt = GENERATED_AT, extra = {}) {
  return {
    key: `${source}:${id}`,
    source,
    listingId: String(id),
    title: `${source} item ${id}`,
    price: 10,
    currency: 'EUR',
    platform: source === 'vinted' ? 'PS2' : 'GameCube',
    url: `https://example.test/${source}/${id}`,
    firstSeenAt: lastSeenAt,
    lastSeenAt,
    localMatch: null,
    localLoose: null,
    evidence: null,
    ...extra
  };
}

function feed(items, observedThisRun, addedThisRun, generatedAt = GENERATED_AT) {
  return {
    version: 2,
    meta: {
      generatedAt,
      itemCount: items.length,
      observedThisRun,
      addedThisRun,
      retentionDays: 14,
      maxItems: 1500,
      sourceCounts: {
        olx: items.filter((entry) => entry.source === 'olx').length,
        vinted: items.filter((entry) => entry.source === 'vinted').length
      }
    },
    items
  };
}

function candidates(count, triagedAt = GENERATED_AT) {
  return {
    meta: { triagedAt, newCandidateCount: count },
    items: Array.from({ length: count }, (_, index) => ({ id: `candidate-${index}` }))
  };
}

async function writeJson(file, payload) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

async function readBytes(file) {
  return fs.readFile(file, 'utf8');
}

async function publishScenario(root, { source, previous, current, candidateCount = 0, malformedCandidates = null }) {
  const feedPath = path.join(root, 'data', 'fresh-listings.json');
  const candidatesPath = path.join(root, 'data', 'new-candidates.json');
  await writeJson(feedPath, current);
  if (source === 'vinted') {
    await writeJson(candidatesPath, malformedCandidates ?? candidates(candidateCount, current.meta.generatedAt));
  }
  return publishCurrentFreshDelta({
    source,
    feedPath,
    vintedCandidatesPath: candidatesPath,
    previousPayload: previous,
    cwd: root,
    provenance
  });
}

const provenance = {
  workflow: 'Fresh Delta Test',
  runId: '123',
  runAttempt: '1',
  githubSha: 'abc123',
  publishBasisSha: 'def456'
};

assert.equal(
  freshDeltaPathForSource('vinted', { cwd: '/tmp/fresh-test' }),
  path.resolve('/tmp/fresh-test/data/fresh-delta-vinted.json')
);
assert.equal(
  freshDeltaPathForSource('olx', { cwd: '/tmp/fresh-test' }),
  path.resolve('/tmp/fresh-test/data/fresh-delta-olx.json')
);
assert.throws(() => freshDeltaPathForSource('marketplace'), /Unsupported Fresh delta source/);

const retainedVintedHistory = Array.from({ length: 1497 }, (_, index) => item('vinted', `OLD-${index}`, OLD_AT));
const previousVinted = feed(retainedVintedHistory, 0, 0, OLD_AT);
const newVinted = [item('vinted', 'V1'), item('vinted', 'V2'), item('vinted', 'V3')];
const vintedPayload = feed([...retainedVintedHistory, ...newVinted], 3, 3);
const vintedDelta = buildFreshDelta(previousVinted, vintedPayload, { source: 'vinted', provenance });
assert.equal(vintedDelta.version, FRESH_DELTA_VERSION);
assert.equal(vintedDelta.meta.itemCount, 3);
assert.equal(vintedDelta.items.length, 3);
assert.deepEqual(vintedDelta.items.map((entry) => entry.listingId), ['V1', 'V2', 'V3']);
assert.ok(vintedDelta.items.every((entry) => entry.changeType === 'new'));
assert.ok(vintedDelta.items.every((entry) => !Object.hasOwn(entry, 'localMatch') && !Object.hasOwn(entry, 'evidence')),
  'null retained-feed fields are omitted from the compact delta');
assert.deepEqual(vintedDelta.meta.sourceCounts, { olx: 0, vinted: 3 });
assert.deepEqual(vintedDelta.meta.changeCounts, { new: 3, updated: 0 });
assert.equal(vintedDelta.meta.observedThisRun, 3);
assert.equal(vintedDelta.meta.changeSemantics, FRESH_DELTA_CHANGE_SEMANTICS);
assert.deepEqual(vintedDelta.meta.provenance, provenance);
assert.equal(vintedPayload.items.length, 1500, 'retained Fresh feed still reaches its existing 1500-item history ceiling');
assert.notEqual(vintedDelta.items.length, vintedPayload.items.length, 'delta must never copy the full retained history');

const priorCrossSource = feed([item('vinted', 'HISTORY', OLD_AT)], 0, 0, OLD_AT);
const newOlx = [item('olx', 'O1'), item('olx', 'O2'), item('olx', 'O3')];
const olxPayload = feed([...priorCrossSource.items, ...newOlx], 3, 3);
const olxDelta = buildFreshDelta(priorCrossSource, olxPayload, { source: 'olx', provenance });
assert.equal(olxDelta.meta.itemCount, 3);
assert.deepEqual(olxDelta.meta.sourceCounts, { olx: 3, vinted: 0 });
assert.deepEqual(olxDelta.items.map((entry) => entry.listingId), ['O1', 'O2', 'O3']);
assert.equal(olxDelta.items.some((entry) => entry.listingId === 'HISTORY'), false, 'other-source history must not leak into a per-run delta');

const mixedPrevious = feed([item('vinted', 'OLDER', OLD_AT)], 0, 0, OLD_AT);
const mixedPayload = feed([
  item('vinted', 'MV1'), item('vinted', 'MV2'),
  item('olx', 'MO1'), item('olx', 'MO2'),
  ...mixedPrevious.items
], 4, 4);
const mixedDelta = buildFreshDelta(mixedPrevious, mixedPayload, { provenance, producer: 'mixed-test' });
assert.equal(mixedDelta.meta.itemCount, 4);
assert.deepEqual(mixedDelta.meta.sourceCounts, { olx: 2, vinted: 2 });
assert.equal(mixedDelta.items.some((entry) => entry.listingId === 'OLDER'), false);

const duplicatePayload = feed([
  item('vinted', 'DUP'),
  item('vinted', 'DUP', GENERATED_AT, { title: 'duplicate representation' })
], 1, 1);
const duplicateDelta = buildFreshDelta(feed([], 0, 0, OLD_AT), duplicatePayload, { source: 'vinted', provenance });
assert.equal(duplicateDelta.meta.itemCount, 1, 'canonical source+listingId key dedupes the delta');
assert.equal(duplicateDelta.items[0].key, 'vinted:DUP');

const emptyPrevious = feed([item('olx', 'OLD', OLD_AT)], 0, 0, OLD_AT);
const emptyDelta = buildFreshDelta(emptyPrevious, feed(emptyPrevious.items, 0, 0), { source: 'olx', provenance });
assert.equal(emptyDelta.meta.itemCount, 0);
assert.deepEqual(emptyDelta.meta.sourceCounts, { olx: 0, vinted: 0 });
assert.deepEqual(emptyDelta.items, []);

const reobservedPrevious = feed([item('vinted', 'REOBSERVED', OLD_AT)], 0, 0, OLD_AT);
const reobservedPayload = feed([
  item('vinted', 'NEW'),
  item('vinted', 'REOBSERVED', GENERATED_AT, { firstSeenAt: OLD_AT, price: 8 })
], 2, 1);
const reobservedDelta = buildFreshDelta(reobservedPrevious, reobservedPayload, { source: 'vinted', provenance });
assert.equal(reobservedDelta.meta.observedThisRun, 2);
assert.equal(reobservedDelta.meta.itemCount, 1);
assert.deepEqual(reobservedDelta.items.map((entry) => entry.listingId), ['NEW'],
  're-observed existing items are not mislabeled as new; v1 intentionally omits update detection');
assert.deepEqual(reobservedDelta.meta.changeCounts, { new: 1, updated: 0 });

assert.throws(
  () => buildFreshDelta(feed([], 0, 0, OLD_AT), { version: 2, meta: { generatedAt: GENERATED_AT }, items: [] }, { source: 'vinted', provenance }),
  /requires observedThisRun and addedThisRun/,
  'incomplete Fresh production metadata must never become a successful empty delta'
);
assert.throws(
  () => buildFreshDelta(feed([], 0, 0, OLD_AT), feed([item('vinted', 'NEW')], 1, 0), { source: 'vinted', provenance }),
  /classification mismatch/,
  'counter/identity disagreement must fail closed rather than publish a misleading delta'
);

assert.doesNotThrow(() => assertVintedFreshInputComplete(candidates(0)));
assert.throws(
  () => assertVintedFreshInputComplete({ meta: { triagedAt: GENERATED_AT, newCandidateCount: 1 }, items: [] }),
  /count mismatch/
);
assert.throws(
  () => assertVintedFreshInputComplete({ meta: { newCandidateCount: 0 }, items: [] }),
  /no valid triagedAt/
);

assert.equal(isVintedFreshPublishInvalidatingPath('scripts/fresh-delta.mjs'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('scripts/publish-fresh-delta.mjs'), true);
assert.equal(isVintedFreshPublishInvalidatingPath('data/fresh-delta-vinted.json'), false,
  'generated Vinted delta races must not invalidate a Vinted publish basis');
assert.equal(isVintedFreshPublishInvalidatingPath('data/fresh-delta-olx.json'), false,
  'the other source delta is generated data, not a Vinted runtime input');
assert.equal(isOlxPublishInvalidatingPath('scripts/fresh-delta.mjs'), true);
assert.equal(isOlxPublishInvalidatingPath('scripts/publish-fresh-delta.mjs'), true);
assert.equal(isOlxPublishInvalidatingPath('data/fresh-delta-vinted.json'), false);
assert.equal(isOlxPublishInvalidatingPath('data/fresh-delta-olx.json'), false);

const pushScript = await fs.readFile(new URL('./push-fresh-listings.sh', import.meta.url), 'utf8');
assert.match(pushScript, /vinted\)\s+DELTA_FILE="data\/fresh-delta-vinted\.json"/s);
assert.match(pushScript, /olx\)\s+DELTA_FILE="data\/fresh-delta-olx\.json"/s);
assert.doesNotMatch(pushScript, /DELTA_FILE="data\/fresh-delta\.json"/,
  'there must be no shared last-writer-wins Fresh delta path');
assert.match(pushScript, /node scripts\/publish-fresh-delta\.mjs "\$SOURCE"/,
  'delta must be generated only after the source-specific Fresh producer completed');
assert.match(pushScript, /git add "\$FILE" "\$DELTA_FILE"/,
  'retained feed and only the current source delta must publish in the same Fresh data commit');

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fresh-delta-'));
try {
  const explicitDeltaPath = path.join(root, 'explicit-vinted.json');
  await publishFreshDelta(previousVinted, vintedPayload, {
    source: 'vinted',
    file: explicitDeltaPath,
    provenance
  });
  const onDisk = JSON.parse(await fs.readFile(explicitDeltaPath, 'utf8'));
  assert.equal(onDisk.meta.itemCount, onDisk.items.length);
  assert.deepEqual(onDisk.meta.sourceCounts, { olx: 0, vinted: 3 });

  // A + E + F: Vinted publishes, then OLX. Each source owns its own file;
  // subsequent failures preserve both last valid deltas.
  const aRoot = path.join(root, 'scenario-a');
  const aBase = feed([], 0, 0, OLD_AT);
  const aVintedFeed = feed([
    item('vinted', 'A-V1', GENERATED_AT),
    item('vinted', 'A-V2', GENERATED_AT)
  ], 2, 2, GENERATED_AT);
  await publishScenario(aRoot, {
    source: 'vinted',
    previous: aBase,
    current: aVintedFeed,
    candidateCount: 2
  });
  const aVintedPath = freshDeltaPathForSource('vinted', { cwd: aRoot });
  const aOlxPath = freshDeltaPathForSource('olx', { cwd: aRoot });
  const aVintedBeforeOlx = await readBytes(aVintedPath);

  const aOlxFeed = feed([
    ...aVintedFeed.items,
    item('olx', 'A-O1', SECOND_AT),
    item('olx', 'A-O2', SECOND_AT)
  ], 2, 2, SECOND_AT);
  await publishScenario(aRoot, { source: 'olx', previous: aVintedFeed, current: aOlxFeed });
  assert.equal(await readBytes(aVintedPath), aVintedBeforeOlx,
    'A: OLX publication must leave the last valid Vinted delta byte-identical');
  const aOlxDelta = JSON.parse(await readBytes(aOlxPath));
  assert.deepEqual(aOlxDelta.items.map((entry) => entry.source), ['olx', 'olx'],
    'A: OLX delta contains OLX only');

  const aValidVinted = await readBytes(aVintedPath);
  const aValidOlx = await readBytes(aOlxPath);
  const malformedVintedFeed = feed([
    ...aOlxFeed.items,
    item('vinted', 'A-V3', THIRD_AT)
  ], 1, 1, THIRD_AT);
  await assert.rejects(
    publishScenario(aRoot, {
      source: 'vinted',
      previous: aOlxFeed,
      current: malformedVintedFeed,
      malformedCandidates: { meta: { newCandidateCount: 1 }, items: [{ id: 'broken' }] }
    }),
    /no valid triagedAt/,
    'E: incomplete Vinted production must fail closed'
  );
  assert.equal(await readBytes(aVintedPath), aValidVinted, 'E: Vinted failure preserves its last valid delta');
  assert.equal(await readBytes(aOlxPath), aValidOlx, 'E: Vinted failure never touches OLX delta');

  const malformedOlxFeed = feed([
    ...aOlxFeed.items,
    item('olx', 'A-O3', THIRD_AT)
  ], 1, 0, THIRD_AT);
  await assert.rejects(
    publishScenario(aRoot, { source: 'olx', previous: aOlxFeed, current: malformedOlxFeed }),
    /classification mismatch/,
    'F: incomplete/inconsistent OLX production must fail closed'
  );
  assert.equal(await readBytes(aVintedPath), aValidVinted, 'F: OLX failure never touches Vinted delta');
  assert.equal(await readBytes(aOlxPath), aValidOlx, 'F: OLX failure preserves its last valid delta');

  // B: OLX publishes first, then Vinted. OLX remains byte-identical.
  const bRoot = path.join(root, 'scenario-b');
  const bBase = feed([], 0, 0, OLD_AT);
  const bOlxFeed = feed([
    item('olx', 'B-O1', GENERATED_AT),
    item('olx', 'B-O2', GENERATED_AT)
  ], 2, 2, GENERATED_AT);
  await publishScenario(bRoot, { source: 'olx', previous: bBase, current: bOlxFeed });
  const bOlxPath = freshDeltaPathForSource('olx', { cwd: bRoot });
  const bOlxBeforeVinted = await readBytes(bOlxPath);
  const bVintedFeed = feed([
    ...bOlxFeed.items,
    item('vinted', 'B-V1', SECOND_AT),
    item('vinted', 'B-V2', SECOND_AT)
  ], 2, 2, SECOND_AT);
  await publishScenario(bRoot, {
    source: 'vinted',
    previous: bOlxFeed,
    current: bVintedFeed,
    candidateCount: 2
  });
  assert.equal(await readBytes(bOlxPath), bOlxBeforeVinted,
    'B: Vinted publication must leave the last valid OLX delta byte-identical');
  const bVintedDelta = JSON.parse(await readBytes(freshDeltaPathForSource('vinted', { cwd: bRoot })));
  assert.deepEqual(bVintedDelta.items.map((entry) => entry.source), ['vinted', 'vinted']);

  // C: Vinted zero-new empties Vinted only; OLX remains intact.
  const cRoot = path.join(root, 'scenario-c');
  const cBase = feed([], 0, 0, OLD_AT);
  const cOlxFeed = feed([item('olx', 'C-O1', GENERATED_AT)], 1, 1, GENERATED_AT);
  await publishScenario(cRoot, { source: 'olx', previous: cBase, current: cOlxFeed });
  const cOlxPath = freshDeltaPathForSource('olx', { cwd: cRoot });
  const cOlxBeforeZeroVinted = await readBytes(cOlxPath);
  const cVintedZeroFeed = feed(cOlxFeed.items, 0, 0, SECOND_AT);
  await publishScenario(cRoot, {
    source: 'vinted',
    previous: cOlxFeed,
    current: cVintedZeroFeed,
    candidateCount: 0
  });
  const cVintedZero = JSON.parse(await readBytes(freshDeltaPathForSource('vinted', { cwd: cRoot })));
  assert.equal(cVintedZero.meta.itemCount, 0);
  assert.deepEqual(cVintedZero.items, []);
  assert.equal(await readBytes(cOlxPath), cOlxBeforeZeroVinted,
    'C: zero-new Vinted must not clear/modify OLX delta');

  // D: OLX zero-new empties OLX only; Vinted remains intact.
  const dRoot = path.join(root, 'scenario-d');
  const dBase = feed([], 0, 0, OLD_AT);
  const dVintedFeed = feed([item('vinted', 'D-V1', GENERATED_AT)], 1, 1, GENERATED_AT);
  await publishScenario(dRoot, {
    source: 'vinted',
    previous: dBase,
    current: dVintedFeed,
    candidateCount: 1
  });
  const dVintedPath = freshDeltaPathForSource('vinted', { cwd: dRoot });
  const dVintedBeforeZeroOlx = await readBytes(dVintedPath);
  const dOlxZeroFeed = feed(dVintedFeed.items, 0, 0, SECOND_AT);
  await publishScenario(dRoot, { source: 'olx', previous: dVintedFeed, current: dOlxZeroFeed });
  const dOlxZero = JSON.parse(await readBytes(freshDeltaPathForSource('olx', { cwd: dRoot })));
  assert.equal(dOlxZero.meta.itemCount, 0);
  assert.deepEqual(dOlxZero.items, []);
  assert.equal(await readBytes(dVintedPath), dVintedBeforeZeroOlx,
    'D: zero-new OLX must not clear/modify Vinted delta');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

const representativeBytes = Buffer.byteLength(`${JSON.stringify(mixedDelta, null, 2)}\n`, 'utf8');
const retainedBytes = Buffer.byteLength(`${JSON.stringify(vintedPayload, null, 2)}\n`, 'utf8');
assert.ok(representativeBytes < retainedBytes, 'per-run delta must be naturally smaller than retained history');

const carried = Array.from({ length: 1254 }, (_, index) => item('vinted', `CARRY-${index}`, OLD_AT));
const evicted = Array.from({ length: 246 }, (_, index) => item('vinted', `EVICT-${index}`, OLD_AT));
const currentScalePrevious = feed([...carried, ...evicted], 0, 0, OLD_AT);
const reobserved = carried.slice(0, 5).map((entry) => ({ ...entry, lastSeenAt: GENERATED_AT }));
const carriedStale = carried.slice(5);
const currentScaleNew = Array.from({ length: 246 }, (_, index) => item('vinted', `NEW-${index}`, GENERATED_AT, {
  category: 'PS2',
  priority: 70,
  confidence: 'high',
  detailStatus: 'pending',
  evaluationConfidence: 'limited',
  localCurrency: null,
  localCib: null,
  localNew: null
}));
const currentScaleFeed = feed([...reobserved, ...carriedStale, ...currentScaleNew], 251, 246);
assert.equal(currentScaleFeed.items.length, 1500);
const currentScaleDelta = buildFreshDelta(currentScalePrevious, currentScaleFeed, { source: 'vinted', provenance });
assert.equal(currentScaleDelta.meta.observedThisRun, 251);
assert.equal(currentScaleDelta.meta.itemCount, 246);
assert.equal(currentScaleDelta.items.length, 246);
assert.equal(currentScaleDelta.items.some((entry) => String(entry.listingId).startsWith('CARRY-')), false);
const currentScaleBytes = Buffer.byteLength(`${JSON.stringify(currentScaleDelta, null, 2)}\n`, 'utf8');
assert.ok(currentScaleBytes < retainedBytes, 'G: current-scale source delta must remain smaller than retained history');
assert.ok(currentScaleDelta.items.length < currentScaleFeed.items.length,
  'G: source delta must never copy the full retained 1500-item history');

const olxScalePrevious = feed(
  Array.from({ length: 1497 }, (_, index) => item('olx', `OLX-OLD-${index}`, OLD_AT)),
  0,
  0,
  OLD_AT
);
const olxScaleNew = [item('olx', 'OLX-NEW-1'), item('olx', 'OLX-NEW-2'), item('olx', 'OLX-NEW-3')];
const olxScaleFeed = feed([...olxScalePrevious.items, ...olxScaleNew], 3, 3);
const olxScaleDelta = buildFreshDelta(olxScalePrevious, olxScaleFeed, { source: 'olx', provenance });
assert.equal(olxScaleFeed.items.length, 1500);
assert.equal(olxScaleDelta.items.length, 3);
assert.ok(Buffer.byteLength(`${JSON.stringify(olxScaleDelta, null, 2)}\n`, 'utf8') <
  Buffer.byteLength(`${JSON.stringify(olxScaleFeed, null, 2)}\n`, 'utf8'),
'G: OLX source delta must remain naturally bounded by current additions');

console.log(
  `Fresh source-owned delta regression tests passed. 4-item mixed delta: ${representativeBytes} bytes; ` +
  `current-scale 246-new/251-observed Vinted delta: ${currentScaleBytes} bytes; retained 1500-item fixture: ${retainedBytes} bytes.`
);
