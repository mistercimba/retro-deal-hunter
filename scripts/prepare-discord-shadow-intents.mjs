import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAX_DISCORD_SHADOW_INTENTS = 10;
export const DISCORD_SHADOW_SEND_ENABLED = false;

const ELIGIBLE_FINAL_CLASSES = new Set(['🔥 Strong Deal', '🔥 GRANDA BLAST']);
const ALLOWED_SOURCES = new Set(['olx', 'vinted']);

/**
 * Project only final, already-scored shortlist rows into a transport-neutral identity handoff.
 * The projection neither scores nor reorders records and deliberately drops all non-identity fields.
 */
export function buildDiscordShadowIntentHandoff(payload = {}) {
  if (payload?.meta?.status !== 'current' || !Array.isArray(payload?.items)) return [];

  const seen = new Set();
  const intents = [];

  for (const item of payload.items) {
    const source = item?.source;
    const finalClassification = item?.class;
    const rawId = item?.id;
    if (!ALLOWED_SOURCES.has(source) || !ELIGIBLE_FINAL_CLASSES.has(finalClassification)) continue;
    if (!['string', 'number'].includes(typeof rawId) || !Number.isFinite(typeof rawId === 'number' ? rawId : 1)) continue;

    const listingId = String(rawId).trim();
    if (!listingId) continue;

    const identity = JSON.stringify([source, listingId]);
    if (seen.has(identity)) continue;
    seen.add(identity);

    intents.push({ source, listingId, finalClassification });
    if (intents.length === MAX_DISCORD_SHADOW_INTENTS) break;
  }

  return intents;
}

async function main() {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    throw new Error('Usage: node scripts/prepare-discord-shadow-intents.mjs <existing-shortlist-json> <runner-temp-output-json>');
  }

  const input = await fs.readFile(inputPath, 'utf8');
  const payload = JSON.parse(input);
  const intents = buildDiscordShadowIntentHandoff(payload);
  const handoff = {
    schemaVersion: 1,
    readOnly: true,
    sendEnabled: DISCORD_SHADOW_SEND_ENABLED,
    sourceOutput: 'data/deal-shortlist.json',
    intents,
  };
  await fs.writeFile(outputPath, `${JSON.stringify(handoff, null, 2)}\n`, { flag: 'wx' });

  const sourceCounts = { olx: 0, vinted: 0 };
  for (const intent of intents) sourceCounts[intent.source] += 1;
  if (process.env.GITHUB_OUTPUT) {
    await fs.appendFile(process.env.GITHUB_OUTPUT, `intents_path=${outputPath}\nintents_count=${intents.length}\n`);
  }
  process.stdout.write(`Read-only intent handoff prepared: ${intents.length} intents (OLX ${sourceCounts.olx}, Vinted ${sourceCounts.vinted}); sending disabled.\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}

