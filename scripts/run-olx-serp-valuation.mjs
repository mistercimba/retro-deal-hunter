import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { writeGeneration } from './atomic-write.mjs';

const DEFAULT_DATA_DIR = path.resolve('data');

export const OLX_SERP_ISOLATED_FILES = new Map([
  ['cex-review.json', 'olx-serp-cex-review.json'],
  ['cex-review.md', 'olx-serp-cex-review.md'],
  ['enrich-cex-generation.json', 'olx-serp-enrich-cex-generation.json'],
  ['marketplace-valuation-queue.json', 'olx-serp-valuation-queue.json'],
  ['deal-recall-audit.json', 'olx-serp-deal-recall-audit.json'],
  ['deal-recall-audit.md', 'olx-serp-deal-recall-audit.md'],
  ['deal-shortlist.json', 'olx-serp-deal-shortlist.json'],
  ['deal-shortlist.md', 'olx-serp-deal-shortlist.md']
]);

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

async function restoreFile(source, destination, existedBefore) {
  if (existedBefore) {
    await fs.copyFile(source, destination);
  } else {
    await fs.rm(destination, { force: true });
  }
}

export async function runOlxSerpValuationIsolation({
  dataDir = DEFAULT_DATA_DIR,
  run = async () => import(`./enrich-cex-semantic.mjs?olx-serp-isolated=${Date.now()}`)
} = {}) {
  await fs.mkdir(dataDir, { recursive: true });
  const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-serp-valuation-'));
  const backupDirectory = path.join(temporaryDirectory, 'backup');
  await fs.mkdir(backupDirectory, { recursive: true });

  const backups = new Map();
  const previousEnv = {
    VINTED_REVIEW_PATH: process.env.VINTED_REVIEW_PATH,
    VINTED_REVIEW_MANIFEST_PATH: process.env.VINTED_REVIEW_MANIFEST_PATH,
    FRESH_DELTA_VINTED_PATH: process.env.FRESH_DELTA_VINTED_PATH
  };

  let completed = false;
  try {
    for (const canonicalName of OLX_SERP_ISOLATED_FILES.keys()) {
      const canonicalPath = path.join(dataDir, canonicalName);
      const backupPath = path.join(backupDirectory, canonicalName);
      const existedBefore = await exists(canonicalPath);
      backups.set(canonicalName, { canonicalPath, backupPath, existedBefore });
      if (existedBefore) await fs.copyFile(canonicalPath, backupPath);
    }

    const isolatedQueuePath = path.join(dataDir, OLX_SERP_ISOLATED_FILES.get('marketplace-valuation-queue.json'));
    const canonicalQueuePath = path.join(dataDir, 'marketplace-valuation-queue.json');
    if (await exists(isolatedQueuePath)) {
      await fs.copyFile(isolatedQueuePath, canonicalQueuePath);
    } else {
      await fs.rm(canonicalQueuePath, { force: true });
    }

    const vintedReviewPath = path.join(temporaryDirectory, 'vinted-review.json');
    const vintedManifestPath = path.join(temporaryDirectory, 'vinted-review-generation.json');
    await writeGeneration({
      manifestPath: vintedManifestPath,
      json: [{
        path: vintedReviewPath,
        payload: {
          meta: {
            generatedAt: new Date().toISOString(),
            source: 'olx-serp-isolated-valuation',
            deliberatelyEmpty: true
          },
          items: []
        }
      }]
    });
    process.env.VINTED_REVIEW_PATH = vintedReviewPath;
    process.env.VINTED_REVIEW_MANIFEST_PATH = vintedManifestPath;
    // Deliberately absent: the isolated OLX lane never values new Vinted listings.
    process.env.FRESH_DELTA_VINTED_PATH = path.join(temporaryDirectory, 'no-fresh-delta-vinted.json');

    await run();

    for (const [canonicalName, isolatedName] of OLX_SERP_ISOLATED_FILES.entries()) {
      const canonicalPath = path.join(dataDir, canonicalName);
      if (!(await exists(canonicalPath))) {
        throw new Error(`OLX SERP valuation did not produce expected output: ${canonicalName}`);
      }
      await fs.copyFile(canonicalPath, path.join(dataDir, isolatedName));
    }
    completed = true;
  } finally {
    for (const { canonicalPath, backupPath, existedBefore } of backups.values()) {
      await restoreFile(backupPath, canonicalPath, existedBefore);
    }
    if (previousEnv.VINTED_REVIEW_PATH === undefined) delete process.env.VINTED_REVIEW_PATH;
    else process.env.VINTED_REVIEW_PATH = previousEnv.VINTED_REVIEW_PATH;
    if (previousEnv.VINTED_REVIEW_MANIFEST_PATH === undefined) delete process.env.VINTED_REVIEW_MANIFEST_PATH;
    else process.env.VINTED_REVIEW_MANIFEST_PATH = previousEnv.VINTED_REVIEW_MANIFEST_PATH;
    if (previousEnv.FRESH_DELTA_VINTED_PATH === undefined) delete process.env.FRESH_DELTA_VINTED_PATH;
    else process.env.FRESH_DELTA_VINTED_PATH = previousEnv.FRESH_DELTA_VINTED_PATH;
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
  }

  if (!completed) throw new Error('OLX SERP isolated valuation did not complete');
  console.log('OLX SERP valuation isolation: source-isolated outputs published; canonical Vinted/CeX report and valuation queue restored.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await runOlxSerpValuationIsolation();
}
