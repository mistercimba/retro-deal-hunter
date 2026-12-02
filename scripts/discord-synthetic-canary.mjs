import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  DELIVERY_ENVIRONMENT, REQUEST_TIMEOUT_MS, SYNTHETIC_CANARY_CONFIRMATION,
  SYNTHETIC_CANARY_ENVIRONMENT, SYNTHETIC_ALERT_CONTENT,
  finishIntent, reserveIntent, sendOneDiscordAlert, validateSyntheticCanaryInvocation,
} from './discord-natural-alerts.mjs';

export const EXPECTED_REF = 'refs/heads/main';
export const EXPECTED_REPOSITORY = 'mistercimba/vinted-retro-search';
export const ENVIRONMENT_NAME = SYNTHETIC_CANARY_ENVIRONMENT;
export const SYNTHETIC_MESSAGE = SYNTHETIC_ALERT_CONTENT;
export const CONFIRMATION_VALUE = SYNTHETIC_CANARY_CONFIRMATION;
export const HTTP_TIMEOUT_MS = REQUEST_TIMEOUT_MS;
export const ENVIRONMENT_VERIFY_TIMEOUT_MS = 10_000;

function makeRecord({ env, state, httpStatus, now, attempts = 0, elapsedMs = null, acknowledgement = 'none' }) {
  return {
    runId: env.GITHUB_RUN_ID || 'unavailable',
    state,
    httpStatus: Number.isInteger(httpStatus) ? httpStatus : null,
    attempts,
    elapsedMs,
    acknowledgement,
    timestamp: now().toISOString(),
  };
}
const emit = (value, log) => log(JSON.stringify(value));
const safeRefAndRepository = (env) =>
  env.GITHUB_REF === EXPECTED_REF && env.GITHUB_REPOSITORY === EXPECTED_REPOSITORY;

function ensureIsolatedTempPath(env) {
  if (typeof env.RUNNER_TEMP !== 'string' || typeof env.GITHUB_WORKSPACE !== 'string' ||
      !/^\d+$/.test(env.GITHUB_RUN_ID ?? '')) throw new Error('Synthetic canary temp state unavailable');
  const root = path.resolve(env.RUNNER_TEMP);
  const workspace = path.resolve(env.GITHUB_WORKSPACE);
  const stateFile = path.resolve(root, 'discord-synthetic-canary-' + env.GITHUB_RUN_ID + '.json');
  const relative = path.relative(workspace, stateFile);
  if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
    throw new Error('Synthetic canary state must be outside the checkout');
  }
  return { root, stateFile };
}

export async function verifySyntheticCanaryEnvironment({
  env = process.env,
  fetchImpl = globalThis.fetch,
  log = (line) => console.log(line),
  writeOutput = async (name, value) => {
    if (env.GITHUB_OUTPUT) await appendFile(env.GITHUB_OUTPUT, name + '=' + value + '\n', 'utf8');
  },
  now = () => new Date(),
} = {}) {
  const fail = () => {
    emit(makeRecord({ env, state: 'failed', httpStatus: null, now }), log);
    return false;
  };
  if (!safeRefAndRepository(env) ||
      typeof env.GITHUB_TOKEN !== 'string' || env.GITHUB_TOKEN.length === 0 ||
      typeof env.GITHUB_API_URL !== 'string' ||
      typeof fetchImpl !== 'function') return fail();

  let endpoint;
  try {
    const base = new URL(env.GITHUB_API_URL);
    if (base.protocol !== 'https:') return fail();
    endpoint = new URL('/repos/' + EXPECTED_REPOSITORY + '/environments/' + ENVIRONMENT_NAME, base);
  } catch {
    return fail();
  }

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        accept: 'application/vnd.github+json',
        authorization: 'Bearer ' + env.GITHUB_TOKEN,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(ENVIRONMENT_VERIFY_TIMEOUT_MS),
    });
  } catch {
    return fail();
  }
  if (!response || response.status !== 200) return fail();
  await writeOutput('environment_verified', 'true');
  return true;
}

/**
 * Manual synthetic-only path: the production sender renders and sends the
 * marked payload; production reserve/finish functions operate solely on a
 * unique runner-temp file that is never initialized from production state.
 */
export async function sendOneSyntheticDiscordMessage({
  env = process.env,
  fetchImpl = globalThis.fetch,
  log = (line) => console.log(line),
  now = () => new Date(),
  monotonicNow = () => performance.now(),
} = {}) {
  const fail = (httpStatus = null, elapsedMs = null, attempts = 0) => {
    const record = makeRecord({ env, state: 'failed', httpStatus, now, attempts, elapsedMs });
    emit(record, log);
    return { ok: false, record };
  };

  let paths;
  try {
    validateSyntheticCanaryInvocation(env);
    if (!safeRefAndRepository(env) || typeof fetchImpl !== 'function') return fail();
    paths = ensureIsolatedTempPath(env);
  } catch {
    return fail();
  }

  const { root, stateFile } = paths;
  const runId = String(env.GITHUB_RUN_ID);
  const intentKey = createHash('sha256').update('discord-synthetic-canary:' + runId).digest('hex');
  const intent = {
    intentKey,
    identityHash: createHash('sha256').update('TEST/SYNTHETIC:' + runId).digest('hex').slice(0, 16),
    source: 'vinted',
    finalClassification: 'TEST/SYNTHETIC',
    decisionAt: now().toISOString(),
    deltas: ['TEST/SYNTHETIC'],
    synthetic: true,
    syntheticMarker: 'TEST/SYNTHETIC',
  };
  const claim = reserveIntent({ version: 1, deliveries: {} }, intent, {
    runId, runAttempt: 1, claimedAt: now().toISOString(),
  });
  if (!claim.reserved) return fail();
  try {
    await mkdir(root, { recursive: true });
    await writeFile(stateFile, JSON.stringify(claim.state), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } catch {
    return fail();
  }

  let result;
  try {
    result = await sendOneDiscordAlert(intent, { env, fetchImpl, now: monotonicNow });
  } catch {
    result = { outcome: 'gate-or-render-error', httpStatus: null, attempts: 0, elapsedMs: 0 };
  }
  const finishedAt = now().toISOString();
  const finishedState = finishIntent(claim.state, intentKey, result, finishedAt);
  try {
    await writeFile(stateFile, JSON.stringify(finishedState), { encoding: 'utf8', mode: 0o600 });
  } catch {
    return fail(result.httpStatus, result.elapsedMs, result.attempts);
  }

  const acknowledged = finishedState.deliveries[intentKey].status === 'acknowledged';
  const record = makeRecord({
    env,
    state: acknowledged ? 'success' : 'failed',
    httpStatus: result.httpStatus,
    now,
    attempts: result.attempts,
    elapsedMs: result.elapsedMs,
    acknowledgement: acknowledged ? 'after-http-2xx' : 'none',
  });
  emit(record, log);
  return { ok: acknowledged, record };
}

async function main() {
  const mode = process.argv[2];
  if (mode === 'preflight') {
    if (!await verifySyntheticCanaryEnvironment()) process.exitCode = 1;
    return;
  }
  if (mode === 'send') {
    if (!(await sendOneSyntheticDiscordMessage()).ok) process.exitCode = 1;
    return;
  }
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file:').href) await main();
