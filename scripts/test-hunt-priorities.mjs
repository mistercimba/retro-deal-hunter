import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { importHuntPriorities } from './import-hunt-priorities.mjs';
import {
  HUNT_PRIORITIES_VERSION,
  normalizeHuntPrioritiesSnapshot,
  normalizeHuntTarget,
  readHuntPriorities
} from './hunt-priorities.mjs';

const fixture = JSON.parse(await fs.readFile(new URL('../test/fixtures/hunt-priorities/valid.json', import.meta.url), 'utf8'));
const normalized = normalizeHuntPrioritiesSnapshot(fixture);
assert.equal(normalized.version, HUNT_PRIORITIES_VERSION);
assert.equal(normalized.mode, 'shadow');
assert.equal(normalized.targets.length, 5);
assert.equal(normalized.targets[0].conditions[0].maxPayEur, 95);
assert.deepEqual(normalized.targets[0].aliases, []);
assert.equal(normalized.targets[0].rolloutPhase, 'C');
assert.equal(normalized.targets[0].matchingMode, 'manual');
assert.equal(normalized.targets[1].fulfillment.groupId, 'nds:pokemon-bw2-one-of');

assert.throws(() => normalizeHuntTarget({
  id: 'NOVO', platform: 'N64', title: 'Paper Mario', priority: 'P1', state: 'active'
}), /NOVO is not a stable identity/);

assert.throws(() => normalizeHuntTarget({
  id: 'n64:paper-mario', platform: 'N64', title: 'Paper Mario', priority: 'HOLD', state: 'active'
}), /priority must be one of/);

assert.throws(() => normalizeHuntTarget({
  id: 'ps1:hold', platform: 'PS1', title: 'Vanishing Point', priority: 'P1', state: 'hold'
}), /must not carry an active P1-P4 priority/);

assert.throws(() => normalizeHuntTarget({
  id: 'n64:bad-price', platform: 'N64', title: 'Bad Price', priority: 'P1', state: 'active',
  conditions: [{ label: 'Loose', maxPayEur: 50, dealTargetEur: 60 }]
}), /dealTargetEur cannot exceed maxPayEur/);

assert.throws(() => normalizeHuntTarget({
  id: 'n64:bad-auto', platform: 'N64', title: 'Bad Auto', priority: 'P1', state: 'active',
  targetType: 'manual', rolloutPhase: 'A', matchingMode: 'automatic'
}), /automatic matching is limited to game\/replacement/);

assert.throws(() => normalizeHuntTarget({
  id: 'n64:bad-phase', platform: 'N64', title: 'Bad Phase', priority: 'P1', state: 'active',
  targetType: 'game', rolloutPhase: 'B', matchingMode: 'automatic'
}), /automatic matching requires rolloutPhase A/);

assert.throws(() => normalizeHuntPrioritiesSnapshot({
  ...fixture,
  targets: [fixture.targets[1]]
}), /fulfillment group .* must contain at least two targets/);

assert.throws(() => normalizeHuntPrioritiesSnapshot({
  ...fixture,
  targets: [fixture.targets[0], { ...fixture.targets[0] }]
}), /duplicate target id/);

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hunt-priorities-'));
const invalidPath = path.join(tempDir, 'invalid.json');
await fs.writeFile(invalidPath, '{"version":999,"targets":[]}');
const failed = await readHuntPriorities(invalidPath);
assert.equal(failed.status, 'disabled');
assert.equal(failed.snapshot, null);
assert.match(failed.error, /unsupported version/);

const missing = await readHuntPriorities(path.join(tempDir, 'missing.json'));
assert.equal(missing.status, 'disabled');
assert.equal(missing.snapshot, null);

const importSource = path.join(tempDir, 'source.json');
const importOutput = path.join(tempDir, 'snapshot.json');
await fs.writeFile(importSource, JSON.stringify(fixture));
const imported = await importHuntPriorities({ inputFile: importSource, outputFile: importOutput });
assert.equal(imported.targets.length, 5);
const importedRaw = JSON.parse(await fs.readFile(importOutput, 'utf8'));
assert.equal(importedRaw.mode, 'shadow');
assert.equal(importedRaw.targets[0].id, 'n64:paper-mario:pal:game');

await fs.writeFile(importSource, JSON.stringify({ ...fixture, mode: 'live' }));
await assert.rejects(() => importHuntPriorities({ inputFile: importSource, outputFile: importOutput }), /only shadow snapshots are allowed/);

const actualRaw = JSON.parse(await fs.readFile(new URL('../config/hunt-priorities.json', import.meta.url), 'utf8'));
const actual = normalizeHuntPrioritiesSnapshot(actualRaw);
assert.equal(actual.mode, 'shadow');
assert.equal(actual.sourceSheet, 'HUNT PRIORITIES');
assert.equal(actual.sourceRowCount, 189);
assert.equal(actual.targets.length, 192);
assert.equal(actual.targets.filter((target) => target.matchingMode === 'automatic').length, 147);
assert.equal(actual.targets.find((target) => target.id === 'n64:paper-mario')?.conditions[0]?.dealTargetEur, 76);
const editionUpgrade = actual.targets.find((target) => target.id === '3ds:the-legend-of-zelda-a-link-between-worlds');
assert.equal(editionUpgrade?.targetType, 'upgrade');
assert.equal(editionUpgrade?.rolloutPhase, 'B');
assert.equal(editionUpgrade?.matchingMode, 'manual');

console.log('hunt priorities contract tests passed');
