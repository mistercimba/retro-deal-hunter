import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_SHADOW_ALERT_INTENTS = 10;
export const MAX_SHADOW_INPUT_ROWS = 5_000;
export const SEND_ENABLED = false;
const ELIGIBLE_CLASSES = new Set(['🔥 Strong Deal', '🔥 GRANDA BLAST']);
const SOURCES = new Set(['olx', 'vinted']);

const emptyResult = (reason = null) => ({
  schemaVersion: 1,
  readOnly: true,
  sendEnabled: false,
  acknowledgement: { outcome: 'not-attempted-shadow', http2xxAt: null },
  reason,
  inputStatus: 'unavailable',
  qualifyingSample: false,
  inputRows: 0,
  uniqueIdentities: 0,
  duplicateRows: 0,
  conflictingIdentities: 0,
  deferredByCap: 0,
  sourceCounts: { olx: 0, vinted: 0 },
  intents: [],
});

function intentKey(source, listingId, finalClassification) {
  return createHash('sha256')
    .update(JSON.stringify([source, listingId, finalClassification]))
    .digest('hex');
}

/**
 * Build a transport-neutral, read-only shadow projection from the existing final shortlist.
 * It trusts only the final classification already stored by the product pipeline. It does
 * not score, re-evaluate hard gates, render a message, access a transport or mutate state.
 */
export function buildDiscordShadowAlertFlow(payload = {}) {
  let items;
  if (payload?.meta?.status === 'current' && Array.isArray(payload?.items)) {
    items = payload.items;
  } else if (payload?.schemaVersion === 1 && payload?.readOnly === true &&
      payload?.sendEnabled === false && Array.isArray(payload?.intents)) {
    items = payload.intents.map((intent) => ({
      source: intent?.source,
      id: intent?.listingId,
      class: intent?.finalClassification,
    }));
  } else {
    return { ...emptyResult('shortlist-not-current'), inputRows: Array.isArray(payload?.items) ? payload.items.length : 0 };
  }
  if (items.length > MAX_SHADOW_INPUT_ROWS) {
    return { ...emptyResult('input-cap-exceeded'), inputRows: items.length };
  }

  const byIdentity = new Map();
  const conflicted = new Set();
  let duplicates = 0;

  for (const item of items) {
    if (!ELIGIBLE_CLASSES.has(item?.class)) continue;
    const source = item?.source;
    const rawId = item?.id;
    if (!SOURCES.has(source) || !['string', 'number'].includes(typeof rawId) ||
        (typeof rawId === 'number' && !Number.isFinite(rawId))) {
      return { ...emptyResult('eligible-row-invalid'), inputRows: items.length };
    }
    const listingId = String(rawId).trim();
    if (!listingId) {
      return { ...emptyResult('eligible-row-invalid'), inputRows: items.length };
    }

    const identity = JSON.stringify([source, listingId]);
    if (conflicted.has(identity)) {
      duplicates += 1;
      continue;
    }
    const previous = byIdentity.get(identity);
    if (previous) {
      duplicates += 1;
      if (previous.finalClassification !== item.class) {
        byIdentity.delete(identity);
        conflicted.add(identity);
      }
      continue;
    }

    byIdentity.set(identity, {
      source,
      listingKeyHash: createHash('sha256').update(JSON.stringify([source, listingId])).digest('hex').slice(0, 16),
      finalClassification: item.class,
      intentKey: intentKey(source, listingId, item.class),
    });
  }

  const all = [...byIdentity.values()];
  const intents = all.slice(0, MAX_SHADOW_ALERT_INTENTS);
  const sourceCounts = { olx: 0, vinted: 0 };
  for (const intent of intents) sourceCounts[intent.source] += 1;

  return {
    schemaVersion: 1,
    readOnly: true,
    sendEnabled: SEND_ENABLED,
    acknowledgement: { outcome: 'not-attempted-shadow', http2xxAt: null },
    reason: null,
    inputStatus: payload?.meta?.status === 'current' ? 'current' : 'validated-handoff',
    qualifyingSample: intents.length > 0,
    inputRows: items.length,
    uniqueIdentities: byIdentity.size,
    duplicateRows: duplicates,
    conflictingIdentities: conflicted.size,
    deferredByCap: Math.max(0, all.length - intents.length),
    sourceCounts,
    intents,
  };
}

/**
 * Pure acknowledgement contract for a later authorized transport adapter.
 * This flow itself never calls HTTP or persists acknowledgement state.
 */
export function classifyDiscordShadowHttpOutcome(status, acknowledgedAt = null) {
  if (Number.isInteger(status) && status >= 200 && status <= 299 &&
      typeof acknowledgedAt === 'string' && Number.isFinite(Date.parse(acknowledgedAt))) {
    return { acknowledged: true, outcome: 'http-2xx', http2xxAt: new Date(acknowledgedAt).toISOString() };
  }
  return { acknowledged: false, outcome: 'pending', http2xxAt: null };
}

async function main() {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    throw new Error('Usage: node scripts/discord-shadow-alert-flow.mjs <existing-shortlist-json> <runner-temp-output-json>');
  }
  let payload;
  try {
    payload = JSON.parse(await fs.readFile(inputPath, 'utf8'));
  } catch {
    throw new Error('Discord shadow flow input is unavailable or invalid JSON');
  }
  const result = buildDiscordShadowAlertFlow(payload);
  await fs.writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
  if (process.env.GITHUB_OUTPUT) {
    await fs.appendFile(process.env.GITHUB_OUTPUT,
      `intents_path=${outputPath}\nintent_count=${result.intents.length}\nsource_olx=${result.sourceCounts.olx}\nsource_vinted=${result.sourceCounts.vinted}\nqualifying_sample=${result.qualifyingSample}\n`);
  }
  process.stdout.write(
    `Read-only Discord shadow flow: ${result.intents.length} intents (OLX ${result.sourceCounts.olx}, Vinted ${result.sourceCounts.vinted}); send disabled; HTTP not attempted.\n`,
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      '## Discord shadow natural validation',
      '',
      `- Producer workflow run: ${process.env.UPSTREAM_RUN_ID || 'unavailable'}`,
      `- Producer workflow: ${process.env.UPSTREAM_WORKFLOW || 'unavailable'}`,
      `- Producer event: ${process.env.UPSTREAM_EVENT || 'unavailable'}`,
      `- Shortlist status: ${result.inputStatus}`,
      `- Fail-closed reason: ${result.reason || 'none'}`,
      `- Input rows: ${result.inputRows}`,
      `- Unique identities: ${result.uniqueIdentities}`,
      `- Duplicate rows: ${result.duplicateRows}`,
      `- Conflicting identities omitted: ${result.conflictingIdentities}`,
      `- Intents: ${result.intents.length} (OLX ${result.sourceCounts.olx}, Vinted ${result.sourceCounts.vinted})`,
      `- Deferred by output cap: ${result.deferredByCap}`,
      `- Qualifying positive-intent sample: ${result.qualifyingSample}`,
      `- sendEnabled: ${result.sendEnabled}`,
      `- HTTP / acknowledgement: not attempted / ${result.acknowledgement.outcome}`,
      `- Evaluated at: ${new Date().toISOString()}`,
    ];
    await fs.appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(error.message + '\n');
    process.exitCode = 1;
  });
}
