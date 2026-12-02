import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = await readFile(path.join(root, '.github/workflows/discord-shadow-canary.yml'), 'utf8');
const projector = await readFile(path.join(root, 'scripts/prepare-discord-shadow-intents.mjs'), 'utf8');
const runbook = await readFile(path.join(root, 'docs/REALTIME_ALERTS_NOSEND_INVOCATION.md'), 'utf8');
const evidence = await readFile(path.join(root, 'docs/REALTIME_ALERTS_NOSEND_INVOCATION_EVIDENCE.md'), 'utf8');
const roadmap = await readFile(path.join(root, 'docs/ROADMAP.md'), 'utf8');

const triggerBlock = workflow.match(/^on:\n([\s\S]*?)^permissions:/m)?.[1]?.trim();
assert.ok(triggerBlock.startsWith('workflow_dispatch:'), 'workflow remains manual-only');
assert.match(triggerBlock, /send_enabled:[\s\S]*?default: false/);
assert.match(triggerBlock, /send_confirmation:[\s\S]*?default: NO_SEND/);
assert.match(workflow, /EXPECTED_REF:\s*refs\/heads\/main/);
assert.match(workflow, /Required Discord shadow Environment is unavailable; refusing to continue/);
assert.match(workflow, /\$API_URL\/repos\/\$REPOSITORY\/environments\/\$ENVIRONMENT_NAME/);
assert.match(workflow, /environment:\n\s+name: discord-shadow-canary/);
assert.match(workflow, /INPUT_PATH:\s*data\/deal-shortlist\.json/);
assert.match(workflow, /OUTPUT_PATH:\s*\$\{\{ runner\.temp \}\}\/discord-shadow-intents\.json/);
assert.match(workflow, /run: node scripts\/prepare-discord-shadow-intents\.mjs/);
const deliveryStep = workflow.slice(workflow.indexOf('- name: Deliver bounded alerts'));
assert.match(deliveryStep, /if: inputs\.send_enabled == true && inputs\.send_confirmation == 'AUTHORIZE_DISCORD_SHADOW_SEND'/);
assert.match(deliveryStep, /DISCORD_SHADOW_WEBHOOK_URL: \$\{\{ secrets\.DISCORD_SHADOW_WEBHOOK_URL \}\}/);
assert.match(deliveryStep, /run: node scripts\/discord-shadow-canary\.mjs/);
assert.doesNotMatch(workflow.slice(0, workflow.indexOf('- name: Deliver bounded alerts')), /DISCORD_SHADOW_WEBHOOK_URL|secrets\./);
assert.doesNotMatch(workflow, /actions\/upload-artifact|git push|notification-state\.json/);
assert.equal((workflow.match(/\bcurl\b/g) || []).length, 1,
  'only workflow network operation is the read-only GitHub Environment preflight');

assert.match(projector, /MAX_DISCORD_SHADOW_INTENTS = 10/);
assert.match(projector, /DISCORD_SHADOW_SEND_ENABLED = false/);
assert.match(projector, /readOnly: true/);
assert.match(projector, /sendEnabled: DISCORD_SHADOW_SEND_ENABLED/);

for (const required of [
  'Foi executada exatamente **uma invocação manual no-send**',
  'run `36121134773`',
  '`4c5a0a238dd418b9b1b079780bf94af31bb1119b`',
  'Preflight read-only do Environment `discord-shadow-canary`: sucesso.',
  '0 intents total (OLX 0, Vinted 0)',
  '`sendEnabled: false`',
  'Não repetir a invocação',
  'Não foram lidos nem alterados secrets',
]) assert.ok(runbook.includes(required), 'runbook states: ' + required);

for (const required of [
  '36121134773',
  '4c5a0a238dd418b9b1b079780bf94af31bb1119b',
  '0 total',
  'Intents OLX',
  'Intents Vinted',
  '`sendEnabled` | `false`',
  'Preflight read-only do Environment',
  'não se registam listing IDs',
]) assert.ok(evidence.includes(required), 'evidence records only aggregates: ' + required);
assert.doesNotMatch(evidence, /listingId\s*:/i);
assert.doesNotMatch(evidence, /DISCORD_SHADOW_WEBHOOK_URL|discord(?:app)?\.com\/api\/webhooks/i,
  'evidence contains no secret reference or private destination URL');

assert.equal((roadmap.match(/^## NEXT ACTION$/gm) ?? []).length, 1,
  'roadmap retains exactly one NEXT ACTION');
const start = roadmap.indexOf('## NEXT ACTION');
const end = roadmap.indexOf('\n# ACTION QUEUE', start);
assert.ok(end > start, 'roadmap action queue follows NEXT ACTION');
const completedEvidence = roadmap.slice(roadmap.indexOf('## COMPLETED — observer'), start);
for (const required of [
  '### First observer validation',
  '0 intents total (OLX 0, Vinted 0)',
  'aggregate-only / zero-intent',
  'successful native schedule',
  'workflow_dispatch',
  '5,000 rows',
  '10 intents',
  'source-qualified hashes',
  'aggregate counts',
  'sendEnabled=false',
  'no marketplace or Discord HTTP',
  'no `notification-state`',
]) assert.ok(completedEvidence.includes(required), 'roadmap completed evidence records: ' + required);

const deliveryStart = roadmap.indexOf('## COMPLETED — bounded natural Discord delivery');
const deliveryEnd = roadmap.indexOf('\n## MAINTENANCE', deliveryStart);
assert.ok(deliveryStart >= 0 && deliveryEnd > deliveryStart);
const deliveryEvidence = roadmap.slice(deliveryStart, deliveryEnd);
for (const required of [
  'Wire bounded Discord alerts to natural OLX and Vinted runs',
  'readiness remains NOT READY pending measured HTTP 2xx delivery',
  '19 current final-shortlist snapshots',
  '1,126 evaluated listing rows',
  'Three rows across all surfaced classes had `shouldNotify=true`',
  'at most one final Strong Deal/GRANDA BLAST intent',
  'acknowledgement is recorded only after HTTP 2xx',
  'Non-2xx, timeouts and uncertain outcomes are not retried',
  'no dispatch or live Discord request is part of development or checks',
  'HTTP 2xx latency is currently unmeasured',
]) assert.ok(deliveryEvidence.includes(required), 'roadmap historical Discord evidence states: ' + required);

process.stdout.write('Discord shadow manual no-send contract tests passed.\n');

const runtimeAudit = await readFile(path.join(root, 'docs/REALTIME_ALERTS_NATURAL_VOLUME_RUNTIME_AUDIT.md'), 'utf8');
assert.match(runtimeAudit, /stop treating 20 per lane as a prerequisite/);
assert.match(runtimeAudit, /realtime readiness remains NOT ESTABLISHED/);
