// Staged R4 transport only. No CLI, schedule, state writes or producer integration.
const LIMIT = 512 * 1024, TTL = 300_000;
const unavailable = reason => ({ status: 'unavailable', reason });
const invalid = reason => ({ status: 'invalid', reason });
const string = (value, max, required = false) => typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) && (!required || value.trim().length > 0);
function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return NaN;
  const n = Date.parse(value);
  return Number.isFinite(n) && new Date(n).toISOString() === value ? n : NaN;
}

export function validateTargetRows(values) {
  if (!Array.isArray(values) || values.length > 1000) return invalid('targets');
  const seen = new Set(), targets = [];
  for (const row of values) {
    if (!row || !string(row.targetId, 256, true) || !string(row.title, 512, true) || !string(row.platform, 128, true) || !string(row.priority, 100) || !string(row.requirementsText, 2000)) return invalid('target-fields');
    const key = 'v1:' + JSON.stringify([row.targetId, row.platform, row.title]);
    if (row.key !== key || seen.has(key) || (row.ceilingEur !== null && (typeof row.ceilingEur !== 'number' || !Number.isFinite(row.ceilingEur) || row.ceilingEur < 0))) return invalid('target-identity-or-ceiling');
    seen.add(key); targets.push({ key, targetId: row.targetId, title: row.title, platform: row.platform, priority: row.priority, requirementsText: row.requirementsText, ceilingEur: row.ceilingEur });
  }
  return { status: 'ok', targets };
}

export function validateTargetProjection(value, now = Date.now()) {
  if (!value || value.status !== 'ok' || value.schemaVersion !== 1 || value.source !== 'collection-wishlist' || value.mode !== 'contract-only' || value.requirementsMapping !== 'unmapped') return invalid('contract');
  const read = instant(value.sourceReadAt), updated = instant(value.sourceUpdatedAt), generated = instant(value.generatedAt), expiry = instant(value.expiresAt);
  if (![now, read, updated, generated, expiry].every(Number.isFinite) || updated > read || read > generated || generated > now || expiry !== read + TTL || now >= expiry) return invalid('freshness');
  const checked = validateTargetRows(value.targets);
  if (checked.status !== 'ok') return checked;
  const targets = checked.targets;
  const excluded = {};
  for (const key of ['ordered', 'inactive', 'unknown-state', 'acquired', 'ambiguous']) {
    const count = value.excluded?.[key];
    if (!Number.isSafeInteger(count) || count < 0 || count > 1000) return invalid('exclusions');
    excluded[key] = count;
  }
  if (targets.length + Object.values(excluded).reduce((a, b) => a + b, 0) > 1000) return invalid('row-limit');
  // Rebuild the boundary object; never forward arbitrary personal/provider fields.
  return { status: 'ok', projection: { schemaVersion: 1, source: 'collection-wishlist', mode: 'contract-only', requirementsMapping: 'unmapped', generatedAt: value.generatedAt, sourceReadAt: value.sourceReadAt, sourceUpdatedAt: value.sourceUpdatedAt, expiresAt: value.expiresAt, targets, excluded } };
}

export async function readRetroHubTargets({ token, url = 'https://retro-collection-psi.vercel.app/api/hunter/targets', fetchImpl = fetch, now = Date.now } = {}) {
  if (!string(token, 1024, true) || token.length < 32 || /\s/.test(token)) return unavailable('not-configured');
  let endpoint;
  try {
    endpoint = new URL(url);
    const host = endpoint.hostname === 'retro-collection-psi.vercel.app' || /^retro-collection-[a-z0-9]+-mistercimbas-projects\.vercel\.app$/.test(endpoint.hostname);
    if (!host || endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port || endpoint.pathname !== '/api/hunter/targets' || endpoint.search || endpoint.hash) return unavailable('unapproved-endpoint');
  } catch { return unavailable('unapproved-endpoint'); }
  try {
    const response = await fetchImpl(endpoint.href, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return unavailable('http-failure');
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') || !response.body) return invalid('response-shape');
    const reader = response.body.getReader(), chunks = []; let bytes = 0;
    try {
      while (true) { const { done, value } = await reader.read(); if (done) break; bytes += value.byteLength; if (bytes > LIMIT) { await reader.cancel(); return invalid('byte-limit'); } chunks.push(value); }
    } finally { reader.releaseLock(); }
    const data = new Uint8Array(bytes); let offset = 0;
    for (const chunk of chunks) { data.set(chunk, offset); offset += chunk.byteLength; }
    let value;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); } catch { return invalid('invalid-json'); }
    return validateTargetProjection(value, now());
  } catch { return unavailable('read-failure'); }
}
