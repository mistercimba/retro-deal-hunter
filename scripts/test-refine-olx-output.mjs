import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-quality-state-'));
const dataDir = path.join(root, 'data');
const refineScript = new URL('./refine-olx-output.mjs', import.meta.url);
const generatedAt = '2026-08-22T00:00:00.000Z';
const item = {
  id: 'restored-listing',
  title: 'Jogo PlayStation 2',
  platform: 'PS2',
  dealType: 'Single',
  triageVersion: 3,
  url: 'https://www.olx.pt/d/anuncio/restored-listing.html'
};

async function writeSearchGeneration(candidateItems, reviewItems, generationId = 'search-generation') {
  const payload = (items, id = generationId) => ({ meta: { generatedAt, triageVersion: 3 }, items, generationId: id });
  await fs.writeFile(path.join(dataDir, 'olx-candidates.json'), `${JSON.stringify(payload(candidateItems))}\n`);
  await fs.writeFile(path.join(dataDir, 'olx-new-review.json'), `${JSON.stringify(payload(reviewItems))}\n`);
  await fs.writeFile(path.join(dataDir, 'search-olx-generation.json'), `${JSON.stringify({ version: 1, generationId })}\n`);
}

try {
  await fs.mkdir(dataDir, { recursive: true });
  await writeSearchGeneration([{ ...item, rejectReasons: ['Temporarily ineligible'] }], []);
  await fs.writeFile(path.join(dataDir, 'olx-quality-seen.json'), JSON.stringify({
    ids: {
      [item.id]: { triageVersion: 3, qualityFilterVersion: 2, lastEligibleAt: generatedAt }
    }
  }));

  await execFileAsync(process.execPath, [refineScript.pathname], { cwd: root });
  const rejectedState = JSON.parse(await fs.readFile(path.join(dataDir, 'olx-quality-seen.json'), 'utf8'));
  assert.equal(rejectedState.ids[item.id], undefined, 'Ineligible listings must be removed from quality state.');

  await writeSearchGeneration([{ ...item, rejectReasons: [] }], [], 'next-search-generation');
  await execFileAsync(process.execPath, [refineScript.pathname], { cwd: root });
  const restoredReview = JSON.parse(await fs.readFile(path.join(dataDir, 'olx-new-review.json'), 'utf8'));
  assert.deepEqual(restoredReview.items.map(({ id }) => id), [item.id], 'Restored listings must return to review.');
  const previousCompletedOutput = await fs.readFile(path.join(dataDir, 'refine-olx-generation.json'), 'utf8');

  await writeSearchGeneration([{ ...item, title: 'mixed candidate' }], [], 'old-manifest');
  const mixedReview = JSON.parse(await fs.readFile(path.join(dataDir, 'olx-new-review.json'), 'utf8'));
  mixedReview.generationId = 'newer-component';
  const mixedContents = JSON.stringify(mixedReview);
  await fs.writeFile(path.join(dataDir, 'olx-new-review.json'), mixedContents);
  await assert.rejects(execFileAsync(process.execPath, [refineScript.pathname], { cwd: root }), /Generation mismatch/);
  assert.equal(await fs.readFile(path.join(dataDir, 'olx-new-review.json'), 'utf8'), mixedContents,
    'A mixed source generation must fail without partially overwriting its previous component.');
  assert.equal(await fs.readFile(path.join(dataDir, 'refine-olx-generation.json'), 'utf8'), previousCompletedOutput,
    'A failed next stage must preserve its previous valid completed-output manifest.');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('OLX quality-state refinement regression tests passed.');
