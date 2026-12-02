import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assertMatchingGeneration, atomicWriteJson, readConsistentGeneration, writeGeneration } from './atomic-write.mjs';

const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'atomic-write-test-'));
const exists = async file => { try { await fs.access(file); return true; } catch (error) { if (error?.code === 'ENOENT') return false; throw error; } };
try {
  const destination = path.join(directory, 'state.json');
  const original = { valid: true, revision: 1 };
  await atomicWriteJson(destination, original);
  await assert.rejects(atomicWriteJson(destination, { valid: true, revision: 2 }, {
    beforeRename() { throw new Error('injected interruption'); }
  }), /injected interruption/);
  assert.deepEqual(JSON.parse(await fs.readFile(destination, 'utf8')), original);

  const seenPath = path.join(directory, 'seen.json');
  await atomicWriteJson(seenPath, ['listing-1', 'listing-2']);
  const seen = JSON.parse(await fs.readFile(seenPath, 'utf8'));
  assert.ok(Array.isArray(seen), 'Vinted seen.json must retain its public array schema.');
  assert.deepEqual(seen, ['listing-1', 'listing-2']);

  assert.doesNotThrow(() => assertMatchingGeneration(
    { generationId: 'run-a' }, { first: { generationId: 'run-a' }, second: { generationId: 'run-a' } }
  ));
  assert.throws(() => assertMatchingGeneration(
    { generationId: 'run-a' }, { first: { generationId: 'run-a' }, second: { generationId: 'run-b' } }
  ), /Generation mismatch for second/);

  await atomicWriteJson(path.join(directory, 'manifest.json'), { generationId: 'run-a' });
  await atomicWriteJson(path.join(directory, 'first.json'), { generationId: 'run-a' });
  await atomicWriteJson(path.join(directory, 'second.json'), { generationId: 'run-b' });
  await assert.rejects(readConsistentGeneration(path.join(directory, 'manifest.json'), {
    first: path.join(directory, 'first.json'),
    second: path.join(directory, 'second.json')
  }), /Generation mismatch for second/);


  const queueFixture = {
    version: 5,
    updatedAt: '2026-09-30T19:25:11.000Z',
    items: {
      'olx:retry-1': {
        key: 'olx:retry-1',
        source: 'olx',
        firstQueuedAt: '2026-09-28T10:00:00.000Z',
        retry: {
          state: 'partial-bundle-coverage',
          attempts: 2,
          reasonAttempts: { 'partial-bundle-coverage': 2 },
          firstAttemptAt: '2026-09-28T11:00:00.000Z',
          lastAttemptAt: '2026-09-29T11:00:00.000Z',
          nextEligibleRetryAt: '2026-09-30T11:00:00.000Z',
          previousCexExactCount: 1
        }
      }
    },
    snapshots: {
      'vinted:done-1': {
        state: 'fully-valued',
        finalizedAt: '2026-09-29T12:00:00.000Z',
        listing: { source: 'vinted', id: 'done-1', title: 'Fixture' }
      }
    },
    snapshotHistory: {
      'olx:done-1': [
        {
          historicalSnapshotVersion: 1,
          finalizedAt: '2026-09-27T12:00:00.000Z',
          dealTiming: { version: 1, firstDirectObservedAt: '2026-09-25T12:00:00.000Z' },
          listing: { source: 'olx', id: 'done-1', queueKey: 'olx:done-1' }
        },
        {
          historicalSnapshotVersion: 1,
          finalizedAt: '2026-09-28T12:00:00.000Z',
          dealTiming: { version: 1, firstDirectObservedAt: '2026-09-25T12:00:00.000Z' },
          listing: { source: 'olx', id: 'done-1', queueKey: 'olx:done-1' }
        }
      ]
    }
  };
  const prettyFixture = `${JSON.stringify(queueFixture, null, 2)}\n`;
  const compactFixture = `${JSON.stringify(queueFixture)}\n`;
  const prettyBytes = Buffer.byteLength(prettyFixture, 'utf8');
  const compactBytes = Buffer.byteLength(compactFixture, 'utf8');
  assert.ok(compactBytes < prettyBytes, 'compact encoding should remove JSON formatting whitespace');
  assert.equal(
    JSON.stringify(JSON.parse(prettyFixture)),
    JSON.stringify(JSON.parse(compactFixture)),
    'pretty and compact representations must preserve logical data and key/array order'
  );

  const legacyQueuePath = path.join(directory, 'legacy-queue.json');
  await atomicWriteJson(legacyQueuePath, queueFixture);
  const legacyText = await fs.readFile(legacyQueuePath, 'utf8');
  assert.match(legacyText, /\n  "version": 5/, 'legacy JSON remains pretty-printed and readable');
  assert.deepEqual(JSON.parse(legacyText), queueFixture);

  const queuePath = path.join(directory, 'marketplace-valuation-queue.json');
  const reportPath = path.join(directory, 'cex-review.json');
  const generationManifestPath = path.join(directory, 'enrich-cex-generation.json');
  const generationId = 'fixture-generation-compact';
  const reportFixture = { meta: { fixture: true }, items: [{ id: 'report-1' }] };
  let manifestPublishedLast = false;
  const manifest = await writeGeneration({
    manifestPath: generationManifestPath,
    generationId,
    json: [
      { path: queuePath, payload: queueFixture, compact: true },
      { path: reportPath, payload: reportFixture }
    ],
    beforeManifest: async () => {
      assert.equal(await fs.readFile(queuePath, 'utf8'), `${JSON.stringify({ ...queueFixture, generationId })}\n`);
      assert.equal(await fs.readFile(reportPath, 'utf8'), `${JSON.stringify({ ...reportFixture, generationId }, null, 2)}\n`);
      assert.equal(await exists(generationManifestPath), false, 'manifest must not exist before generation files are durable');
      manifestPublishedLast = true;
    }
  });
  assert.equal(manifestPublishedLast, true);
  assert.equal(manifest.generationId, generationId);
  const compactText = await fs.readFile(queuePath, 'utf8');
  assert.equal(compactText, `${JSON.stringify({ ...queueFixture, generationId })}\n`);
  assert.deepEqual(JSON.parse(compactText), { ...queueFixture, generationId });
  assert.deepEqual(Object.keys(JSON.parse(compactText)), [...Object.keys(queueFixture), 'generationId']);
  assert.deepEqual(
    JSON.parse(compactText).snapshotHistory['olx:done-1'].map(row => row.finalizedAt),
    queueFixture.snapshotHistory['olx:done-1'].map(row => row.finalizedAt),
    'snapshot history order must be unchanged'
  );
  const regularText = await fs.readFile(reportPath, 'utf8');
  assert.equal(regularText, `${JSON.stringify({ ...reportFixture, generationId }, null, 2)}\n`);
  const consistent = await readConsistentGeneration(generationManifestPath, {
    queue: queuePath,
    report: reportPath
  });
  assert.deepEqual(consistent.payloads.queue, { ...queueFixture, generationId });
  assert.deepEqual(consistent.payloads.report, { ...reportFixture, generationId });
  console.log(`Queue fixture serialization bytes: pretty=${prettyBytes}, compact=${compactBytes}; generation compact/legacy checks passed.`);

  const workflow = await fs.readFile(path.resolve('.github/workflows/olx-search.yml'), 'utf8');
  assert.match(workflow, /git add[^\n]*data\/\*-generation\.json/, 'OLX persistence must stage every generation manifest.');
  console.log('Atomic write failure injection and generation validation tests passed.');
} finally {
  await fs.rm(directory, { recursive: true, force: true });
}
