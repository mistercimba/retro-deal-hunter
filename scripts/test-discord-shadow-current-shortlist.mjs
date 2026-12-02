import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inputPath = path.join(root, 'data/deal-shortlist.json');
const projectorPath = path.join(root, 'scripts/prepare-discord-shadow-intents.mjs');
const originalInput = await readFile(inputPath);
const payload = JSON.parse(originalInput.toString('utf8'));

assert.equal(payload?.meta?.status, 'current', 'checked-in shortlist must be current');
assert.ok(Array.isArray(payload.items), 'checked-in shortlist must contain an items array');

const tempDirectory = await mkdtemp(path.join(os.tmpdir(), 'discord-shadow-current-shortlist-'));
try {
  const manifestPath = path.join(tempDirectory, 'intents.json');
  const result = spawnSync(process.execPath, [projectorPath, inputPath, manifestPath], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, 'read-only projector must run successfully');
  assert.match(result.stdout, /sending disabled/, 'projector must report its send gate as disabled');

  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.readOnly, true);
  assert.equal(manifest.sendEnabled, false);
  assert.equal(manifest.sourceOutput, 'data/deal-shortlist.json');
  assert.ok(Array.isArray(manifest.intents));
  assert.ok(manifest.intents.length <= 10, 'handoff must stay within its 10-intent ceiling');

  const identities = new Set();
  for (const intent of manifest.intents) {
    assert.ok(['olx', 'vinted'].includes(intent.source), 'intent must retain an allowed independent source');
    assert.ok(['🔥 Strong Deal', '🔥 GRANDA BLAST'].includes(intent.finalClassification),
      'intent must retain an already-final eligible classification');
    assert.ok(typeof intent.listingId === 'string' && intent.listingId.length > 0,
      'intent must contain a listing identity');
    const identity = JSON.stringify([intent.source, intent.listingId]);
    assert.ok(!identities.has(identity), 'source-qualified listing identities must be unique');
    identities.add(identity);
    assert.deepEqual(Object.keys(intent).sort(), ['finalClassification', 'listingId', 'source']);
    assert.ok(!result.stdout.includes(intent.listingId), 'projector must not print listing IDs');
  }

  const afterInput = await readFile(inputPath);
  assert.ok(originalInput.equals(afterInput), 'projection must not modify the checked-in shortlist');
  process.stdout.write(`Current shortlist no-send projection passed: ${payload.items.length} source rows, ${manifest.intents.length} intents; no listing IDs emitted.\n`);
} finally {
  await rm(tempDirectory, { recursive: true, force: true });
}

