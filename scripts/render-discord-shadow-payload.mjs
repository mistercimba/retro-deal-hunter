import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export const MAX_PAYLOADS = 10;
const ALLOWED_SOURCES = new Set(['olx', 'vinted']);
const ALLOWED_CLASSES = new Set(['🔥 Strong Deal', '🔥 GRANDA BLAST']);

export function buildDiscordShadowPayload(flow) {
  if (!flow || flow.schemaVersion !== 1 || flow.readOnly !== true ||
      flow.sendEnabled !== false || flow.acknowledgement?.outcome !== 'not-attempted-shadow' ||
      !Array.isArray(flow.intents)) {
    throw new Error('Discord shadow payload rejected: invalid or non-read-only flow');
  }
  if (flow.intents.length > MAX_PAYLOADS) {
    throw new Error('Discord shadow payload rejected: alert cap exceeded');
  }
  return flow.intents.map((intent) => {
    if (!intent || Object.keys(intent).some((key) =>
      !['source', 'listingKeyHash', 'finalClassification', 'intentKey'].includes(key)) ||
      !ALLOWED_SOURCES.has(intent.source) ||
      !ALLOWED_CLASSES.has(intent.finalClassification) ||
      !/^[a-f0-9]{16}$/.test(intent.listingKeyHash || '') ||
      !/^[a-f0-9]{64}$/.test(intent.intentKey || '')) {
      throw new Error('Discord shadow payload rejected: intent contains unsupported data');
    }
    return { content: `Shadow alert | ${intent.source.toUpperCase()} | ${intent.finalClassification} | ref ${intent.listingKeyHash}` };
  });
}

async function main() {
  const inputPath = process.argv[2];
  if (!inputPath || !process.env.GITHUB_OUTPUT) {
    throw new Error('Usage: node render-discord-shadow-payload.mjs <runner-temp-flow.json>');
  }
  let flow;
  try { flow = JSON.parse(await fs.readFile(inputPath, 'utf8')); }
  catch { throw new Error('Discord shadow payload rejected: flow is unavailable or invalid JSON'); }
  const alerts = buildDiscordShadowPayload(flow);
  await fs.appendFile(process.env.GITHUB_OUTPUT,
    `intents_json=${JSON.stringify(alerts)}\nintent_count=${alerts.length}\n`);
  process.stdout.write(`Allowlisted Discord shadow payload prepared: ${alerts.length}; send not attempted.\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
}
