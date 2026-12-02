import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { readConsistentGeneration, writeGeneration } from './atomic-write.mjs';
import { readCompletedReview } from './completed-review.mjs';

const execFileAsync = promisify(execFile);
const scripts = path.dirname(new URL(import.meta.url).pathname);
const generatedAt = '2026-08-25T00:00:00.000Z';
const candidate = {
  id: 'handoff-1', title: 'Dino Crisis PS1', description: 'Jogo completo', platform: 'PS1',
  dealType: 'Single', triageVersion: 3, price: 20, effectivePrice: 20, currency: 'EUR',
  rejectReasons: [], url: 'https://www.olx.pt/d/anuncio/handoff-IDtest.html'
};

const packageJson = JSON.parse(await fs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
assert.match(packageJson.scripts.search, /OLX_REVIEW_MANIFEST_PATH=data\/olx-review-generation\.json/,
  'Manual Vinted search must consume the manifest tracking the canonical OLX review.');
assert.match(packageJson.scripts['search:olx'], /OLX_REVIEW_MANIFEST_PATH=data\/refine-olx-generation\.json/,
  'Direct OLX search-to-CeX must explicitly consume the refinement manifest.');
assert.match(packageJson.scripts['enrich:cex'], /OLX_REVIEW_MANIFEST_PATH=data\/olx-review-generation\.json/,
  'Standalone CeX enrichment must consume the canonical OLX review manifest.');

const contract = await fixture();
try {
  const manifest = path.join(contract.data, 'manifest.json');
  const review = path.join(contract.data, 'review.json');
  assert.deepEqual(await readCompletedReview(manifest, review), { items: [] },
    'An entirely unavailable source is treated as empty.');
  await fs.writeFile(manifest, JSON.stringify({ generationId: 'complete' }));
  await assert.rejects(readCompletedReview(manifest, review), /without review component/,
    'A completed manifest with a missing component is corrupt.');
  await fs.rm(manifest);
  await fs.writeFile(review, JSON.stringify({ generationId: 'complete', items: [] }));
  await assert.rejects(readCompletedReview(manifest, review), /without generation manifest/,
    'An unmanifested review component is corrupt.');
  await fs.writeFile(manifest, JSON.stringify({ generationId: 'complete' }));
  assert.deepEqual(await readCompletedReview(manifest, review), { generationId: 'complete', items: [] },
    'A matching completed generation is accepted.');
  await fs.writeFile(review, JSON.stringify({ generationId: 'different', items: [] }));
  await assert.rejects(readCompletedReview(manifest, review), /Generation mismatch/,
    'A mismatched completed generation is corrupt.');
} finally {
  await fs.rm(contract.root, { recursive: true, force: true });
}

async function run(script, args, cwd, env = {}) {
  return execFileAsync(process.execPath, [path.join(scripts, script), ...args], {
    cwd, env: { ...process.env, CEX_MAX_QUERIES: '0', PC_MARKETPLACE_REQUEST_BUDGET: '0', ...env }
  });
}

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-generation-handoff-'));
  const data = path.join(root, 'data');
  await fs.mkdir(data, { recursive: true });
  await fs.mkdir(path.join(root, 'config'), { recursive: true });
  await fs.writeFile(path.join(root, 'config/feedback.json'), JSON.stringify({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  await fs.writeFile(path.join(root, 'previous-seen.json'), JSON.stringify({ ids: {} }));
  return { root, data };
}

async function publishSearch(data, generationId) {
  const meta = { generatedAt, triageVersion: 3 };
  await writeGeneration({
    manifestPath: path.join(data, 'search-olx-generation.json'), generationId,
    json: [
      { path: path.join(data, 'olx-candidates.json'), payload: { meta, items: [candidate] } },
      { path: path.join(data, 'olx-new-review.json'), payload: { meta, items: [candidate] } }
    ]
  });
}

async function publishVintedReview(data, generationId = 'vinted-existing') {
  await writeGeneration({
    manifestPath: path.join(data, 'enrich-new-generation.json'), generationId,
    json: [{
      path: path.join(data, 'new-review.json'),
      payload: { meta: { generatedAt, reviewVersion: 2 }, items: [], deferred: [] }
    }]
  });
}

const production = await fixture();
try {
  await publishVintedReview(production.data);
  await publishSearch(production.data, 'search-A');
  await run('refine-olx-output.mjs', [], production.root);
  const refined = JSON.parse(await fs.readFile(path.join(production.data, 'refine-olx-generation.json')));
  assert.notEqual(refined.generationId, 'search-A', 'refinement publishes generation B');

  await run('resurface-price-drops.mjs', ['olx', path.join(production.root, 'previous-seen.json')], production.root);
  const resurfaced = JSON.parse(await fs.readFile(path.join(production.data, 'resurface-olx-generation.json')));
  assert.notEqual(resurfaced.generationId, refined.generationId, 'price-drop processing publishes generation C');

  const canonicalVintedBefore = await fs.readFile(path.join(production.data, 'new-review.json'), 'utf8');
  const canonicalOlxBefore = await fs.readFile(path.join(production.data, 'olx-new-review.json'), 'utf8');
  await run('enrich-cex-semantic.mjs', [], production.root, {
    OLX_REVIEW_MANIFEST_PATH: path.join(production.data, 'resurface-olx-generation.json')
  });
  assert.equal(await fs.readFile(path.join(production.data, 'new-review.json'), 'utf8'), canonicalVintedBefore,
    'Semantic enrichment must not mutate the canonical Vinted review.');
  assert.equal(await fs.readFile(path.join(production.data, 'olx-new-review.json'), 'utf8'), canonicalOlxBefore,
    'Semantic enrichment must not mutate the canonical OLX review.');
  const completed = await readConsistentGeneration(path.join(production.data, 'enrich-cex-generation.json'), {
    review: path.join(production.data, 'cex-review.json')
  });
  assert.equal(completed.payloads.review.items.length, 1, 'CeX accepts the explicitly handed-off generation C review');
  await fs.access(path.join(production.data, 'deal-shortlist.json'));

  await publishSearch(production.data, 'search-A2');
  await run('refine-olx-output.mjs', [], production.root);
  await assert.rejects(
    run('enrich-cex-semantic.mjs', [], production.root, {
      OLX_REVIEW_MANIFEST_PATH: path.join(production.data, 'resurface-olx-generation.json')
    }),
    /Generation mismatch/,
    'An old resurface manifest C1 must reject a newly refined review B2.'
  );
} finally {
  await fs.rm(production.root, { recursive: true, force: true });
}

const direct = await fixture();
try {
  await publishVintedReview(direct.data);
  await publishSearch(direct.data, 'direct-search-A');
  await run('refine-olx-output.mjs', [], direct.root);
  await run('enrich-cex-semantic.mjs', [], direct.root);
  const completed = await readConsistentGeneration(path.join(direct.data, 'enrich-cex-generation.json'), {
    review: path.join(direct.data, 'cex-review.json')
  });
  assert.equal(completed.payloads.review.items.length, 1, 'Direct refinement-to-CeX uses refinement generation B.');
} finally {
  await fs.rm(direct.root, { recursive: true, force: true });
}

const temporary = await fixture();
try {
  const review = path.join(temporary.data, 'new-review.json');
  const manifest = path.join(temporary.data, 'enrich-new-generation.json');
  await writeGeneration({ manifestPath: manifest, generationId: 'temporary-V-prime', json: [{ path: review, payload: { items: [] } }] });
  await fs.writeFile(manifest, `${JSON.stringify({ version: 1, generationId: 'wrong-temporary-generation' })}\n`);
  await assert.rejects(readCompletedReview(manifest, review), /Generation mismatch/,
    'A semantic temporary payload paired with the wrong temporary manifest must fail.');
} finally {
  await fs.rm(temporary.root, { recursive: true, force: true });
}

console.log('OLX refine/resurface/CeX generation handoff integration tests passed.');
