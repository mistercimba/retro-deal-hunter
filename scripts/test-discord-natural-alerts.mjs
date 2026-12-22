import assert from 'node:assert/strict';
import {
  DELIVERY_CONFIRMATION,
  DELIVERY_ENVIRONMENT,
  MAX_MESSAGES_PER_RUN,
  attestFailedProducerAttempts,
  finishIntent,
  normalizeDeliveryState,
  publisherRunMetadata,
  MAX_RECOVERY_AGE_MS,
  qualifyNaturalSnapshot,
  recoverPublishedSnapshot,
  renderNaturalAlert,
  reserveIntent,
  reserveIntents,
  selectNewIntents,
  sendOneDiscordAlert,
} from './discord-natural-alerts.mjs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const baseItem = (overrides = {}) => ({
  source: 'olx', id: 'fixture-listing-id', class: '🔥 Strong Deal',
  title: 'Fixture game deal', url: 'https://www.olx.pt/d/anuncio/fixture-listing-id', askPrice: 12.5,
  notification: {
    key: 'olx:fixture-listing-id', shouldNotify: true, deltas: ['new-listing'],
    notifiedAt: '2026-09-30T05:36:20.000Z',
  },
  ...overrides,
});

const olxRun = (overrides = {}) => ({
  id: 36673158729, workflow_id: 438107273, name: 'OLX (external_scheduler)',
  event: 'workflow_dispatch', conclusion: 'success', head_branch: 'main', run_attempt: 1,
  created_at: '2026-09-30T05:23:10Z', run_started_at: '2026-09-30T05:23:10Z',
  updated_at: '2026-09-30T05:36:35Z', ...overrides,
});

const publisher = (overrides = {}) => ({
  workflow: 'OLX Retro Search', workflowId: '438107273', runId: '36673158729',
  runAttempt: 1, event: 'workflow_dispatch', triggerSource: 'external_scheduler', forced: false,
  ...overrides,
});

const shortlist = (items = [baseItem()], overrides = {}) => ({
  meta: { status: 'current', generatedAt: '2026-09-30T05:36:25Z', publisherRun: publisher(), ...overrides },
  items,
});

const productionState = (overrides = {}) => ({
  version: 1, status: 'success', triggerSource: 'external_scheduler',
  completedAt: '2026-09-30T05:36:28Z', runId: '36673158729', ...overrides,
});

const externalEvent = (run = olxRun()) => ({ workflow_run: run });

// Natural origin and the exact final output must all identify the same source run.
assert.equal(qualifyNaturalSnapshot({ event: externalEvent(), productionState: productionState(), shortlist: shortlist() }).accepted, true);
for (const [event, state, snapshot] of [
  [externalEvent(olxRun({ conclusion: 'failure' })), productionState(), shortlist()],
  [externalEvent(olxRun({ head_branch: 'feature/test' })), productionState(), shortlist()],
  [externalEvent(olxRun({ run_attempt: 2 })), productionState(), shortlist()],
  [externalEvent(olxRun({ created_at: '2026-09-30T06:00:00Z' })), productionState(), shortlist()],
  [externalEvent(olxRun({ event: 'workflow_dispatch' })), productionState({ runId: 'other-run' }), shortlist()],
  [externalEvent(), productionState(), shortlist([baseItem()], { publisherRun: publisher({ runId: 'other-run' }) })],
  [externalEvent(), productionState(), shortlist([baseItem()], { status: 'stale' })],
  [externalEvent(), productionState(), shortlist([baseItem()], { generatedAt: '2026-09-30T06:00:00Z' })],
  [externalEvent(), productionState(), shortlist([baseItem()], { publisherRun: publisher({ forced: true }) })],
  [externalEvent(), productionState(), shortlist([baseItem()], { publisherRun: publisher({ triggerSource: 'manual' }) })],
]) {
  assert.equal(qualifyNaturalSnapshot({ event, productionState: state, shortlist: snapshot }).accepted, false);
}

const noNotify = baseItem({ notification: { key: 'olx:fixture-listing-id', shouldNotify: false, deltas: [], notifiedAt: null } });
const missingDelta = baseItem({ notification: { key: 'olx:fixture-listing-id', shouldNotify: true, deltas: [], notifiedAt: '2026-09-30T05:36:20Z' } });
const wrongKey = baseItem({ notification: { key: 'vinted:fixture-listing-id', shouldNotify: true, deltas: ['new-listing'], notifiedAt: '2026-09-30T05:36:20Z' } });
for (const item of [noNotify, missingDelta, wrongKey]) {
  assert.equal(qualifyNaturalSnapshot({ event: externalEvent(), productionState: productionState(), shortlist: shortlist([item]) }).eligibleCount, 0);
}
// #36: Japanese and box/manual-only listings never alert, even as GRANDA BLAST (real cases from 08/12).
for (const title of ['JP pack 2 zelda ocarina majora - Nintendo 64', 'NES The Legend of Zelda handleiding']) {
  assert.equal(qualifyNaturalSnapshot({ event: externalEvent(), productionState: productionState(), shortlist: shortlist([baseItem({ title, class: '🔥 GRANDA BLAST' })]) }).eligibleCount, 0, title);
}
assert.equal(qualifyNaturalSnapshot({ event: externalEvent(), productionState: productionState(), shortlist: shortlist([baseItem({ title: 'Pokemon Red met handleiding' })]) }).eligibleCount, 1, 'a game with its manual still alerts');

// A producer retry is safe only when each earlier attempt is explicitly
// attested failed by GitHub and its currently published shortlist matches
// that exact successful attempt. No arbitrary successful-run replay.
const retryRun = olxRun({ run_attempt: 2, updated_at: '2026-09-30T05:41:35Z' });
const retryPublisher = publisher({ runAttempt: 2 });
const retryShortlist = shortlist([baseItem()], {
  generatedAt: '2026-09-30T05:40:25Z',
  publisherRun: retryPublisher,
});
const retryState = productionState({ completedAt: '2026-09-30T05:41:28Z' });
const retryInputs = { event: externalEvent(retryRun), productionState: retryState, shortlist: retryShortlist };
assert.deepEqual(
  qualifyNaturalSnapshot(retryInputs),
  { accepted: false, reason: 'producer-retry-not-attested' },
  'a retry without prior-failure proof cannot create a delivery intent',
);
assert.equal(qualifyNaturalSnapshot({ ...retryInputs, retryAttested: true }).accepted, true);
assert.equal(qualifyNaturalSnapshot({
  ...retryInputs, retryAttested: true,
  shortlist: shortlist([baseItem()], { publisherRun: publisher() }),
}).accepted, false, 'a retry cannot reuse the first attempt publication');
assert.equal(qualifyNaturalSnapshot({
  ...retryInputs, retryAttested: true, productionState: productionState({ runId: 'other-run' }),
}).accepted, false);
assert.equal(qualifyNaturalSnapshot({
  ...retryInputs, retryAttested: true,
  event: externalEvent(olxRun({ run_attempt: 6 })),
}).accepted, false, 'unbounded attempt histories fail closed');

const priorAttempt = (overrides = {}) => ({
  id: retryRun.id,
  run_attempt: 1,
  status: 'completed',
  conclusion: 'failure',
  workflow_id: retryRun.workflow_id,
  head_sha: 'fixture-sha',
  head_branch: 'main',
  event: retryRun.event,
  ...overrides,
});
const attestedRun = { ...retryRun, head_sha: 'fixture-sha' };
const attestationOptions = {
  token: 'test-token',
  repository: 'mistercimba/retro-deal-hunter',
  fetchImpl: async () => ({
    status: 200,
    json: async () => priorAttempt(),
  }),
};
assert.equal(await attestFailedProducerAttempts(olxRun()), true,
  'first attempts require no external request');
assert.equal(await attestFailedProducerAttempts(attestedRun, attestationOptions), true);
for (const wrong of [
  { conclusion: 'success' },
  { conclusion: 'skipped' },
  { head_sha: 'unrelated-sha' },
  { head_branch: 'feature' },
  { workflow_id: 123 },
  { event: 'schedule' },
  { id: 42 },
  { run_attempt: 2 },
  { status: 'in_progress' },
]) {
  assert.equal(await attestFailedProducerAttempts(attestedRun, {
    ...attestationOptions,
    fetchImpl: async () => ({ status: 200, json: async () => priorAttempt(wrong) }),
  }), false, 'nonfailed or mismatched prior attempt cannot authorize a retry');
}
assert.equal(await attestFailedProducerAttempts(attestedRun, {
  ...attestationOptions,
  fetchImpl: async () => ({ status: 403 }),
}), false, 'GitHub API errors fail closed');
assert.equal(await attestFailedProducerAttempts(attestedRun, {
  ...attestationOptions, token: '',
}), false, 'missing Actions read token fails closed');
assert.equal(await attestFailedProducerAttempts(attestedRun, {
  ...attestationOptions, repository: 'another/repository',
}), false, 'cross-repository proof fails closed');
assert.equal(await attestFailedProducerAttempts(attestedRun, {
  ...attestationOptions, fetchImpl: async () => { throw Error('offline'); },
}), false, 'network outages fail closed');
let examined = [];
assert.equal(await attestFailedProducerAttempts({ ...attestedRun, run_attempt: 3 }, {
  ...attestationOptions,
  fetchImpl: async (url) => {
    const prev = Number(url.match(/attempts\/(\d+)$/)?.[1]);
    examined.push(prev);
    return { status: 200, json: async () => priorAttempt({ run_attempt: prev }) };
  },
}), true);
assert.deepEqual(examined, [1, 2], 'every previous attempt must be checked');
assert.deepEqual(selectNewIntents(
  qualifyNaturalSnapshot({ ...retryInputs, retryAttested: true }),
  reserveIntent({ version: 1, deliveries: {} },
    qualifyNaturalSnapshot({ ...retryInputs, retryAttested: true }).candidates[0],
    { runId: retryRun.id, runAttempt: 2, claimedAt: '2026-09-30T05:41:40Z' }).state,
).candidates, [], 'delivery claims prevent sending the same retry intent twice');

// Native schedules are accepted only with the same-run publication marker.
const nativeRun = {
  id: 1234, workflow_id: 438107285, name: 'Vinted Retro Search', event: 'schedule',
  conclusion: 'success', head_branch: 'main', run_attempt: 1,
  created_at: '2026-09-30T07:50:00Z', run_started_at: '2026-09-30T07:50:00Z', updated_at: '2026-09-30T07:54:00Z',
};
const nativeItem = baseItem({
  source: 'vinted', id: 'native-fixture', url: 'https://www.vinted.pt/items/native-fixture',
  notification: { key: 'vinted:native-fixture', shouldNotify: true, deltas: ['new-listing'], notifiedAt: '2026-09-30T07:53:00Z' },
});
const nativeShortlist = {
  meta: { status: 'current', generatedAt: '2026-09-30T07:53:30Z', publisherRun: {
    workflow: 'Vinted Retro Search', workflowId: '438107285', runId: '1234', runAttempt: 1,
    event: 'schedule', triggerSource: 'native_schedule_fallback', forced: false,
  } }, items: [nativeItem],
};
assert.equal(qualifyNaturalSnapshot({ event: { workflow_run: nativeRun }, productionState: null, shortlist: nativeShortlist }).accepted, true);

// A newer publication replacing the producer's output cannot qualify stale intents.
const replacedShortlist = shortlist([baseItem()], {
  generatedAt: '2026-09-30T05:37:10Z',
  publisherRun: publisher({ runId: '36673158730' }),
});
const staleQualification = qualifyNaturalSnapshot({
  event: externalEvent(),
  productionState: productionState(),
  shortlist: replacedShortlist,
});
assert.equal(staleQualification.accepted, false);
assert.equal(staleQualification.reason, 'published-shortlist-does-not-match-producer-run');
assert.deepEqual(selectNewIntents(staleQualification, { version: 1, deliveries: {} }).candidates, [],
  'a replaced shortlist cannot select or send an intent from the older producer run');

// #59: the delivery reads what its own run published when the other producer replaced it.
const ownShortlist = shortlist();
const finishedAt = Date.parse(olxRun().updated_at);
const recoveryApi = (files, calls = []) => async (url) => {
  const { pathname, searchParams } = new URL(url);
  calls.push(url);
  if (pathname.endsWith('/commits')) {
    assert.equal(searchParams.get('sha'), 'main');
    assert.equal(searchParams.get('since'), olxRun().run_started_at);
    assert.equal(searchParams.get('until'), olxRun().updated_at);
    return { status: 200, json: async () => Object.keys(files).map((sha) => ({ sha })) };
  }
  const file = files[searchParams.get('ref')];
  return { status: 200, json: async () => (pathname.endsWith('/data/deal-shortlist.json') ? file : productionState()) };
};
const recoveryOptions = (overrides = {}) => ({
  token: 'fixture-token', repository: 'mistercimba/retro-deal-hunter', now: finishedAt + 10 * 60_000,
  fetchImpl: recoveryApi({ other: replacedShortlist, own: ownShortlist }), ...overrides,
});
const recoveredSnapshot = await recoverPublishedSnapshot(olxRun(), replacedShortlist, recoveryOptions());
assert.deepEqual(recoveredSnapshot, { shortlist: ownShortlist, productionState: productionState() });
const recoveredQualification = qualifyNaturalSnapshot({ event: externalEvent(), ...recoveredSnapshot });
assert.equal(recoveredQualification.eligibleCount, 1);
const recoveredClaim = reserveIntents({ version: 1, deliveries: {} }, recoveredQualification.candidates,
  { runId: '1', runAttempt: 1, claimedAt: '2026-09-30T05:46:40Z' });
assert.deepEqual(selectNewIntents(recoveredQualification, recoveredClaim.state).candidates, [],
  'a recovered snapshot is still deduplicated by the delivery ledger');

const noCalls = [];
const silentApi = recoveryApi({ own: ownShortlist }, noCalls);
for (const [run, current, overrides] of [
  [olxRun(), ownShortlist, {}],
  [olxRun(), replacedShortlist, { now: finishedAt + MAX_RECOVERY_AGE_MS + 1 }],
  [olxRun(), replacedShortlist, { now: finishedAt - 1 }],
  [olxRun(), replacedShortlist, { token: '' }],
  [olxRun(), replacedShortlist, { repository: 'someone/fork' }],
  [olxRun({ conclusion: 'failure' }), replacedShortlist, {}],
  [olxRun({ head_branch: 'feature/test' }), replacedShortlist, {}],
  [olxRun({ workflow_id: 1 }), replacedShortlist, {}],
]) {
  assert.equal(await recoverPublishedSnapshot(run, current, recoveryOptions({ ...overrides, fetchImpl: silentApi })), null);
}
assert.equal(noCalls.length, 0, 'current, old or unproven runs never reach the API');
for (const fetchImpl of [
  recoveryApi({ other: replacedShortlist }),
  recoveryApi({ own: shortlist([baseItem()], { publisherRun: publisher({ runAttempt: 2 }) }) }),
  async () => ({ status: 500, json: async () => ({}) }),
  async () => { throw new Error('offline'); },
]) {
  assert.equal(await recoverPublishedSnapshot(olxRun(), replacedShortlist, recoveryOptions({ fetchImpl })), null,
    'an unproven snapshot leaves the delivery rejected');
}

// One message per producer run and stable intent identity across workflow re-executions.
const qualified = qualifyNaturalSnapshot({ event: externalEvent(), productionState: productionState(), shortlist: shortlist([baseItem(), baseItem({ id: 'second', notification: { key: 'olx:second', shouldNotify: true, deltas: ['new-listing'], notifiedAt: '2026-09-30T05:36:22Z' } })]) });
assert.equal(qualified.eligibleCount, 2);
assert.equal(qualified.sourceCounts.olx, 2);
assert.equal(MAX_MESSAGES_PER_RUN, 1);
const batch = selectNewIntents(qualified, { version: 1, deliveries: {} });
assert.deepEqual(batch.candidates.map((c) => c.intentKey), qualified.candidates.map((c) => c.intentKey), 'every 🔥 of the run goes in its one message (#52)');
assert.equal(batch.suppressedCount, 0);
const selected = { candidate: batch.candidates[0] };
const duplicateQualified = qualifyNaturalSnapshot({
  event: externalEvent(), productionState: productionState(), shortlist: shortlist([baseItem(), baseItem()]),
});
assert.equal(duplicateQualified.eligibleCount, 1, 'duplicate identity rows coalesce before selection');
const conflictedQualified = qualifyNaturalSnapshot({
  event: externalEvent(), productionState: productionState(),
  shortlist: shortlist([baseItem(), baseItem({ class: '🔥 GRANDA BLAST' })]),
});
assert.equal(conflictedQualified.eligibleCount, 0, 'conflicting final classifications fail closed');

const reserved = reserveIntent({ version: 1, deliveries: {} }, selected.candidate, {
  runId: '36673158729', runAttempt: 1, claimedAt: '2026-09-30T05:36:40Z',
});
assert.equal(reserved.reserved, true);
assert.deepEqual(selectNewIntents(qualified, reserved.state).candidates.map((c) => c.intentKey), [qualified.candidates[1].intentKey]);
const repeat = reserveIntent(reserved.state, selected.candidate, { runId: 'again', runAttempt: 1, claimedAt: 'later' });
assert.equal(repeat.reserved, false);
assert.equal(JSON.stringify(reserved.state).includes('fixture-listing-id'), false, 'persistent delivery state must not contain raw listing IDs');
assert.equal(JSON.stringify(reserved.state).includes('Fixture game deal'), false, 'persistent delivery state must not contain listing titles');

const acked = finishIntent(reserved.state, selected.candidate.intentKey, { httpStatus: 204 }, '2026-09-30T05:36:42Z');
assert.equal(acked.deliveries[selected.candidate.intentKey].status, 'acknowledged');
assert.equal(acked.deliveries[selected.candidate.intentKey].acknowledgedAt, '2026-09-30T05:36:42Z');
assert.equal(acked.deliveries[selected.candidate.intentKey].httpStatus, 204);
assert.equal(acked.deliveries[selected.candidate.intentKey].elapsedMs, null,
  'historical results without a transport measurement stay unmeasured');
const measuredAck = finishIntent(reserved.state, selected.candidate.intentKey,
  { httpStatus: 204, attempts: 1, elapsedMs: 143 }, '2026-09-30T05:36:42Z');
assert.equal(measuredAck.deliveries[selected.candidate.intentKey].elapsedMs, 143,
  'persist the request measurement, independently from claim-to-ack timestamps');
for (const elapsedMs of [undefined, null, '143', -1, NaN, Infinity]) {
  const unmeasured = finishIntent(reserved.state, selected.candidate.intentKey,
    { httpStatus: 204, attempts: 1, elapsedMs }, '2026-09-30T05:36:42Z');
  assert.equal(unmeasured.deliveries[selected.candidate.intentKey].elapsedMs, null);
}
const failed = finishIntent(reserved.state, selected.candidate.intentKey, { httpStatus: 429 }, '2026-09-30T05:36:42Z');
assert.equal(failed.deliveries[selected.candidate.intentKey].status, 'failed');
assert.equal('acknowledgedAt' in failed.deliveries[selected.candidate.intentKey], false);
const transportFailed = finishIntent(reserved.state, selected.candidate.intentKey, { outcome: 'transport-error', httpStatus: null }, '2026-09-30T05:36:42Z');
assert.equal(transportFailed.deliveries[selected.candidate.intentKey].status, 'failed');
assert.equal('acknowledgedAt' in transportFailed.deliveries[selected.candidate.intentKey], false);
const measuredFailure = finishIntent(reserved.state, selected.candidate.intentKey,
  { outcome: 'transport-error', httpStatus: null, attempts: 1, elapsedMs: 3000 }, '2026-09-30T05:36:42Z');
assert.equal(measuredFailure.deliveries[selected.candidate.intentKey].elapsedMs, 3000);
assert.equal(measuredFailure.deliveries[selected.candidate.intentKey].status, 'failed',
  'timing never acknowledges a failed request');
assert.throws(() => normalizeDeliveryState({ version: 2, deliveries: {} }), /invalid/);

// #52: a grouped message claims all of its listings, or none.
const claim = { runId: '1', runAttempt: 1, claimedAt: '2026-09-30T05:36:40Z' };
const claimedAll = reserveIntents({ version: 1, deliveries: {} }, batch.candidates, claim);
assert.equal(claimedAll.reserved, true);
assert.equal(Object.keys(claimedAll.state.deliveries).length, 2);
assert.deepEqual(selectNewIntents(qualified, claimedAll.state).candidates, []);
const partial = reserveIntents(reserved.state, batch.candidates, claim);
assert.equal(partial.reserved, false);
assert.equal(Object.keys(partial.state.deliveries).length, 1, 'a refused group claims nothing new');
assert.throws(() => reserveIntents({ version: 1, deliveries: {} }, [], claim), /absent/);

// Allowlisted rendering, no mention pings, one request, no redirect following and no retry.
const body = renderNaturalAlert(selected.candidate);
assert.match(body.content, /Strong Deal · OLX/);
assert.match(body.content, /https:\/\/www\.olx\.pt\//);
assert.deepEqual(body.allowed_mentions, { parse: [] });
// #574 part 2: a «reportar» link into the Collection's Ofertas, only for a well-formed listing key.
assert.match(body.content, /\n\[reportar\]\(<https:\/\/retro-collection-psi\.vercel\.app\/opportunities\?reportar=olx%3Afixture-listing-id>\)$/);
assert.doesNotMatch(renderNaturalAlert({ ...selected.candidate, listingId: undefined }).content, /reportar/);
// #48: what the seller's text says about the copy, between the price and the link.
assert.match(renderNaturalAlert({ ...selected.candidate, listingText: { completeness: 'Loose', authenticity: 'original', descriptionRead: true } }).content,
  /12\.50 €\nSó o jogo, sem caixa · diz ser original\nhttps:/);
assert.match(body.content, /12\.50 €\nhttps:/);
assert.throws(() => renderNaturalAlert({ ...selected.candidate, url: 'https://evil.example/item' }), /URL rejected/);
assert.deepEqual(renderNaturalAlert([selected.candidate]), body, 'one listing keeps its own layout');

// #52: several listings, one line each.
const vintedIntent = (n, overrides = {}) => ({
  ...selected.candidate, source: 'vinted', intentKey: String(n).padStart(64, '0'), listingId: String(n),
  title: `Game ${n}`, url: `https://www.vinted.pt/items/${n}`, askPrice: 9.9,
  listingText: { completeness: 'Loose', authenticity: 'unstated', descriptionRead: true }, ...overrides,
});
const grouped = renderNaturalAlert([
  vintedIntent(1, { finalClassification: '🔥 GRANDA BLAST', title: 'Zelda [PAL] (GBA) @everyone' }),
  vintedIntent(2, { url: 'https://www.vinted.pt/items/2-a_(b)', askPrice: null, listingText: null }),
]);
assert.deepEqual(grouped.allowed_mentions, { parse: [] });
assert.deepEqual(grouped.content.split('\n'), [
  '🔥 2 muito baratos · VINTED',
  '🔥 **GRANDA BLAST** [Zelda PAL GBA @\u200beveryone](<https://www.vinted.pt/items/1>) — **9.90 €** · Só o jogo, sem caixa · ⚠️ não diz se é original · [reportar](<https://retro-collection-psi.vercel.app/opportunities?reportar=vinted%3A1>)',
  '🔥 [Game 2](<https://www.vinted.pt/items/2-a_%28b%29>) · [reportar](<https://retro-collection-psi.vercel.app/opportunities?reportar=vinted%3A2>)',
]);
assert.throws(() => renderNaturalAlert([vintedIntent(1), vintedIntent(2, { url: 'https://evil.example/2' })]), /URL rejected/);
assert.throws(() => renderNaturalAlert([]), /rejected/);

const pick = (candidates) => selectNewIntents({ accepted: true, eligibleCount: candidates.length, candidates }, { version: 1, deliveries: {} });
const longTitle = 'Um título bastante comprido para um jogo de Nintendo Switch em bom estado';
const ten = Array.from({ length: 10 }, (_, n) => vintedIntent(11265908300 + n, { title: longTitle }));
const tenPicked = pick(ten);
const tenBody = renderNaturalAlert(tenPicked.candidates).content;
assert.ok(tenBody.length <= 1900);
assert.doesNotMatch(tenBody, /reportar/, 'the «reportar» links go before any listing does');
assert.equal(tenPicked.candidates.length + tenPicked.suppressedCount, 10);
assert.ok(tenPicked.candidates.length >= 8);
const huge = pick(ten.map((c) => ({ ...c, url: `${c.url}-${'x'.repeat(700)}` })));
assert.equal(huge.candidates.length, 2, 'only the listings shown are claimed');
assert.equal(huge.suppressedCount, 8);
const withBad = pick([vintedIntent(1, { url: 'https://evil.example/1' }), vintedIntent(2)]);
assert.deepEqual(withBad.candidates.map((c) => c.listingId), ['2'], 'an unsafe listing does not block the others');
const sendEnv = {
  GITHUB_EVENT_NAME: 'workflow_run', GITHUB_REF: 'refs/heads/main', GITHUB_RUN_ATTEMPT: '1',
  DISCORD_NATURAL_ALERT_ENVIRONMENT: DELIVERY_ENVIRONMENT,
  DISCORD_NATURAL_ALERT_CONFIRMATION: DELIVERY_CONFIRMATION,
  DISCORD_SHADOW_WEBHOOK_URL: 'https://discord.com/api/webhooks/123/secret',
};
let calls = 0;
const transportTicks = [100, 243];
const sent = await sendOneDiscordAlert(selected.candidate, {
  env: sendEnv,
  now: () => transportTicks.shift(),
  fetchImpl: async (url, init) => {
    calls += 1;
    assert.equal(url, sendEnv.DISCORD_SHADOW_WEBHOOK_URL);
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'manual');
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(JSON.parse(init.body).allowed_mentions.parse.length, 0);
    return { status: 204 };
  },
});
assert.equal(calls, 1);
assert.equal(sent.elapsedMs, 143);
assert.deepEqual({ outcome: sent.outcome, httpStatus: sent.httpStatus, attempts: sent.attempts }, { outcome: 'http-2xx', httpStatus: 204, attempts: 1 });
let failedCalls = 0;
const non2xx = await sendOneDiscordAlert(selected.candidate, {
  env: sendEnv, fetchImpl: async () => { failedCalls += 1; return { status: 500 }; },
});
assert.equal(non2xx.outcome, 'http-non-2xx');
assert.equal(failedCalls, 1, 'non-2xx is not retried');
let networkCalls = 0;
const networkFailure = await sendOneDiscordAlert(selected.candidate, {
  env: sendEnv, fetchImpl: async () => { networkCalls += 1; throw new Error('fixture'); },
});
assert.equal(networkFailure.httpStatus, null);
assert.equal(networkCalls, 1, 'transport failure is not retried');
let timeoutCalls = 0;
const timeout = await sendOneDiscordAlert(selected.candidate, {
  env: sendEnv,
  setTimer: (callback) => { callback(); return 1; },
  clearTimer: () => {},
  fetchImpl: async (_url, init) => { timeoutCalls += 1; assert.equal(init.signal.aborted, true); throw new Error('aborted'); },
});
assert.equal(timeout.outcome, 'transport-error');
assert.equal(timeoutCalls, 1, 'timeout causes no retry');
await assert.rejects(() => sendOneDiscordAlert(selected.candidate, {
  env: { ...sendEnv, GITHUB_RUN_ATTEMPT: '2' }, fetchImpl: async () => { throw new Error('must not send'); },
}), /runtime gate rejected/);

// Origin helper is deterministic and obtains dispatch fields from the event payload.
const temp = await mkdtemp(path.join(os.tmpdir(), 'discord-natural-alerts-'));
try {
  const eventPath = path.join(temp, 'event.json');
  await writeFile(eventPath, JSON.stringify({ inputs: { trigger_source: 'external_scheduler', force: false } }));
  const metadata = await publisherRunMetadata({
    GITHUB_WORKFLOW: 'OLX Retro Search', GITHUB_RUN_ID: '36673158729', GITHUB_RUN_ATTEMPT: '1',
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_EVENT_PATH: eventPath,
  });
  assert.deepEqual(metadata, {
    workflow: 'OLX Retro Search', workflowId: '438107273', runId: '36673158729', runAttempt: 1,
    event: 'workflow_dispatch', triggerSource: 'external_scheduler', forced: false,
  });
  const payloadPath = path.join(temp, 'qualification.json');
  const resultPath = path.join(temp, 'result.json');
  const statePath = path.join(temp, 'state.json');
  const summaryPath = path.join(temp, 'summary.md');
  await writeFile(payloadPath, JSON.stringify({ accepted: true, eligibleCount: 1, sourceCounts: { olx: 1, vinted: 0 }, upstreamRunAttempt: 1, candidates: batch.candidates }));
  await writeFile(resultPath, JSON.stringify(sent));
  await writeFile(statePath, JSON.stringify(claimedAll.state));
  const cli = fileURLToPath(new URL('./discord-natural-alerts.mjs', import.meta.url));
  const cliEnv = { ...process.env, GITHUB_OUTPUT: path.join(temp, 'outputs'), GITHUB_STEP_SUMMARY: summaryPath };
  const finishLog = execFileSync(process.execPath, [cli, 'finish', payloadPath, resultPath, statePath], { env: cliEnv, encoding: 'utf8' });
  assert.match(finishLog, /acknowledged; listings=2 http=204 elapsed_ms=143/);
  const persisted = JSON.parse(await readFile(statePath, 'utf8'));
  assert.deepEqual(batch.candidates.map((c) => [persisted.deliveries[c.intentKey].status, persisted.deliveries[c.intentKey].elapsedMs]),
    [['acknowledged', 143], ['acknowledged', 143]], 'the one HTTP result settles every listing of the message');
  const summaryLog = execFileSync(process.execPath, [cli, 'summary', payloadPath, resultPath], { env: cliEnv, encoding: 'utf8' });
  assert.match(summaryLog, /elapsed_ms=143/);
  assert.match(await readFile(summaryPath, 'utf8'), /HTTP elapsed \(ms\): 143/);
  await writeFile(payloadPath, JSON.stringify({ accepted: true, reason: 'no-current-final-intent', eligibleCount: 0, sourceCounts: { olx: 0, vinted: 0 }, candidates: [] }));
  const noSendLog = execFileSync(process.execPath, [cli, 'summary', payloadPath, path.join(temp, 'absent-result.json')], { env: cliEnv, encoding: 'utf8' });
  assert.match(noSendLog, /attempted=0 http=not attempted elapsed_ms=unmeasured/,
    'zero-intent runs neither read a result nor invent a zero-ms delivery');
} finally {
  await rm(temp, { recursive: true, force: true });
}


 // Concurrency contract: the sender shares the actual publisher lock, acquired before checkout.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [olxWorkflow, vintedWorkflow, senderWorkflow] = await Promise.all([
  readFile(path.join(root, '.github/workflows/olx-search.yml'), 'utf8'),
  readFile(path.join(root, '.github/workflows/vinted-search.yml'), 'utf8'),
  readFile(path.join(root, '.github/workflows/discord-natural-alert-delivery.yml'), 'utf8'),
]);
const sharedLock = /concurrency:[\r\n]\s+group: cex-shared-state[\r\n]\s+cancel-in-progress: false[\r\n]\s+queue: max/;
assert.match(olxWorkflow, sharedLock, 'OLX shortlist publisher uses the shared-state lock');
assert.match(vintedWorkflow, sharedLock, 'Vinted shortlist publisher uses the shared-state lock');
assert.doesNotMatch(senderWorkflow.slice(0, senderWorkflow.indexOf('jobs:')), /concurrency:/,
  'sender lock belongs to the delivery job and is acquired before any step');
const senderJobNames = [...senderWorkflow.slice(senderWorkflow.indexOf('jobs:')).matchAll(/^  ([a-z][a-z0-9-]*):$/gm)].map((m) => m[1]);
assert.deepEqual(senderJobNames, ['deliver-one-current-alert'],
  'one job holds the shared lock until delivery state is published');
const lockAt = senderWorkflow.indexOf('group: cex-shared-state');
const checkoutAt = senderWorkflow.indexOf('- name: Check out the published main state');
const qualifyAt = senderWorkflow.indexOf('- name: Qualify exact natural producer output');
const sendAt = senderWorkflow.indexOf('- name: Send one allowlisted listing alert');
const finishAt = senderWorkflow.indexOf('- name: Persist outcome and acknowledge only an HTTP 2xx');
assert.ok(lockAt >= 0 && lockAt < checkoutAt && checkoutAt < qualifyAt && qualifyAt < sendAt && sendAt < finishAt,
  'lock is held before reading main through the send and result publication steps');
assert.match(senderWorkflow, sharedLock, 'sender deliveries are serialized with shortlist publication');
assert.match(senderWorkflow, /workflow_run:/, 'sender remains completion-triggered only');
assert.match(senderWorkflow, /actions: read/, 'GitHub attempt attestation has read-only Actions permission');
assert.doesNotMatch(senderWorkflow.slice(senderWorkflow.indexOf('deliver-one-current-alert:'), senderWorkflow.indexOf('# Shared with shortlist publishers')), /workflow_run\\.run_attempt == 1/, 'producer reruns are gated by attestation rather than skipped before validation');
assert.match(senderWorkflow, /GH_TOKEN: \$\{\{ github\.token \}\}/, 'the qualification step receives a GitHub token for prior-attempt attestation');

console.log('Discord natural alert deterministic tests passed; no live transport used.');
