export const DISCORD_SHADOW_ENVIRONMENT = 'discord-shadow-canary';
export const MAX_ALERTS_PER_RUN = 10;
export const PER_REQUEST_TIMEOUT_MS = 3_000;
export const AGGREGATE_TIMEOUT_MS = 30_000;
export const SEND_CONFIRMATION = 'AUTHORIZE_DISCORD_SHADOW_SEND';

function configError(reason) {
  return new Error(`Discord shadow canary configuration rejected: ${reason}`);
}

function validateEnvironment(env) {
  if (env.DISCORD_SHADOW_CANARY_ENVIRONMENT !== DISCORD_SHADOW_ENVIRONMENT) {
    throw configError('unexpected GitHub Environment identity');
  }

  const webhookUrl = env.DISCORD_SHADOW_WEBHOOK_URL;
  if (typeof webhookUrl !== 'string' || webhookUrl.length === 0) {
    throw configError('Environment webhook secret is unavailable');
  }

  let parsed;
  try {
    parsed = new URL(webhookUrl);
  } catch {
    throw configError('Environment webhook secret is not a valid Discord endpoint');
  }
  if (parsed.protocol !== 'https:' ||
      parsed.hostname !== 'discord.com' ||
      !/^\/api\/webhooks\/[^/]+\/[^/]+\/?$/.test(parsed.pathname)) {
    throw configError('Environment webhook secret is not a valid Discord endpoint');
  }
  return webhookUrl;
}

function sendingAuthorized(env) {
  return env.DISCORD_SHADOW_SEND_ENABLED === 'true' &&
    env.DISCORD_SHADOW_SEND_CONFIRMATION === SEND_CONFIRMATION;
}

export async function deliverDiscordShadowAlerts({
  alerts,
  env,
  fetchImpl = globalThis.fetch,
  now = () => performance.now(),
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  if (env.GITHUB_RUN_ATTEMPT !== '1') {
    throw configError('workflow rerun is not permitted');
  }
  const webhookUrl = validateEnvironment(env);
  if (!Array.isArray(alerts)) throw configError('alert batch must be an array');
  if (alerts.length > MAX_ALERTS_PER_RUN) {
    throw configError(`batch exceeds ${MAX_ALERTS_PER_RUN} alerts`);
  }
  if (typeof fetchImpl !== 'function') throw configError('HTTP transport is unavailable');
  for (const alert of alerts) {
    if (!alert || typeof alert.content !== 'string' || alert.content.length === 0) {
      throw configError('alert intent is missing its rendered content');
    }
  }

  if (!sendingAuthorized(env)) {
    return { outcome: 'send-gate-closed', attempts: 0, statuses: [] };
  }
  if (alerts.length === 0) {
    return { outcome: 'no-alert-intents', attempts: 0, statuses: [] };
  }

  const startedAt = now();
  const deadline = startedAt + AGGREGATE_TIMEOUT_MS;
  const statuses = [];

  for (const alert of alerts) {
    const remainingMs = deadline - now();
    if (remainingMs <= 0) throw new Error('Discord shadow canary aggregate timeout exceeded');

    const controller = new AbortController();
    const requestTimeoutMs = Math.min(PER_REQUEST_TIMEOUT_MS, remainingMs);
    const timer = setTimer(() => controller.abort(), requestTimeoutMs);
    let response;
    try {
      response = await fetchImpl(webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content: alert.content }),
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch {
      throw new Error('Discord shadow canary HTTP request failed; batch stopped');
    } finally {
      clearTimer(timer);
    }

    if (now() > deadline) {
      throw new Error('Discord shadow canary aggregate timeout exceeded');
    }
    if (!response || !Number.isInteger(response.status) ||
        response.status < 200 || response.status > 299) {
      const status = response && Number.isInteger(response.status) ? response.status : 'invalid';
      throw new Error(`Discord shadow canary received HTTP ${status}; batch stopped`);
    }
    statuses.push(response.status);
  }

  return { outcome: 'delivered', attempts: statuses.length, statuses };
}

export async function runDiscordShadowCanary(env = process.env) {
  let alerts;
  try {
    alerts = JSON.parse(env.DISCORD_SHADOW_INTENTS_JSON || '[]');
  } catch {
    throw configError('runtime intent input is not valid JSON');
  }
  return deliverDiscordShadowAlerts({ alerts, env });
}

if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  try {
    const result = await runDiscordShadowCanary();
    console.log(`Discord shadow canary outcome=${result.outcome} attempts=${result.attempts}`);
  } catch (error) {
    // Error text is deliberately limited to a fixed reason/status; never echo the webhook or request body.
    console.error(error.message);
    process.exitCode = 1;
  }
}
