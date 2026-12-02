import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  AGGREGATE_TIMEOUT_MS,
  DISCORD_SHADOW_ENVIRONMENT,
  MAX_ALERTS_PER_RUN,
  PER_REQUEST_TIMEOUT_MS,
  SEND_CONFIRMATION,
  deliverDiscordShadowAlerts,
} from './discord-shadow-canary.mjs';
import { buildDiscordShadowAlertFlow } from './discord-shadow-alert-flow.mjs';
import { buildDiscordShadowPayload } from './render-discord-shadow-payload.mjs';

const testWebhook = ['https:', '', 'discord.com', 'api', 'webhooks', 'fixture', 'fixture'].join('/');
const baseEnv = {
  GITHUB_RUN_ATTEMPT: '1',
  DISCORD_SHADOW_CANARY_ENVIRONMENT: DISCORD_SHADOW_ENVIRONMENT,
  DISCORD_SHADOW_WEBHOOK_URL: testWebhook,
  DISCORD_SHADOW_SEND_ENABLED: 'false',
  DISCORD_SHADOW_SEND_CONFIRMATION: '',
};
const silentFetch = async () => { throw new Error('transport must not be called'); };

for (const [env, expected] of [
  [{ ...baseEnv, DISCORD_SHADOW_CANARY_ENVIRONMENT: '' }, /Environment identity/],
  [{ ...baseEnv, DISCORD_SHADOW_WEBHOOK_URL: '' }, /secret is unavailable/],
  [{ ...baseEnv, DISCORD_SHADOW_WEBHOOK_URL: 'not-a-url' }, /valid Discord endpoint/],
  [{ ...baseEnv, DISCORD_SHADOW_WEBHOOK_URL: ['http:', '', 'discord.com', 'api', 'webhooks', 'x', 'y'].join('/') }, /valid Discord endpoint/],
]) {
  await assert.rejects(() => deliverDiscordShadowAlerts({
    alerts: [], env, fetchImpl: silentFetch,
  }), expected);
}

let networkCalls = 0;
const closedGate = await deliverDiscordShadowAlerts({
  alerts: [{ content: 'synthetic fixture only' }],
  env: baseEnv,
  fetchImpl: async () => { networkCalls += 1; return { status: 204 }; },
});
assert.deepEqual(closedGate, { outcome: 'send-gate-closed', attempts: 0, statuses: [] });
assert.equal(networkCalls, 0, 'the default false gate makes no HTTP call');

const wrongConfirmation = await deliverDiscordShadowAlerts({
  alerts: [{ content: 'synthetic fixture only' }],
  env: { ...baseEnv, DISCORD_SHADOW_SEND_ENABLED: 'true', DISCORD_SHADOW_SEND_CONFIRMATION: 'wrong' },
  fetchImpl: async () => { networkCalls += 1; return { status: 204 }; },
});
assert.equal(wrongConfirmation.outcome, 'send-gate-closed');
assert.equal(networkCalls, 0, 'a single gate cannot enable sending');

const overflowAlerts = Array.from({ length: MAX_ALERTS_PER_RUN + 1 }, () => ({ content: 'synthetic fixture only' }));
await assert.rejects(() => deliverDiscordShadowAlerts({
  alerts: overflowAlerts,
  env: { ...baseEnv, DISCORD_SHADOW_SEND_ENABLED: 'true', DISCORD_SHADOW_SEND_CONFIRMATION: SEND_CONFIRMATION },
  fetchImpl: async () => { networkCalls += 1; return { status: 204 }; },
}), /exceeds 10 alerts/);
assert.equal(networkCalls, 0, 'over-limit batches fail before HTTP');

const enabledEnv = {
  ...baseEnv,
  DISCORD_SHADOW_SEND_ENABLED: 'true',
  DISCORD_SHADOW_SEND_CONFIRMATION: SEND_CONFIRMATION,
};

await assert.rejects(() => deliverDiscordShadowAlerts({
  alerts: [{ content: 'fixture only' }],
  env: { ...enabledEnv, GITHUB_RUN_ATTEMPT: '2' },
  fetchImpl: async () => { networkCalls += 1; return { status: 204 }; },
}), /workflow rerun is not permitted/);
assert.equal(networkCalls, 0, 'a GitHub workflow rerun is blocked before transport');
const ten = await deliverDiscordShadowAlerts({
  alerts: Array.from({ length: MAX_ALERTS_PER_RUN }, () => ({ content: 'synthetic fixture only' })),
  env: enabledEnv,
  fetchImpl: async (_url, init) => {
    networkCalls += 1;
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal instanceof AbortSignal);
    assert.ok(JSON.parse(init.body).content);
    return { status: 204 };
  },
});
assert.equal(ten.outcome, 'delivered');
assert.equal(ten.attempts, 10);
assert.equal(networkCalls, 10);
assert.equal(PER_REQUEST_TIMEOUT_MS, 3_000);
assert.equal(AGGREGATE_TIMEOUT_MS, 30_000);

for (const status of [199, 300, 302, 400, 429, 500]) {
  let calls = 0;
  await assert.rejects(() => deliverDiscordShadowAlerts({
    alerts: [{ content: 'synthetic fixture only' }, { content: 'must not be sent' }],
    env: enabledEnv,
    fetchImpl: async () => { calls += 1; return { status }; },
  }), new RegExp(`HTTP ${status}; batch stopped`));
  assert.equal(calls, 1, `HTTP ${status} stops the batch immediately`);
}

let networkFailureCalls = 0;
await assert.rejects(() => deliverDiscordShadowAlerts({
  alerts: [{ content: 'synthetic fixture only' }, { content: 'must not be sent' }],
  env: enabledEnv,
  fetchImpl: async () => { networkFailureCalls += 1; throw new Error('private transport details'); },
}), /HTTP request failed; batch stopped/);
assert.equal(networkFailureCalls, 1, 'network failure stops the batch immediately');

let fakeTime = 0;
let aggregateCalls = 0;
await assert.rejects(() => deliverDiscordShadowAlerts({
  alerts: [{ content: 'first' }, { content: 'second' }, { content: 'must not be sent' }],
  env: enabledEnv,
  now: () => fakeTime,
  fetchImpl: async () => {
    aggregateCalls += 1;
    fakeTime += AGGREGATE_TIMEOUT_MS + 1;
    return { status: 204 };
  },
}), /aggregate timeout exceeded/);
assert.equal(aggregateCalls, 1, 'aggregate timeout prevents later attempts');

const timers = [];
let fakeNow = 0;
let boundedCalls = 0;
await deliverDiscordShadowAlerts({
  alerts: Array.from({ length: 2 }, () => ({ content: 'synthetic fixture only' })),
  env: enabledEnv,
  now: () => fakeNow,
  setTimer: (fn, ms) => { timers.push(ms); return fn; },
  clearTimer: () => {},
  fetchImpl: async () => { boundedCalls += 1; fakeNow += 2_000; return { status: 204 }; },
});
assert.equal(boundedCalls, 2);
assert.ok(timers.every(ms => ms <= PER_REQUEST_TIMEOUT_MS));
assert.equal(timers[0], PER_REQUEST_TIMEOUT_MS);


 // Deterministic end-to-end contract: eligibility -> source+listingId dedupe -> allowlisted payload -> mocked transport.
const integratedFlow = buildDiscordShadowAlertFlow({
  meta: { status: 'current' },
  items: [
    { source: 'olx', id: 'shared-fixture-id', class: '🔥 Strong Deal', title: 'PRIVATE TITLE', url: 'https://fixture.invalid/olx', seller: 'PRIVATE SELLER' },
    { source: 'olx', id: 'shared-fixture-id', class: '🔥 Strong Deal', title: 'duplicate row' },
    { source: 'vinted', id: 'shared-fixture-id', class: '🔥 GRANDA BLAST', title: 'PRIVATE TITLE', payload: { secret: 'PRIVATE VALUE' } },
    { source: 'olx', id: 'watch-fixture', class: '👀 Watch' },
    { source: 'olx', id: 'conflicting-fixture', class: '🔥 Strong Deal' },
    { source: 'olx', id: 'conflicting-fixture', class: '🔥 GRANDA BLAST' },
  ],
});
assert.equal(integratedFlow.intents.length, 2, 'same listing ID on different sources remains distinct');
assert.equal(integratedFlow.duplicateRows, 2, 'duplicate and contradictory identities are coalesced/omitted');
const integratedPayload = buildDiscordShadowPayload(integratedFlow);
assert.deepEqual(integratedPayload, [
  { content: `Shadow alert | OLX | 🔥 Strong Deal | ref ${integratedFlow.intents.find((item) => item.source === 'olx').listingKeyHash}` },
  { content: `Shadow alert | VINTED | 🔥 GRANDA BLAST | ref ${integratedFlow.intents.find((item) => item.source === 'vinted').listingKeyHash}` },
]);
const serializedIntegratedPayload = JSON.stringify(integratedPayload);
for (const privateValue of ['shared-fixture-id', 'watch-fixture', 'conflicting-fixture',
  'PRIVATE TITLE', 'fixture.invalid', 'PRIVATE SELLER', 'PRIVATE VALUE', 'secret']) {
  assert.equal(serializedIntegratedPayload.includes(privateValue), false, `payload excludes ${privateValue}`);
}
const integratedPosts = [];
const integratedDelivery = await deliverDiscordShadowAlerts({
  alerts: integratedPayload,
  env: enabledEnv,
  fetchImpl: async (_url, init) => {
    integratedPosts.push(JSON.parse(init.body));
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    return { status: 204 };
  },
});
assert.deepEqual(integratedDelivery, { outcome: 'delivered', attempts: 2, statuses: [204, 204] });
assert.deepEqual(integratedPosts, integratedPayload);

const workflow = await readFile(new URL('../.github/workflows/discord-shadow-canary.yml', import.meta.url), 'utf8');
assert.ok(workflow.includes('needs: verify-environment'), 'Environment-bound job requires successful preflight');
assert.ok(workflow.includes('name: discord-shadow-canary'), 'only the dedicated Environment is referenced');
assert.ok(workflow.includes('prepare-discord-shadow-intents.mjs'), 'workflow reads the existing final shortlist into the isolated handoff');
assert.ok(workflow.includes('render-discord-shadow-payload.mjs'), 'workflow uses the allowlisted payload renderer');
assert.ok(workflow.includes('data/deal-shortlist.json'), 'workflow reads the existing final shortlist');
assert.ok(workflow.includes('runner.temp'), 'handoff is ephemeral to the runner');
assert.match(workflow, /send_enabled:[\s\S]*?default: false/);
assert.match(workflow, /send_confirmation:[\s\S]*?default: NO_SEND/);
const sendStep = workflow.slice(workflow.indexOf('- name: Deliver bounded alerts'));
assert.match(sendStep, /if: inputs\.send_enabled == true && inputs\.send_confirmation == 'AUTHORIZE_DISCORD_SHADOW_SEND'/);
assert.match(sendStep, /DISCORD_SHADOW_WEBHOOK_URL: \$\{\{ secrets\.DISCORD_SHADOW_WEBHOOK_URL \}\}/);
assert.match(sendStep, /run: node scripts\/discord-shadow-canary\.mjs/);
assert.ok(!workflow.includes('notification-state.json'), 'canary never accesses notification-state');
assert.ok(!/^\s+(schedule|workflow_run):/m.test(workflow),
  'canary workflow has no schedule or producer workflow trigger');

console.log('Discord shadow canary: deterministic gates and transport checks passed.');

