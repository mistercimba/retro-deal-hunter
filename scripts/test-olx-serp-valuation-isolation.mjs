import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  OLX_SERP_ISOLATED_FILES,
  runOlxSerpValuationIsolation
} from './run-olx-serp-valuation.mjs';

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function seedCanonical(dataDir) {
  for (const canonicalName of OLX_SERP_ISOLATED_FILES.keys()) {
    await fs.writeFile(path.join(dataDir, canonicalName), `original:${canonicalName}\n`);
  }
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-serp-isolation-test-'));
try {
  const successDir = path.join(root, 'success');
  await fs.mkdir(successDir, { recursive: true });
  await seedCanonical(successDir);
  const isolatedQueueFixture = {
    version: 5,
    updatedAt: '2026-09-30T19:25:11.000Z',
    items: { 'olx:retry-1': { key: 'olx:retry-1', source: 'olx', retry: { state: 'pending', attempts: 0 } } },
    snapshots: {},
    snapshotHistory: {}
  };
  const isolatedQueueText = `${JSON.stringify(isolatedQueueFixture)}\n`;
  await fs.writeFile(path.join(successDir, 'olx-serp-valuation-queue.json'), isolatedQueueText);

  const previousVintedPath = process.env.VINTED_REVIEW_PATH;
  const previousVintedManifest = process.env.VINTED_REVIEW_MANIFEST_PATH;
  await runOlxSerpValuationIsolation({
    dataDir: successDir,
    run: async () => {
      const isolatedCanonicalPath = path.join(successDir, 'marketplace-valuation-queue.json');
      assert.equal(
        await fs.readFile(isolatedCanonicalPath, 'utf8'),
        isolatedQueueText,
        'compact isolated OLX queue bytes must seed the canonical path unchanged'
      );
      assert.deepEqual(
        JSON.parse(await fs.readFile(isolatedCanonicalPath, 'utf8')),
        isolatedQueueFixture,
        'compact isolated OLX queue must remain readable as the v5 object'
      );
      const review = JSON.parse(await fs.readFile(process.env.VINTED_REVIEW_PATH, 'utf8'));
      const manifest = JSON.parse(await fs.readFile(process.env.VINTED_REVIEW_MANIFEST_PATH, 'utf8'));
      assert.equal(review.generationId, manifest.generationId, 'temporary empty Vinted review must be generation-consistent');
      assert.equal(await exists(process.env.FRESH_DELTA_VINTED_PATH), false, 'OLX SERP valuation must not value new Vinted listings');
      assert.deepEqual(review.items, [], 'OLX SERP valuation must not consume unrelated Vinted review rows');
      for (const canonicalName of OLX_SERP_ISOLATED_FILES.keys()) {
        if (canonicalName === 'marketplace-valuation-queue.json') {
          await fs.writeFile(path.join(successDir, canonicalName), `${JSON.stringify({ ...isolatedQueueFixture, updatedAt: '2026-09-30T19:30:00.000Z' })}\n`);
        } else {
          await fs.writeFile(path.join(successDir, canonicalName), `generated:${canonicalName}\n`);
        }
      }
    }
  });

  for (const [canonicalName, isolatedName] of OLX_SERP_ISOLATED_FILES.entries()) {
    assert.equal(
      await fs.readFile(path.join(successDir, canonicalName), 'utf8'),
      `original:${canonicalName}\n`,
      `canonical ${canonicalName} must be restored byte-for-byte`
    );
    if (canonicalName === 'marketplace-valuation-queue.json') {
      const isolatedPublished = await fs.readFile(path.join(successDir, isolatedName), 'utf8');
      assert.deepEqual(JSON.parse(isolatedPublished), {
        ...isolatedQueueFixture,
        updatedAt: '2026-09-30T19:30:00.000Z'
      }, 'isolated compact queue must be copied back with all v5 data intact');
      assert.equal(isolatedPublished, `${JSON.stringify({ ...isolatedQueueFixture, updatedAt: '2026-09-30T19:30:00.000Z' })}\n`);
    } else {
      assert.equal(
        await fs.readFile(path.join(successDir, isolatedName), 'utf8'),
        `generated:${canonicalName}\n`,
        `${isolatedName} must receive the generated OLX SERP result`
      );
    }
  }
  assert.equal(process.env.VINTED_REVIEW_PATH, previousVintedPath);
  assert.equal(process.env.VINTED_REVIEW_MANIFEST_PATH, previousVintedManifest);

  const failureDir = path.join(root, 'failure');
  await fs.mkdir(failureDir, { recursive: true });
  await seedCanonical(failureDir);
  await assert.rejects(
    runOlxSerpValuationIsolation({
      dataDir: failureDir,
      run: async () => {
        await fs.writeFile(path.join(failureDir, 'cex-review.json'), 'partial-write\n');
        throw new Error('injected valuation failure');
      }
    }),
    /injected valuation failure/
  );
  assert.equal(
    await fs.readFile(path.join(failureDir, 'cex-review.json'), 'utf8'),
    'original:cex-review.json\n',
    'failure must restore a canonical file modified before the exception'
  );
  for (const isolatedName of OLX_SERP_ISOLATED_FILES.values()) {
    assert.equal(await exists(path.join(failureDir, isolatedName)), false, 'failed valuation must not publish isolated outputs');
  }

  console.log('OLX SERP valuation isolation and rollback tests passed.');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
