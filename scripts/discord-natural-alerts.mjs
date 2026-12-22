import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { isCutListing } from './listing-cut.mjs';
import { reportUrl } from './collection-links.mjs';
import { listingTextLine } from './listing-text-signals.mjs';

export const MAX_MESSAGES_PER_RUN = 1;
export const MAX_DELIVERIES = 30_000;
const MAX_CONTENT_LENGTH = 1_900;
const REPOSITORY = 'mistercimba/retro-deal-hunter';
const SHORTLIST_PATH = 'data/deal-shortlist.json';
/** A delivery normally waits ~10 min for the other producer; older output is never recovered. */
export const MAX_RECOVERY_AGE_MS = 60 * 60_000;
export const REQUEST_TIMEOUT_MS = 3_000;
export const DELIVERY_ENVIRONMENT = 'discord-shadow-canary';
export const DELIVERY_CONFIRMATION = 'AUTHORIZE_DISCORD_NATURAL_ALERT';
export const SYNTHETIC_CANARY_CONFIRMATION = 'CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE';
export const SYNTHETIC_CANARY_WORKFLOW = 'Discord Synthetic Canary';
export const SYNTHETIC_CANARY_ENVIRONMENT = 'discord-shadow-canary';
export const SYNTHETIC_ALERT_CONTENT = '🧪 TEST/SYNTHETIC — Discord delivery canary\nNo marketplace listing; transport and HTTP 2xx acknowledgement check only.';

const SOURCES = Object.freeze({
  438107273: { source: 'olx', workflow: 'OLX Retro Search', statePath: 'data/olx-production-run.json', hours: [2, 5, 8, 11, 14, 17, 20, 23], minute: 23 },
  438107285: { source: 'vinted', workflow: 'Vinted Retro Search', statePath: 'data/vinted-production-run.json', hours: [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23], minute: 20 },
});
const FINAL_CLASSES = new Set(['🔥 Strong Deal', '🔥 GRANDA BLAST']);
const validDate = (value) => Number.isFinite(Date.parse(value ?? ''));
const hash = (value) => createHash('sha256').update(value).digest('hex');
const asBool = (value) => value === true || value === 'true';

export function producerSource(run) {
  return SOURCES[Number(run?.workflow_id)] ?? null;
}

/** Capture immutable Actions provenance in the same published shortlist commit. */
export async function publisherRunMetadata(env = process.env) {
  const workflow = String(env.GITHUB_WORKFLOW ?? '');
  const source = Object.values(SOURCES).find((entry) => entry.workflow === workflow);
  const runId = String(env.GITHUB_RUN_ID ?? '');
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT);
  if (!source || !/^\d+$/.test(runId) || !Number.isInteger(runAttempt) || runAttempt < 1) return null;
  let event = {};
  try { event = JSON.parse(await fs.readFile(env.GITHUB_EVENT_PATH, 'utf8')); } catch { return null; }
  const eventName = String(env.GITHUB_EVENT_NAME ?? '');
  let triggerSource = 'manual';
  let forced = false;
  if (eventName === 'schedule') {
    triggerSource = 'native_schedule_fallback';
  } else if (eventName === 'workflow_dispatch') {
    triggerSource = String(event.inputs?.trigger_source ?? 'manual');
    forced = asBool(event.inputs?.force);
  }
  return {
    workflow: source.workflow,
    workflowId: Object.entries(SOURCES).find(([, entry]) => entry === source)?.[0],
    runId,
    runAttempt,
    event: eventName,
    triggerSource,
    forced,
  };
}

function isExpectedExternalSlot(source, value) {
  if (!validDate(value)) return false;
  const date = new Date(value);
  if (!source.hours.includes(date.getUTCHours())) return false;
  const offset = Math.abs((date.getUTCMinutes() - source.minute) * 60 + date.getUTCSeconds());
  return offset <= 5 * 60;
}


/**
 * Only recover alerts when EVERY prior producer attempt definitely failed.
 * This is checked against authenticated GitHub attempt history, not guessed
 * from the successful retry's run_attempt value. Any missing/mismatched API
 * evidence fails closed before an alert can be reserved or posted.
 */
export async function attestFailedProducerAttempts(run, {
  token = '',
  repository = '',
  fetchImpl = globalThis.fetch,
} = {}) {
  const attempt = Number(run?.run_attempt);
  if (!Number.isSafeInteger(attempt) || attempt < 1 || attempt > 5) return false;
  if (attempt === 1) return true;
  if (repository !== REPOSITORY ||
      !/^\d+$/.test(String(run?.id ?? '')) || !token ||
      typeof fetchImpl !== 'function') return false;

  for (let previous = 1; previous < attempt; previous += 1) {
    try {
      const response = await fetchImpl(
        `https://api.github.com/repos/${repository}/actions/runs/${run.id}/attempts/${previous}`,
        {
          headers: {
            accept: 'application/vnd.github+json',
            authorization: `Bearer ${token}`,
            'x-github-api-version': '2022-11-28',
          },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (response?.status !== 200) return false;
      const prior = await response.json();
      if (String(prior?.id) !== String(run.id) ||
          Number(prior.run_attempt) !== previous ||
          prior.status !== 'completed' ||
          !['failure', 'cancelled', 'timed_out'].includes(prior.conclusion) ||
          String(prior.workflow_id) !== String(run.workflow_id) ||
          prior.head_sha !== run.head_sha ||
          prior.head_branch !== 'main' || prior.event !== run.event) return false;
    } catch {
      return false;
    }
  }
  return true;
}

const publishedBy = (shortlist, run) =>
  String(shortlist?.meta?.publisherRun?.runId) === String(run?.id) &&
  Number(shortlist?.meta?.publisherRun?.runAttempt) === Number(run?.run_attempt);

/**
 * When the other producer has replaced the shortlist while this delivery waited for the
 * shared lock (#59), read the one this run published, from its own commit on main.
 * Returns null when it is not needed, too old, or cannot be proven.
 */
export async function recoverPublishedSnapshot(run, currentShortlist, {
  token = '',
  repository = '',
  now = Date.now(),
  fetchImpl = globalThis.fetch,
} = {}) {
  const source = producerSource(run);
  const since = run?.run_started_at || run?.created_at;
  const until = run?.updated_at;
  if (!source || publishedBy(currentShortlist, run) || run.conclusion !== 'success' ||
      run.head_branch !== 'main' || !validDate(since) || !validDate(until) ||
      repository !== REPOSITORY || !token) return null;
  const age = now - Date.parse(until);
  if (age < 0 || age > MAX_RECOVERY_AGE_MS) return null;

  const get = async (route, params, accept) => {
    const response = await fetchImpl(
      `https://api.github.com/repos/${REPOSITORY}/${route}?${new URLSearchParams(params)}`,
      {
        headers: { accept, authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' },
        signal: AbortSignal.timeout(5000),
      },
    );
    if (response?.status !== 200) throw new Error('GitHub request failed');
    return response.json();
  };
  const fileAt = (file, ref) => get(`contents/${file}`, { ref }, 'application/vnd.github.raw+json');

  try {
    const commits = await get('commits', {
      sha: 'main', path: SHORTLIST_PATH, since, until, per_page: '10',
    }, 'application/vnd.github+json');
    for (const { sha } of commits) {
      const shortlist = await fileAt(SHORTLIST_PATH, sha);
      if (!publishedBy(shortlist, run)) continue;
      return { shortlist, productionState: await fileAt(source.statePath, sha) };
    }
  } catch {
    return null;
  }
  return null;
}

function stateMatchesRun(state, run, producer) {
  const startedAt = Date.parse(run.run_started_at || run.created_at);
  const completedAt = Date.parse(state?.completedAt);
  const updatedAt = Date.parse(run.updated_at);
  return state?.version === 1 && state?.status === 'success' &&
    String(state.runId) === String(run.id) &&
    state.triggerSource === producer.triggerSource &&
    validDate(state.completedAt) && Number.isFinite(startedAt) &&
    Number.isFinite(updatedAt) && completedAt >= startedAt && completedAt <= updatedAt;
}

/** Qualify only a successful natural producer and the exact shortlist it published. */
export function qualifyNaturalSnapshot({ event, productionState, shortlist, retryAttested = false }) {
  const run = event?.workflow_run;
  const source = producerSource(run);
  const producerAttempt = Number(run?.run_attempt);
  if (!run || !source || run.conclusion !== 'success' || run.head_branch !== 'main' ||
      !Number.isSafeInteger(producerAttempt) || producerAttempt < 1 || producerAttempt > 5) {
    return { accepted: false, reason: 'producer-run-not-eligible' };
  }
  if (producerAttempt > 1 && !retryAttested) {
    return { accepted: false, reason: 'producer-retry-not-attested' };
  }

  const publisher = shortlist?.meta?.publisherRun;
  const startedAt = Date.parse(run.run_started_at || run.created_at);
  const updatedAt = Date.parse(run.updated_at);
  const generatedAt = Date.parse(shortlist?.meta?.generatedAt);
  if (shortlist?.meta?.status !== 'current' || !publisher ||
      String(publisher.runId) !== String(run.id) ||
      Number(publisher.runAttempt) !== producerAttempt || publisher.workflow !== source.workflow ||
      Number(publisher.workflowId) !== Number(run.workflow_id) ||
      publisher.event !== run.event || !Number.isFinite(startedAt) ||
      !Number.isFinite(updatedAt) || !Number.isFinite(generatedAt) ||
      generatedAt < startedAt || generatedAt > updatedAt) {
    return { accepted: false, reason: 'published-shortlist-does-not-match-producer-run' };
  }

  if (run.event === 'schedule') {
    if (publisher.triggerSource !== 'native_schedule_fallback' || publisher.forced) {
      return { accepted: false, reason: 'scheduled-origin-not-attested' };
    }
  } else if (run.event === 'workflow_dispatch') {
    if (publisher.triggerSource !== 'external_scheduler' || publisher.forced ||
        !isExpectedExternalSlot(source, run.created_at) ||
        !stateMatchesRun(productionState, run, publisher)) {
      return { accepted: false, reason: 'external-scheduler-origin-not-attested' };
    }
  } else {
    return { accepted: false, reason: 'producer-event-not-natural' };
  }

  const rows = Array.isArray(shortlist.items) ? shortlist.items : [];
  const byIdentity = new Map();
  const conflicted = new Set();
  for (const item of rows) {
    const itemSource = item?.source;
    const id = item?.id;
    const deltas = Array.isArray(item?.notification?.deltas)
      ? [...new Set(item.notification.deltas.map((value) => String(value).trim()).filter(Boolean))].sort()
      : [];
    if (!['olx', 'vinted'].includes(itemSource) || !FINAL_CLASSES.has(item?.class) ||
        item?.notification?.shouldNotify !== true || !deltas.length ||
        !['string', 'number'].includes(typeof id) || !String(id).trim() ||
        !validDate(item?.notification?.notifiedAt) ||
        item.notification.key !== `${itemSource}:${String(id).trim()}`) continue;
    // Japanese releases and box/manual-only listings never alert (#36), same rule as the digest.
    if (isCutListing(item.title)) continue;

    const identity = JSON.stringify([itemSource, String(id).trim()]);
    if (conflicted.has(identity)) continue;
    const identityHash = hash(identity).slice(0, 16);
    const decisionAt = new Date(item.notification.notifiedAt).toISOString();
    const intentKey = hash(JSON.stringify([identity, item.class, decisionAt, deltas]));
    const candidate = {
      intentKey, identityHash, source: itemSource, finalClassification: item.class,
      decisionAt, deltas,
      listingId: String(id).trim(),
      title: typeof item.title === 'string' ? item.title : '',
      url: typeof item.url === 'string' ? item.url : '',
      askPrice: item.askPrice !== null && item.askPrice !== undefined && item.askPrice !== '' &&
        Number.isFinite(Number(item.askPrice)) ? Number(item.askPrice) : null,
      listingText: item.listingText && typeof item.listingText === 'object' ? item.listingText : null,
    };
    const previous = byIdentity.get(identity);
    if (!previous) byIdentity.set(identity, candidate);
    else if (previous.intentKey !== candidate.intentKey) {
      byIdentity.delete(identity);
      conflicted.add(identity);
    }
  }
  const candidates = [...byIdentity.values()];
  const sourceCounts = { olx: 0, vinted: 0 };
  for (const candidate of candidates) sourceCounts[candidate.source] += 1;

  return {
    accepted: true,
    reason: candidates.length ? 'qualified-current-intents' : 'no-current-final-intent',
    eligibleCount: candidates.length,
    sourceCounts,
    candidates,
  };
}

export function normalizeDeliveryState(payload = {}) {
  if (!payload || (payload.version !== undefined && payload.version !== 1) ||
      (payload.deliveries !== undefined && (!payload.deliveries || typeof payload.deliveries !== 'object' || Array.isArray(payload.deliveries)))) {
    throw new Error('Discord delivery state is invalid');
  }
  const deliveries = payload.deliveries ?? {};
  if (Object.keys(deliveries).length > MAX_DELIVERIES) throw new Error('Discord delivery state capacity reached');
  for (const [key, value] of Object.entries(deliveries)) {
    if (!/^[a-f0-9]{64}$/.test(key) || value?.intentKey !== key ||
        !['claimed', 'acknowledged', 'failed'].includes(value?.status)) {
      throw new Error('Discord delivery state is invalid');
    }
  }
  return { version: 1, deliveries: { ...deliveries } };
}

/** Every new 🔥 of the run that fits in its single message, in shortlist order (#52). */
export function selectNewIntents(qualification, deliveryState) {
  const state = normalizeDeliveryState(deliveryState);
  const candidates = qualification?.accepted && Array.isArray(qualification.candidates)
    ? qualification.candidates : [];
  // A listing that cannot be rendered safely must not cost the others their alert.
  const fresh = candidates.filter((candidate) => !state.deliveries[candidate.intentKey] && isRenderable(candidate));
  const selected = fresh.slice(0, groupAlert(fresh).shown);
  return {
    candidates: selected,
    eligibleCount: Number(qualification?.eligibleCount) || 0,
    sourceCounts: qualification?.sourceCounts ?? { olx: 0, vinted: 0 },
    suppressedCount: candidates.length - selected.length,
  };
}

export function reserveIntent(deliveryState, intent, { runId, runAttempt, claimedAt }) {
  const state = normalizeDeliveryState(deliveryState);
  if (!intent || !/^[a-f0-9]{64}$/.test(intent.intentKey ?? '') || !['olx', 'vinted'].includes(intent.source)) {
    throw new Error('Discord delivery intent is invalid');
  }
  if (state.deliveries[intent.intentKey]) return { reserved: false, state };
  if (Object.keys(state.deliveries).length >= MAX_DELIVERIES) throw new Error('Discord delivery state capacity reached');
  state.deliveries[intent.intentKey] = {
    intentKey: intent.intentKey,
    identityHash: intent.identityHash,
    source: intent.source,
    finalClassification: intent.finalClassification,
    decisionAt: intent.decisionAt,
    status: 'claimed',
    claimedAt,
    runId: String(runId),
    runAttempt: Number(runAttempt),
    deltas: [...intent.deltas],
  };
  return { reserved: true, state };
}

/** Claims all the listings of one message, or none. */
export function reserveIntents(deliveryState, intents, context) {
  if (!Array.isArray(intents) || !intents.length) throw new Error('Discord delivery candidate is absent');
  let state = normalizeDeliveryState(deliveryState);
  for (const intent of intents) {
    const result = reserveIntent(state, intent, context);
    if (!result.reserved) return { reserved: false, state: normalizeDeliveryState(deliveryState) };
    state = result.state;
  }
  return { reserved: true, state };
}

function transportElapsedMs(result) {
  return result?.attempts === 1 && typeof result.elapsedMs === 'number' &&
    Number.isFinite(result.elapsedMs) && result.elapsedMs >= 0
    ? Math.round(result.elapsedMs) : null;
}

export function finishIntent(deliveryState, intentKey, result, finishedAt) {
  const state = normalizeDeliveryState(deliveryState);
  const record = state.deliveries[intentKey];
  if (!record || record.status !== 'claimed') throw new Error('Discord delivery claim is missing or already finished');
  const status = Number.isInteger(result?.httpStatus) ? result.httpStatus : null;
  if (status !== null && status >= 200 && status <= 299) {
    state.deliveries[intentKey] = {
      ...record, status: 'acknowledged', acknowledgedAt: finishedAt, httpStatus: status,
      elapsedMs: transportElapsedMs(result),
    };
  } else {
    state.deliveries[intentKey] = {
      ...record, status: 'failed', finishedAt, httpStatus: status,
      transportError: result?.outcome === 'transport-error',
      elapsedMs: transportElapsedMs(result),
    };
  }
  return state;
}

function alertParts(intent) {
  if (!intent || !['olx', 'vinted'].includes(intent.source) || !FINAL_CLASSES.has(intent.finalClassification)) {
    throw new Error('Discord alert payload rejected');
  }
  let listingUrl;
  try { listingUrl = new URL(intent.url); } catch { throw new Error('Discord alert URL rejected'); }
  const allowedHost = intent.source === 'olx'
    ? ['olx.pt', 'www.olx.pt'].includes(listingUrl.hostname)
    : ['vinted.pt', 'www.vinted.pt'].includes(listingUrl.hostname);
  if (listingUrl.protocol !== 'https:' || !allowedHost || listingUrl.username || listingUrl.password) {
    throw new Error('Discord alert URL rejected');
  }
  const title = String(intent.title ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 500)
    .replace(/@(everyone|here)/gi, '@\u200b$1');
  if (!title) throw new Error('Discord alert title missing');
  return {
    title,
    url: listingUrl.toString(),
    label: intent.finalClassification === '🔥 GRANDA BLAST' ? 'GRANDA BLAST' : 'Strong Deal',
    state: intent.listingText ? listingTextLine(intent.listingText) : null,
    // «reportar» opens the listing in the Collection's Ofertas with the report reasons showing (#574, part 2).
    report: reportUrl(intent.source, intent.listingId),
  };
}

function singleAlert(intent) {
  const { title, url, label, state, report } = alertParts(intent);
  const price = Number.isFinite(intent.askPrice) ? `\n${intent.askPrice.toFixed(2)} €` : '';
  return `🔥 ${label} · ${intent.source.toUpperCase()}\n${title}${price}${state ? `\n${state}` : ''}\n${url}${report ? `\n[reportar](<${report}>)` : ''}`;
}

function groupLine(intent, withReport) {
  const { title, url, label, state, report } = alertParts(intent);
  const plain = title.replace(/[[\]()<>*_`~|\\]/g, ' ').replace(/\s+/g, ' ').trim() || 'anúncio';
  const short = plain.length > 60 ? `${plain.slice(0, 59).trimEnd()}…` : plain;
  // Encoded so that no character of the URL can close the masked link.
  const href = url.replace(/\(/g, '%28').replace(/\)/g, '%29');
  const price = Number.isFinite(intent.askPrice) ? ` — **${intent.askPrice.toFixed(2)} €**` : '';
  return `🔥 ${label === 'GRANDA BLAST' ? '**GRANDA BLAST** ' : ''}[${short}](<${href}>)${price}${state ? ` · ${state}` : ''}${withReport && report ? ` · [reportar](<${report}>)` : ''}`;
}

/** The message for the 🔥 of one run. One listing keeps its own layout, several get one line each.
 *  When space is short the «reportar» links go first, then the last listings. */
function groupAlert(intents) {
  if (!intents.length) return { content: '', shown: 0 };
  if (intents.length === 1) return { content: singleAlert(intents[0]), shown: 1 };
  const sources = [...new Set(intents.map((intent) => intent.source.toUpperCase()))].join(' + ');
  const build = (count, withReport) => [`🔥 ${count} muito baratos · ${sources}`,
    ...intents.slice(0, count).map((intent) => groupLine(intent, withReport))].join('\n');
  let content = build(intents.length, true);
  let shown = intents.length;
  if (content.length > MAX_CONTENT_LENGTH) content = build(shown, false);
  while (content.length > MAX_CONTENT_LENGTH && shown > 2) {
    shown -= 1;
    content = build(shown, false);
  }
  return content.length > MAX_CONTENT_LENGTH ? { content: singleAlert(intents[0]), shown: 1 } : { content, shown };
}

function isRenderable(intent) {
  try { return singleAlert(intent).length <= MAX_CONTENT_LENGTH; } catch { return false; }
}

/** One Discord payload for one listing or for all the listings of a run. */
export function renderNaturalAlert(intentOrList) {
  if (intentOrList?.synthetic === true) {
    if (intentOrList.syntheticMarker !== 'TEST/SYNTHETIC') throw new Error('Discord synthetic payload rejected');
    return { content: SYNTHETIC_ALERT_CONTENT, allowed_mentions: { parse: [] } };
  }
  const intents = Array.isArray(intentOrList) ? intentOrList : [intentOrList];
  if (!intents.length) throw new Error('Discord alert payload rejected');
  const { content, shown } = groupAlert(intents);
  if (content.length > MAX_CONTENT_LENGTH || shown !== intents.length) throw new Error('Discord alert payload exceeds safe size');
  return { content, allowed_mentions: { parse: [] } };
}

export function validateSyntheticCanaryInvocation(env) {
  if (env.GITHUB_EVENT_NAME !== 'workflow_dispatch' || env.GITHUB_WORKFLOW !== SYNTHETIC_CANARY_WORKFLOW ||
      env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_REPOSITORY !== 'mistercimba/retro-deal-hunter' ||
      env.GITHUB_RUN_ATTEMPT !== '1' || env.DISCORD_SHADOW_CANARY_ENVIRONMENT !== SYNTHETIC_CANARY_ENVIRONMENT ||
      env.CONFIRM_ONE_SYNTHETIC_MESSAGE !== SYNTHETIC_CANARY_CONFIRMATION) {
    throw new Error('Discord synthetic canary runtime gate rejected');
  }
}

function validateSendEnvironment(env, intent) {
  if (intent?.synthetic === true) {
    validateSyntheticCanaryInvocation(env);
  } else if (env.GITHUB_EVENT_NAME !== 'workflow_run' || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_RUN_ATTEMPT !== '1' || env.DISCORD_NATURAL_ALERT_ENVIRONMENT !== DELIVERY_ENVIRONMENT ||
      env.DISCORD_NATURAL_ALERT_CONFIRMATION !== DELIVERY_CONFIRMATION) {
    throw new Error('Discord natural delivery runtime gate rejected');
  }
  let url;
  try { url = new URL(env.DISCORD_SHADOW_WEBHOOK_URL ?? ''); } catch { throw new Error('Discord Environment webhook is unavailable or invalid'); }
  if (url.protocol !== 'https:' || url.hostname !== 'discord.com' ||
      !/^\/api\/webhooks\/[^/]+\/[^/]+\/?$/.test(url.pathname)) {
    throw new Error('Discord Environment webhook is unavailable or invalid');
  }
  return url.toString();
}

export async function sendOneDiscordAlert(intent, {
  env, fetchImpl = globalThis.fetch, now = () => performance.now(),
  setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) {
  if (MAX_MESSAGES_PER_RUN !== 1) throw new Error('Discord per-run message bound changed');
  const webhookUrl = validateSendEnvironment(env ?? {}, intent);
  const body = renderNaturalAlert(intent);
  if (typeof fetchImpl !== 'function') return { outcome: 'transport-error', httpStatus: null, attempts: 0, elapsedMs: 0 };
  const started = now();
  const controller = new AbortController();
  const timer = setTimer(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(webhookUrl, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body), redirect: 'manual', signal: controller.signal,
    });
    const elapsedMs = Math.max(0, Math.round(now() - started));
    const httpStatus = response && Number.isInteger(response.status) ? response.status : null;
    return {
      outcome: httpStatus >= 200 && httpStatus <= 299 ? 'http-2xx' : 'http-non-2xx',
      httpStatus, attempts: 1, elapsedMs,
    };
  } catch {
    return { outcome: 'transport-error', httpStatus: null, attempts: 1, elapsedMs: Math.max(0, Math.round(now() - started)) };
  } finally {
    clearTimer(timer);
  }
}

async function readJson(file, { optional = false } = {}) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) {
    if (optional && error?.code === 'ENOENT') return { version: 1, deliveries: {} };
    throw error;
  }
}

async function writeJson(file, payload) {
  await fs.mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(payload, null, 2)}\n`);
}

async function emitOutput(values) {
  if (process.env.GITHUB_OUTPUT) {
    await fs.appendFile(process.env.GITHUB_OUTPUT, Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  }
}

function naturalSourcePath(run) {
  const source = producerSource(run);
  return source?.statePath ?? null;
}

async function qualifyCli([eventPath, shortlistPath, repoRoot, outputPath]) {
  if (!eventPath || !shortlistPath || !repoRoot || !outputPath) throw new Error('qualify expects event, shortlist, repository root and temp output paths');
  const event = await readJson(eventPath);
  const run = event.workflow_run;
  const sourcePath = naturalSourcePath(run);
  let productionState = sourcePath ? await readJson(path.join(repoRoot, sourcePath), { optional: true }) : null;
  let shortlist = await readJson(shortlistPath);
  const deliveryState = await readJson(path.join(repoRoot, 'data/discord-delivery-state.json'), { optional: true });
  const github = { token: process.env.GH_TOKEN, repository: process.env.GITHUB_REPOSITORY };
  const retryAttested = await attestFailedProducerAttempts(run, github);
  const recovered = await recoverPublishedSnapshot(run, shortlist, github);
  if (recovered) ({ shortlist, productionState } = recovered);
  const qualification = qualifyNaturalSnapshot({ event, productionState, shortlist, retryAttested });
  const selected = selectNewIntents(qualification, deliveryState);
  const payload = {
    accepted: qualification.accepted,
    reason: qualification.reason,
    eligibleCount: selected.eligibleCount,
    sourceCounts: selected.sourceCounts,
    suppressedCount: selected.suppressedCount,
    candidates: selected.candidates,
    upstreamRunId: String(run?.id ?? ''),
    upstreamRunAttempt: Number(run?.run_attempt),
  };
  await writeJson(outputPath, payload);
  await emitOutput({
    has_candidate: String(payload.candidates.length > 0),
    eligible_count: payload.eligibleCount,
    eligible_olx: payload.sourceCounts.olx,
    eligible_vinted: payload.sourceCounts.vinted,
    suppressed_count: payload.suppressedCount,
  });
  process.stdout.write(`Discord natural qualification: accepted=${payload.accepted} eligible=${payload.eligibleCount} selected=${payload.candidates.length} suppressed=${payload.suppressedCount} snapshot=${recovered ? 'recovered' : 'current'} reason=${payload.reason}.\n`);
}

async function reserveCli([payloadPath, statePath]) {
  if (!payloadPath || !statePath) throw new Error('reserve expects qualification payload and delivery-state paths');
  const payload = await readJson(payloadPath);
  const state = await readJson(statePath, { optional: true });
  const result = reserveIntents(state, payload.candidates, {
    runId: payload.upstreamRunId,
    runAttempt: Number(payload.upstreamRunAttempt),
    claimedAt: new Date().toISOString(),
  });
  if (!result.reserved) throw new Error('Discord delivery was already reserved');
  await writeJson(statePath, result.state);
  process.stdout.write(`Discord natural delivery: ${payload.candidates.length} intent(s) reserved for one message; no message sent.\n`);
}

async function sendCli([payloadPath, resultPath]) {
  if (!payloadPath || !resultPath) throw new Error('send expects qualification payload and temp result paths');
  const payload = await readJson(payloadPath);
  let result;
  try {
    result = await sendOneDiscordAlert(payload.candidates, { env: process.env });
  } catch {
    result = { outcome: 'configuration-rejected', httpStatus: null, attempts: 0, elapsedMs: 0 };
  }
  await writeJson(resultPath, result);
  await emitOutput({
    outcome: result.outcome,
    http_status: result.httpStatus ?? 'none',
    attempts: result.attempts,
    elapsed_ms: result.elapsedMs,
  });
  process.stdout.write(`Discord natural delivery result: outcome=${result.outcome} http=${result.httpStatus ?? 'none'} attempts=${result.attempts} elapsed_ms=${transportElapsedMs(result) ?? 'unmeasured'}.\n`);
}

async function finishCli([payloadPath, resultPath, statePath]) {
  if (!payloadPath || !resultPath || !statePath) throw new Error('finish expects qualification, result and delivery-state paths');
  const payload = await readJson(payloadPath);
  const result = await readJson(resultPath);
  const state = await readJson(statePath);
  const finishedAt = new Date().toISOString();
  const next = payload.candidates.reduce((current, intent) => finishIntent(current, intent.intentKey, result, finishedAt), state);
  await writeJson(statePath, next);
  const record = next.deliveries[payload.candidates[0].intentKey];
  await emitOutput({ acknowledgement: record.status === 'acknowledged' ? 'persisted-after-http-2xx' : 'not-acknowledged' });
  process.stdout.write(`Discord delivery state: ${record.status}; listings=${payload.candidates.length} http=${record.httpStatus ?? 'none'} elapsed_ms=${record.elapsedMs ?? 'unmeasured'}.\n`);
}

async function summaryCli([payloadPath, resultPath]) {
  const payload = await readJson(payloadPath);
  const result = payload.candidates?.length ? await readJson(resultPath) : null;
  const status = result?.httpStatus ?? 'not attempted';
  const outcome = result?.outcome ?? (payload.accepted ? payload.reason : 'producer-rejected');
  const lines = [
    '## Natural Discord alert delivery', '',
    `- Producer accepted: ${payload.accepted}`,
    `- Current eligible intents: ${payload.eligibleCount} (OLX ${payload.sourceCounts.olx}, Vinted ${payload.sourceCounts.vinted})`,
    `- Listings in the message: ${payload.candidates?.length ?? 0}`,
    `- Messages attempted: ${result?.attempts ?? 0}`,
    `- Outcome: ${outcome}`,
    `- HTTP status: ${status}`,
    `- HTTP elapsed (ms): ${transportElapsedMs(result) ?? 'unmeasured'}`,
    '- Acknowledgement rule: persist only after HTTP 2xx',
  ];
  if (process.env.GITHUB_STEP_SUMMARY) await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
  process.stdout.write(`Discord natural aggregate: accepted=${payload.accepted} eligible=${payload.eligibleCount} attempted=${result?.attempts ?? 0} http=${status} elapsed_ms=${transportElapsedMs(result) ?? 'unmeasured'}.\n`);
}

async function main() {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'qualify') return qualifyCli(args);
  if (mode === 'reserve') return reserveCli(args);
  if (mode === 'send') return sendCli(args);
  if (mode === 'finish') return finishCli(args);
  if (mode === 'summary') return summaryCli(args);
  throw new Error('Usage: discord-natural-alerts.mjs <qualify|reserve|send|finish|summary> ...');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
