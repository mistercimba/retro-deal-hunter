import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CONFIRMATION_VALUE, ENVIRONMENT_NAME, EXPECTED_REF, EXPECTED_REPOSITORY,
  HTTP_TIMEOUT_MS, SYNTHETIC_MESSAGE, sendOneSyntheticDiscordMessage,
  verifySyntheticCanaryEnvironment,
} from './discord-synthetic-canary.mjs';
import { renderNaturalAlert, reserveIntent, finishIntent } from './discord-natural-alerts.mjs';

const workflow = await readFile(new URL('../.github/workflows/discord-synthetic-canary.yml', import.meta.url), 'utf8');
const testWorkflow = await readFile(new URL('../.github/workflows/discord-shadow-canary-test.yml', import.meta.url), 'utf8');
const roadmap = await readFile(new URL('../docs/ROADMAP.md', import.meta.url), 'utf8');
const runbook = await readFile(new URL('../docs/REALTIME_ALERTS_SYNTHETIC_CANARY.md', import.meta.url), 'utf8');
const canarySource = await readFile(new URL('./discord-synthetic-canary.mjs', import.meta.url), 'utf8');
const trigger = workflow.match(/^on:\n([\s\S]*?)^permissions:/m)?.[1] || '';
assert.match(trigger, /^  workflow_dispatch:/m);
assert.doesNotMatch(trigger, /^\s+(schedule|push|pull_request|workflow_run):/m);
assert.match(workflow, /default: NO_SEND/);
assert.match(workflow, /CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE/);
assert.match(workflow, /github\.ref == 'refs\/heads\/main'/);
assert.match(workflow, /GITHUB_RUN_ATTEMPT: \$\{\{ github\.run_attempt \}\}/);
assert.match(workflow, /GITHUB_EVENT_NAME: \$\{\{ github\.event_name \}\}/);
assert.match(workflow, /name: discord-shadow-canary/);
assert.equal((workflow.match(/DISCORD_SHADOW_WEBHOOK_URL:/g) || []).length, 1);
assert.doesNotMatch(workflow, /deal-shortlist|prepare-discord-shadow-intents|discord-shadow-canary\.mjs|notification-state\.json|discord-delivery-state\.json|OLX|Vinted|producer|retry|upload-artifact|git push/i);
assert.match(workflow, /sparse-checkout-cone-mode: false/);
assert.ok(workflow.indexOf('verify-environment:') < workflow.indexOf('send-one-message:'));
assert.ok(workflow.includes("needs.verify-environment.outputs.environment_verified == 'true'"));
assert.match(testWorkflow, /node scripts\/test-discord-synthetic-canary\.mjs/);
assert.ok(runbook.includes('CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE'));
for (const phrase of ['Exactly one Discord POST is possible','does not read shortlist files','are never logged or stored','revoke or remove the dedicated test webhook','separate final confirmation from Mário','not evidence for HTTP 2xx latency','production renderer','outside the checkout']) {
  assert.ok(runbook.includes(phrase), 'runbook states ' + phrase);
}
assert.equal((roadmap.match(/^## NEXT ACTION$/gm) || []).length, 1);
assert.equal(HTTP_TIMEOUT_MS, 3000);
assert.doesNotMatch(canarySource, /notification-state\.json|discord-delivery-state\.json|readFile\(/);

const fixedNow = () => new Date('2026-09-25T10:00:00.000Z');
const fakeWebhook = ['https:', '', 'discord.com', 'api', 'webhooks', 'test-id', 'test-token'].join('/');
const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'synthetic-canary-test-'));
const workspace = path.join(tempRoot, 'checkout');
const runnerTemp = path.join(tempRoot, 'runner-temp');
await mkdir(path.join(workspace, 'data'), { recursive: true });
await mkdir(runnerTemp, { recursive: true });
const productionSentinels = {
  notification: path.join(workspace, 'data', 'notification-state.json'),
  delivery: path.join(workspace, 'data', 'discord-delivery-state.json'),
};
await writeFile(productionSentinels.notification, '{"sentinel":"notification"}');
await writeFile(productionSentinels.delivery, '{"sentinel":"delivery"}');
const beforeProduction = await Promise.all(Object.values(productionSentinels).map(file => readFile(file, 'utf8')));
const base = {
  GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_WORKFLOW: 'Discord Synthetic Canary',
  GITHUB_REF: EXPECTED_REF, GITHUB_REPOSITORY: EXPECTED_REPOSITORY,
  GITHUB_RUN_ID: '123456789', GITHUB_RUN_ATTEMPT: '1',
  GITHUB_WORKSPACE: workspace, RUNNER_TEMP: runnerTemp,
  DISCORD_SHADOW_CANARY_ENVIRONMENT: ENVIRONMENT_NAME,
  CONFIRM_ONE_SYNTHETIC_MESSAGE: CONFIRMATION_VALUE,
  DISCORD_SHADOW_WEBHOOK_URL: fakeWebhook,
};

const logs = [];
let writes = [];
let apiCalls = 0;
assert.equal(await verifySyntheticCanaryEnvironment({
  env: { GITHUB_REF: EXPECTED_REF, GITHUB_REPOSITORY: EXPECTED_REPOSITORY, GITHUB_RUN_ID: '1', GITHUB_TOKEN: 'fixture', GITHUB_API_URL: 'https://api.github.com' },
  fetchImpl: async (url, init) => {
    apiCalls++;
    assert.equal(String(url), 'https://api.github.com/repos/' + EXPECTED_REPOSITORY + '/environments/' + ENVIRONMENT_NAME);
    assert.equal(init.method, 'GET');
    assert.equal(init.redirect, 'manual');
    return { status: 200 };
  },
  writeOutput: async (...args) => writes.push(args), log: line => logs.push(line), now: fixedNow,
}), true);
assert.equal(apiCalls, 1);
assert.deepEqual(writes, [['environment_verified', 'true']]);
assert.equal(logs.length, 0);
for (const status of [403,404,500]) {
  let calls=0;
  assert.equal(await verifySyntheticCanaryEnvironment({
    env:{GITHUB_REF:EXPECTED_REF,GITHUB_REPOSITORY:EXPECTED_REPOSITORY,GITHUB_RUN_ID:'2',GITHUB_TOKEN:'fixture',GITHUB_API_URL:'https://api.github.com'},
    fetchImpl:async()=>{calls++;return {status};}, log:line=>logs.push(line), now:fixedNow,
  }),false);
  assert.equal(calls,1);
}
const preflightRecord=JSON.parse(logs[0]);
assert.deepEqual(Object.keys(preflightRecord),['runId','state','httpStatus','attempts','elapsedMs','acknowledgement','timestamp']);
assert.equal(preflightRecord.httpStatus,null);

for (const [invalidIndex, env] of [
  {...base,DISCORD_SHADOW_WEBHOOK_URL:''},
  {...base,GITHUB_REF:'refs/heads/feature'},
  {...base,GITHUB_RUN_ATTEMPT:'2'},
  {...base,DISCORD_SHADOW_CANARY_ENVIRONMENT:''},
  {...base,CONFIRM_ONE_SYNTHETIC_MESSAGE:'NO_SEND'},
  {...base,CONFIRM_ONE_SYNTHETIC_MESSAGE:'true'},
  {...base,GITHUB_EVENT_NAME:'workflow_run'},
  {...base,GITHUB_WORKFLOW:'Other workflow'},
  {...base,DISCORD_SHADOW_WEBHOOK_URL:'not a url'},
].entries()) {
  env.GITHUB_RUN_ID = String(900000000 + invalidIndex);
  let calls=0;
  const result=await sendOneSyntheticDiscordMessage({env,fetchImpl:async()=>{calls++;return {status:204};},log:()=>{},now:fixedNow});
  assert.equal(result.ok,false); assert.equal(calls,0);
}
const claimedStates = [];
let attempts=0;
let monoCalls=0;
const sendLogs=[];
const success=await sendOneSyntheticDiscordMessage({
  env:base,
  fetchImpl:async(url,init)=>{
    attempts++;
    assert.equal(url,fakeWebhook); assert.equal(init.method,'POST'); assert.equal(init.redirect,'manual');
    const payload=JSON.parse(init.body);
    assert.equal(payload.content,SYNTHETIC_MESSAGE);
    assert.match(payload.content,/TEST\/SYNTHETIC/);
    assert.deepEqual(payload.allowed_mentions,{parse:[]});
    const isolatedState=JSON.parse(await readFile(path.join(runnerTemp,'discord-synthetic-canary-123456789.json'),'utf8'));
    const claim=Object.values(isolatedState.deliveries)[0];
    assert.equal(claim.status,'claimed');
    claimedStates.push(claim.status);
    return {status:204};
  },
  log:line=>sendLogs.push(line),now:fixedNow,monotonicNow:()=>[100,137][monoCalls++],
});
assert.equal(success.ok,true); assert.equal(attempts,1);
assert.equal(success.record.attempts,1); assert.equal(success.record.elapsedMs,37);
assert.equal(success.record.httpStatus,204); assert.equal(success.record.acknowledgement,'after-http-2xx');
const finalState=JSON.parse(await readFile(path.join(runnerTemp,'discord-synthetic-canary-123456789.json'),'utf8'));
const finalRecord=Object.values(finalState.deliveries)[0];
assert.equal(finalRecord.status,'acknowledged');
assert.equal(finalRecord.httpStatus,204);
assert.ok(Date.parse(finalRecord.acknowledgedAt)>=Date.parse(finalRecord.claimedAt));
assert.deepEqual(claimedStates,['claimed']);
assert.equal(JSON.parse(sendLogs[0]).elapsedMs,37);
assert.ok(!sendLogs[0].includes(fakeWebhook)); assert.ok(!sendLogs[0].includes(SYNTHETIC_MESSAGE));
assert.deepEqual(await Promise.all(Object.values(productionSentinels).map(file => readFile(file, 'utf8'))), beforeProduction);

let failAttempts=0;
const failEnv={...base,GITHUB_RUN_ID:'987654321'};
const failed=await sendOneSyntheticDiscordMessage({
  env:failEnv,fetchImpl:async()=>{failAttempts++;return {status:429};},log:()=>{},now:fixedNow,
});
assert.equal(failed.ok,false); assert.equal(failAttempts,1);
assert.equal(failed.record.attempts,1); assert.equal(failed.record.acknowledgement,'none');
const failedState=JSON.parse(await readFile(path.join(runnerTemp,'discord-synthetic-canary-987654321.json'),'utf8'));
assert.equal(Object.values(failedState.deliveries)[0].status,'failed');

const unsafeEnv={...base,GITHUB_RUN_ID:'777777777',RUNNER_TEMP:path.join(workspace,'inside-temp')};
let unsafeCalls=0;
const unsafe=await sendOneSyntheticDiscordMessage({env:unsafeEnv,fetchImpl:async()=>{unsafeCalls++;return {status:204};},log:()=>{},now:fixedNow});
assert.equal(unsafe.ok,false); assert.equal(unsafeCalls,0);
assert.deepEqual(await Promise.all(Object.values(productionSentinels).map(file => readFile(file, 'utf8'))), beforeProduction);

const rendered=renderNaturalAlert({synthetic:true,syntheticMarker:'TEST/SYNTHETIC'});
assert.equal(rendered.content,SYNTHETIC_MESSAGE);
const claim=reserveIntent({version:1,deliveries:{}},{intentKey:'a'.repeat(64),identityHash:'x',source:'vinted',finalClassification:'TEST/SYNTHETIC',decisionAt:fixedNow().toISOString(),deltas:['TEST/SYNTHETIC']},{runId:'2',runAttempt:1,claimedAt:fixedNow().toISOString()});
const acknowledged=finishIntent(claim.state,'a'.repeat(64),{httpStatus:200,outcome:'http-2xx'},fixedNow().toISOString());
assert.equal(acknowledged.deliveries['a'.repeat(64)].status,'acknowledged');
await rm(tempRoot,{recursive:true,force:true});
console.log('Discord synthetic canary: shared render/send/ack, one attempt, latency and isolated state tests passed.');
