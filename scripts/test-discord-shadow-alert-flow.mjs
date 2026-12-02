import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildDiscordShadowAlertFlow,
  classifyDiscordShadowHttpOutcome,
  MAX_SHADOW_ALERT_INTENTS,
  MAX_SHADOW_INPUT_ROWS,
} from './discord-shadow-alert-flow.mjs';

const current = (items) => ({ meta: { status: 'current' }, items });
const olx = { source: 'olx', id: 'fixture-shared', class: '🔥 Strong Deal', title: 'PRIVATE FIXTURE TITLE', url: 'https://fixture.invalid/item', seller: 'private' };
const vinted = { source: 'vinted', id: 'fixture-shared', class: '🔥 GRANDA BLAST', title: 'PRIVATE FIXTURE TITLE', payload: { token: 'private' } };

const flow = buildDiscordShadowAlertFlow(current([olx, vinted, { ...olx }]));
const existingHandoff = {
  schemaVersion: 1, readOnly: true, sendEnabled: false, sourceOutput: 'data/deal-shortlist.json',
  intents: [
    { source: 'olx', listingId: 'fixture-existing', finalClassification: '🔥 Strong Deal' },
    { source: 'vinted', listingId: 'fixture-existing', finalClassification: '🔥 GRANDA BLAST' },
  ],
};
assert.deepEqual(buildDiscordShadowAlertFlow(existingHandoff).intents.map(({ source, listingKeyHash }) =>
  ({ source, listingKeyHash })), [
  { source: 'olx', listingKeyHash: createHash('sha256').update(JSON.stringify(['olx', 'fixture-existing'])).digest('hex').slice(0, 16) },
  { source: 'vinted', listingKeyHash: createHash('sha256').update(JSON.stringify(['vinted', 'fixture-existing'])).digest('hex').slice(0, 16) },
]);
assert.equal(buildDiscordShadowAlertFlow({ ...existingHandoff, sendEnabled: true }).intents.length, 0);
assert.deepEqual(flow.intents.map(({ source, listingKeyHash, finalClassification }) =>
  ({ source, listingKeyHash, finalClassification })), [
  { source: 'olx', listingKeyHash: createHash('sha256').update(JSON.stringify(['olx', 'fixture-shared'])).digest('hex').slice(0, 16), finalClassification: '🔥 Strong Deal' },
  { source: 'vinted', listingKeyHash: createHash('sha256').update(JSON.stringify(['vinted', 'fixture-shared'])).digest('hex').slice(0, 16), finalClassification: '🔥 GRANDA BLAST' },
]);
assert.equal(flow.intents[0].intentKey, buildDiscordShadowAlertFlow(current([olx])).intents[0].intentKey);
assert.notEqual(flow.intents[0].listingKeyHash, flow.intents[1].listingKeyHash);
assert.match(flow.intents[0].intentKey, /^[a-f0-9]{64}$/);
assert.equal(flow.duplicateRows, 1);
assert.equal(flow.readOnly, true);
assert.equal(flow.sendEnabled, false);
assert.equal(flow.qualifyingSample, true);
assert.deepEqual(flow.acknowledgement, { outcome: 'not-attempted-shadow', http2xxAt: null });
assert.deepEqual(flow.sourceCounts, { olx: 1, vinted: 1 });
assert.equal(JSON.stringify(flow).includes('fixture-shared'), false);
assert.equal(JSON.stringify(flow).includes('fixture-existing'), false);
assert.equal(JSON.stringify(flow).includes('PRIVATE FIXTURE TITLE'), false);
assert.equal(JSON.stringify(flow).includes('fixture.invalid'), false);
assert.equal(JSON.stringify(flow).includes('private'), false);
assert.equal(JSON.stringify(flow).includes('token'), false);

// Same marketplace identity with contradictory final classes fails closed for that identity.
const conflict = buildDiscordShadowAlertFlow(current([
  olx, { ...olx, class: '🔥 GRANDA BLAST' },
]));
assert.equal(conflict.intents.length, 0);
assert.equal(conflict.conflictingIdentities, 1);
assert.equal(conflict.qualifyingSample, false);

// Existing final classes only; early classifications and unknown sources never become intents.
assert.equal(buildDiscordShadowAlertFlow(current([
  { source: 'olx', id: 'watch', class: '👀 Watch' },
  { source: 'olx', id: 'pass', class: 'Pass' },
  { source: 'other', id: 'bad', class: '🔥 Strong Deal' },
])).intents.length, 0);
assert.equal(buildDiscordShadowAlertFlow({ meta: { status: 'stale' }, items: [olx] }).intents.length, 0);
assert.equal(buildDiscordShadowAlertFlow({ meta: { status: 'current' }, items: Array(MAX_SHADOW_INPUT_ROWS + 1).fill(olx) }).reason,
  'input-cap-exceeded');
assert.equal(buildDiscordShadowAlertFlow(current([{ source: 'olx', id: ' ', class: '🔥 Strong Deal' }])).reason,
  'eligible-row-invalid');

const tenPlus = Array.from({ length: MAX_SHADOW_ALERT_INTENTS + 3 }, (_, i) => ({
  source: i % 2 ? 'vinted' : 'olx', id: `fixture-${i}`, class: '🔥 Strong Deal',
}));
const bounded = buildDiscordShadowAlertFlow(current(tenPlus));
assert.equal(bounded.intents.length, MAX_SHADOW_ALERT_INTENTS);
assert.equal(bounded.deferredByCap, 3);
assert.equal(bounded.inputRows, tenPlus.length);

// The acknowledgement model accepts only valid HTTP 2xx and never changes state itself.
for (const status of [200, 204, 299]) {
  assert.deepEqual(classifyDiscordShadowHttpOutcome(status, '2026-09-25T12:00:00Z'), {
    acknowledged: true, outcome: 'http-2xx', http2xxAt: '2026-09-25T12:00:00.000Z',
  });
}
for (const status of [null, 0, 199, 300, 302, 400, 429, 500]) {
  assert.deepEqual(classifyDiscordShadowHttpOutcome(status, '2026-09-25T12:00:00Z'), {
    acknowledged: false, outcome: 'pending', http2xxAt: null,
  });
}
assert.equal(classifyDiscordShadowHttpOutcome(204, null).acknowledged, false);

// CLI creates only an ephemeral caller-selected output; it logs aggregates, not identifiers.
const temp = await mkdtemp(path.join(os.tmpdir(), 'discord-shadow-flow-'));
try {
  const inputPath = path.join(temp, 'shortlist.json');
  const outputPath = path.join(temp, 'intents.json');
  const inputText = JSON.stringify(current([olx, vinted]));
  await writeFile(inputPath, inputText);
  const scriptPath = fileURLToPath(new URL('./discord-shadow-alert-flow.mjs', import.meta.url));
  const githubOutputPath = path.join(temp, 'github-output.txt');
  const result = spawnSync(process.execPath, [scriptPath, inputPath, outputPath], {
    encoding: 'utf8', env: {
      ...process.env, GITHUB_OUTPUT: githubOutputPath,
      GITHUB_STEP_SUMMARY: path.join(temp, 'summary.md'),
      UPSTREAM_RUN_ID: 'fixture-run-100',
      UPSTREAM_EVENT: 'schedule',
      UPSTREAM_WORKFLOW: 'OLX Retro Search',
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.includes('fixture-shared'), false);
  assert.equal(result.stdout.includes('PRIVATE FIXTURE TITLE'), false);
  assert.match(result.stdout, /2 intents \(OLX 1, Vinted 1\)/);
  assert.equal(await readFile(inputPath, 'utf8'), inputText);
  assert.match(await readFile(githubOutputPath, 'utf8'), /intent_count=2/);
  assert.match(await readFile(githubOutputPath, 'utf8'), /source_olx=1/);
  assert.match(await readFile(githubOutputPath, 'utf8'), /source_vinted=1/);
  const manifest = JSON.parse(await readFile(outputPath, 'utf8'));
  assert.equal(manifest.sendEnabled, false);
  assert.equal(manifest.acknowledgement.http2xxAt, null);
  assert.equal(manifest.intents.length, 2);
  assert.equal(manifest.qualifyingSample, true);
  assert.equal(JSON.stringify(manifest).includes('fixture-shared'), false);
  assert.equal(JSON.stringify(manifest).includes('PRIVATE FIXTURE TITLE'), false);
  assert.equal(JSON.stringify(manifest).includes('fixture.invalid'), false);
  const summary = await readFile(path.join(temp, 'summary.md'), 'utf8');
  assert.match(summary, /Producer workflow: OLX Retro Search/);
  assert.match(summary, /Producer event: schedule/);
  assert.match(summary, /Intents: 2 \(OLX 1, Vinted 1\)/);
  assert.match(summary, /Qualifying positive-intent sample: true/);
  assert.equal(summary.includes('fixture-shared'), false);
  assert.equal(summary.includes('PRIVATE FIXTURE TITLE'), false);
  assert.equal(summary.includes('fixture.invalid'), false);
  assert.match(await readFile(githubOutputPath, 'utf8'), /qualifying_sample=true/);
  assert.deepEqual((await readdir(temp)).filter(name => /state|notification/i.test(name)), []);
} finally {
  await rm(temp, { recursive: true, force: true });
}

const {
  classifyDiscordShadowProducerRun,
  ATTESTED_EXTERNAL_SCHEDULER_RUN,
} = await import('./discord-shadow-run-eligibility.mjs');

const sampleRun = {
  id: 36179076104, name: 'Vinted Retro Search', event: 'workflow_dispatch',
  head_branch: 'main', head_sha: ATTESTED_EXTERNAL_SCHEDULER_RUN.headSha,
  workflow_id: ATTESTED_EXTERNAL_SCHEDULER_RUN.workflowId, conclusion: 'success',
  run_attempt: 1, actor: { login: 'mistercimba' }, triggering_actor: { login: 'mistercimba' },
  created_at: '2026-09-25T19:20:30Z', run_started_at: '2026-09-25T19:20:30Z',
  updated_at: '2026-09-25T19:25:33Z',
};
const currentRunState = {
  version: 1, status: 'success', triggerSource: 'external_scheduler',
  completedAt: '2026-09-25T19:25:21.331Z', runId: '36179076104',
};
const previousRunState = {
  version: 1, status: 'success', triggerSource: 'external_scheduler',
  completedAt: '2026-09-25T07:24:34.731Z', runId: '36107139014',
};
assert.deepEqual(classifyDiscordShadowProducerRun({
  run: sampleRun, currentState: currentRunState, previousState: previousRunState,
}), { accepted: true, reason: 'attested-external-scheduler-dispatch' });
assert.equal(classifyDiscordShadowProducerRun({
  run: { ...sampleRun, id: 999 }, currentState: currentRunState, previousState: previousRunState,
}).accepted, false, 'an arbitrary workflow_dispatch cannot qualify');
assert.equal(classifyDiscordShadowProducerRun({
  run: sampleRun, currentState: { ...currentRunState, triggerSource: 'manual' }, previousState: previousRunState,
}).accepted, false, 'manual triggerSource is rejected');
assert.equal(classifyDiscordShadowProducerRun({
  run: sampleRun, currentState: currentRunState, previousState: { ...previousRunState, completedAt: '2026-09-25T19:10:00Z' },
}).accepted, false, 'a recent prior success is rejected');
assert.equal(classifyDiscordShadowProducerRun({
  run: { ...sampleRun, conclusion: 'failure' }, currentState: currentRunState, previousState: previousRunState,
}).accepted, false, 'unsuccessful producer runs are rejected');
assert.equal(classifyDiscordShadowProducerRun({
  run: { ...sampleRun, head_branch: 'feature/test' }, currentState: currentRunState, previousState: previousRunState,
}).accepted, false, 'non-main producer runs are rejected');
assert.deepEqual(classifyDiscordShadowProducerRun({
  run: { ...sampleRun, id: 7, event: 'schedule' },
}), { accepted: true, reason: 'native-schedule' });

// The natural shadow validation workflow was retired on 2026-12-02 (it timed out on every run
// and only re-validated what Discord Natural Alert Delivery already qualifies).
process.stdout.write('Discord shadow alert flow deterministic tests passed.\n');
