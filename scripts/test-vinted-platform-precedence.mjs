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
}, 'Zelda NES', 0);

assert.ok(sourceBacked);
assert.equal(sourceBacked.sourcePlatform, 'Super Nintendo', 'search normalization must preserve source platform metadata without a detail request');
assert.deepEqual(sourceBacked.searchMatches, ['Zelda NES']);

const genericSearchOnly = normalizeVintedSearchItem({
  id: 'generic-search-only',
  title: 'Zelda',
  price: { amount: '45.0', currency: 'EUR' },
  condition_title: 'Muito bom',
  url: 'https://www.vinted.pt/items/generic-search-only-zelda'
}, 'Zelda NES', 1);

const trueNes = normalizeVintedSearchItem({
  id: 'true-nes',
  title: 'Zelda II The Adventure of Link NES',
  price: { amount: '60.0', currency: 'EUR' },
  condition_title: 'Bom',
  url: 'https://www.vinted.pt/items/true-nes-zelda-ii'
}, 'Zelda NES', 2);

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
  assert.equal(productionCase.triage.category, 'zelda-snes');
  assert.equal(productionCase.triage.label, 'Zelda SNES');
  assert.equal(productionCase.triage.score, 122, 'SNES must not inherit the NES-only maximum priority');
  assert.equal(productionCase.triage.confidence, 'high');
  assert.match(productionCase.triage.reasons.join(' '), /marketplace metadata/i);
  assert.doesNotMatch(productionCase.triage.warnings.join(' '), /NES inferred from Zelda NES search/i);

  const uncertain = byId.get('generic-search-only');
  assert.ok(uncertain, 'generic search-only Zelda remains visible in the fast lane');
  assert.equal(uncertain.triage.platform, null);
  assert.equal(uncertain.triage.category, 'zelda-unconfirmed');
  assert.equal(uncertain.triage.label, 'Zelda platform unconfirmed');
  assert.equal(uncertain.triage.score, 122);
  assert.equal(uncertain.triage.confidence, 'medium');
  assert.match(uncertain.triage.warnings.join(' '), /platform not explicit/i);

  const positiveNes = byId.get('true-nes');
  assert.ok(positiveNes);
  assert.equal(positiveNes.triage.platform, 'NES');
  assert.equal(positiveNes.triage.category, 'zelda-nes');
  assert.equal(positiveNes.triage.label, 'Zelda NES');
  assert.equal(positiveNes.triage.score, 170);
  assert.equal(positiveNes.triage.confidence, 'high');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Vinted authoritative-platform precedence regression tests passed.');
