import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildDiscordShadowIntentHandoff,
  DISCORD_SHADOW_SEND_ENABLED,
  MAX_DISCORD_SHADOW_INTENTS,
} from './prepare-discord-shadow-intents.mjs';

const current = (items) => ({ meta: { status: 'current' }, items });
const strongOlx = { source: 'olx', id: 'fixture-olx-1', class: '🔥 Strong Deal', title: 'synthetic title', url: 'https://invalid.example', seller: 'fixture', images: ['fixture'], score: 99 };
const blastVinted = { source: 'vinted', id: 'fixture-vinted-1', class: '🔥 GRANDA BLAST', title: 'synthetic title', url: 'https://invalid.example', payload: { marker: 'fixture' } };

// Final Strong and GRANDA BLAST classes are preserved as identity-only intents.
assert.deepEqual(buildDiscordShadowIntentHandoff(current([strongOlx, blastVinted])), [
  { source: 'olx', listingId: 'fixture-olx-1', finalClassification: '🔥 Strong Deal' },
  { source: 'vinted', listingId: 'fixture-vinted-1', finalClassification: '🔥 GRANDA BLAST' },
]);

// Invalid/early classes, source names, and missing identities never pass the projection.
assert.deepEqual(buildDiscordShadowIntentHandoff(current([
  { source: 'olx', id: 'watch', class: '👀 Watch' },
  { source: 'vinted', id: 'pass', class: 'Pass' },
  { source: 'other', id: 'source', class: '🔥 Strong Deal' },
  { source: 'olx', class: '🔥 GRANDA BLAST' },
  { source: 'vinted', id: '   ', class: '🔥 Strong Deal' },
  { source: 'vinted', id: 'unknown', class: 'not-final' },
])), []);

// Dedupe is source-qualified: same-source duplicates coalesce, cross-source IDs remain distinct.
assert.deepEqual(buildDiscordShadowIntentHandoff(current([
  { source: 'olx', id: 'shared', class: '🔥 Strong Deal' },
  { source: 'olx', id: 'shared', class: '🔥 GRANDA BLAST' },
  { source: 'vinted', id: 'shared', class: '🔥 Strong Deal' },
])), [
  { source: 'olx', listingId: 'shared', finalClassification: '🔥 Strong Deal' },
  { source: 'vinted', listingId: 'shared', finalClassification: '🔥 Strong Deal' },
]);

// Empty and stale input produce an empty handoff; cap preserves source shortlist ordering.
assert.deepEqual(buildDiscordShadowIntentHandoff(current([])), []);
assert.deepEqual(buildDiscordShadowIntentHandoff({ meta: { status: 'stale' }, items: [strongOlx] }), []);
const tenPlus = Array.from({ length: MAX_DISCORD_SHADOW_INTENTS + 1 }, (_, i) => ({
  source: i % 2 ? 'vinted' : 'olx', id: `fixture-${i}`, class: '🔥 Strong Deal',
}));
assert.equal(buildDiscordShadowIntentHandoff(current(tenPlus)).length, MAX_DISCORD_SHADOW_INTENTS);
assert.equal(DISCORD_SHADOW_SEND_ENABLED, false);

// Projection is an allowlist: private listing fields never enter the manifest.
const projected = buildDiscordShadowIntentHandoff(current([strongOlx]));
assert.deepEqual(Object.keys(projected[0]).sort(), ['finalClassification', 'listingId', 'source']);
assert.equal(JSON.stringify(projected).includes('synthetic title'), false);
assert.equal(JSON.stringify(projected).includes('invalid.example'), false);
assert.equal(JSON.stringify(projected).includes('seller'), false);
assert.equal(JSON.stringify(projected).includes('images'), false);
assert.equal(JSON.stringify(projected).includes('marker'), false);

// The CLI reads the existing report unchanged and writes only a separate temp handoff.
const temp = await mkdtemp(path.join(os.tmpdir(), 'discord-shadow-handoff-'));
try {
  const inputPath = path.join(temp, 'shortlist.json');
  const outputPath = path.join(temp, 'handoff.json');
  const inputText = JSON.stringify(current([strongOlx, blastVinted]));
  await writeFile(inputPath, inputText);
  const scriptPath = fileURLToPath(new URL('./prepare-discord-shadow-intents.mjs', import.meta.url));
  const relativeScriptPath = path.relative(process.cwd(), scriptPath);
  const result = spawnSync(process.execPath, [relativeScriptPath, inputPath, outputPath], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /sending disabled/);
  assert.equal(await readFile(inputPath, 'utf8'), inputText);
  const manifest = JSON.parse(await readFile(outputPath, 'utf8'));
  assert.deepEqual(manifest, {
    schemaVersion: 1,
    readOnly: true,
    sendEnabled: false,
    sourceOutput: 'data/deal-shortlist.json',
    intents: [
      { source: 'olx', listingId: 'fixture-olx-1', finalClassification: '🔥 Strong Deal' },
      { source: 'vinted', listingId: 'fixture-vinted-1', finalClassification: '🔥 GRANDA BLAST' },
    ],
  });
  assert.equal(JSON.stringify(manifest).includes('synthetic title'), false);
  assert.equal(JSON.stringify(manifest).includes('invalid.example'), false);

  const workflowPath = path.resolve('.github/workflows/discord-shadow-canary.yml');
  const workflow = await readFile(workflowPath, 'utf8');
  const sharedEnrichment = await readFile(path.resolve('scripts/enrich-cex-semantic.mjs'), 'utf8');
  assert.match(sharedEnrichment, /path\.join\(DATA_DIR, 'new-review\.json'\)/);
  assert.match(sharedEnrichment, /path\.join\(DATA_DIR, 'olx-new-review\.json'\)/);
  const roadmap = await readFile(path.resolve('docs/ROADMAP.md'), 'utf8');
  assert.equal((roadmap.match(/^## NEXT ACTION$/gm) || []).length, 1);
  assert.match(workflow, /data\/deal-shortlist\.json/);
  assert.match(workflow, /runner\.temp/);
  assert.match(workflow, /prepare-discord-shadow-intents\.mjs/);
  const deliveryStep = workflow.slice(workflow.indexOf('- name: Deliver bounded alerts'));
  assert.match(deliveryStep, /if: inputs\.send_enabled == true && inputs\.send_confirmation == 'AUTHORIZE_DISCORD_SHADOW_SEND'/);
  assert.match(deliveryStep, /DISCORD_SHADOW_WEBHOOK_URL: \$\{\{ secrets\.DISCORD_SHADOW_WEBHOOK_URL \}\}/);
  assert.doesNotMatch(workflow.slice(0, workflow.indexOf('- name: Deliver bounded alerts')), /discord-shadow-canary\.mjs|DISCORD_SHADOW_WEBHOOK_URL|secrets\./);
  assert.doesNotMatch(workflow, /search\.olx|vinted\.(?:pt|com)|workflow_run/);
} finally {
  await rm(temp, { recursive: true, force: true });
}

process.stdout.write('Discord shadow read-only intent handoff tests passed.\n');

