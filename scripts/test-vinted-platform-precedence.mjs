import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { normalizeVintedSearchItem } from './vinted-search-item.mjs';

const execFileAsync = promisify(execFile);
const triageScript = fileURLToPath(new URL('./triage.mjs', import.meta.url));

const sourceBacked = normalizeVintedSearchItem({
  id: '9934044138',
  title: 'Zelda',
  price: { amount: '50.0', currency: 'EUR' },
  condition_title: 'Bom',
  platform: { title: 'Super Nintendo' },
  url: 'https://www.vinted.pt/items/9934044138-zelda'
}, 'NES', 0);

assert.ok(sourceBacked);
assert.equal(sourceBacked.sourcePlatform, 'Super Nintendo', 'search normalization must preserve source platform metadata without a detail request');
assert.deepEqual(sourceBacked.searchMatches, ['NES']);

const genericSearchOnly = normalizeVintedSearchItem({
  id: 'generic-search-only',
  title: 'Zelda',
  price: { amount: '45.0', currency: 'EUR' },
  condition_title: 'Muito bom',
  url: 'https://www.vinted.pt/items/generic-search-only-zelda'
}, 'NES', 1);

const trueNes = normalizeVintedSearchItem({
  id: 'true-nes',
  title: 'Zelda II The Adventure of Link NES',
  price: { amount: '60.0', currency: 'EUR' },
  condition_title: 'Bom',
  url: 'https://www.vinted.pt/items/true-nes-zelda-ii'
}, 'NES', 2);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'vinted-platform-precedence-'));
try {
  await fs.mkdir(path.join(root, 'data'), { recursive: true });
  await fs.mkdir(path.join(root, 'config'), { recursive: true });

  const payload = {
    meta: {
      generatedAt: '2026-09-10T07:21:20.532Z',
      uniqueListings: 3,
      newCount: 3
    },
    items: [sourceBacked, genericSearchOnly, trueNes]
  };
  await fs.writeFile(path.join(root, 'data', 'latest.json'), JSON.stringify(payload));
  await fs.writeFile(path.join(root, 'data', 'new.json'), JSON.stringify(payload));
  await fs.writeFile(path.join(root, 'config', 'feedback.json'), JSON.stringify({
    version: 1,
    listings: {},
    sellers: {},
    wantedTargets: []
  }));

  await execFileAsync(process.execPath, [triageScript], { cwd: root });
  const triaged = JSON.parse(await fs.readFile(path.join(root, 'data', 'new-candidates.json'), 'utf8'));
  const byId = new Map(triaged.items.map((item) => [String(item.id), item]));

  const productionCase = byId.get('9934044138');
  assert.ok(productionCase, 'the production-shaped Zelda listing remains discoverable');
  assert.equal(productionCase.triage.platform, 'SNES');
  assert.equal(productionCase.triage.category, 'snes');
  assert.equal(productionCase.triage.label, 'SNES');
  assert.equal(productionCase.triage.score, 70, 'a Zelda title gets the ordinary single-game score (#42)');
  assert.equal(productionCase.triage.confidence, 'high');
  assert.match(productionCase.triage.reasons.join(' '), /marketplace metadata/i);

  assert.equal(byId.has('generic-search-only'), false,
    'a title without a console is dropped for Zelda like for any other game (#42)');

  const positiveNes = byId.get('true-nes');
  assert.ok(positiveNes);
  assert.equal(positiveNes.triage.platform, 'NES');
  assert.equal(positiveNes.triage.category, 'nes');
  assert.equal(positiveNes.triage.label, 'NES');
  assert.equal(positiveNes.triage.score, 70);
  assert.equal(positiveNes.triage.confidence, 'high');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Vinted authoritative-platform precedence regression tests passed.');
