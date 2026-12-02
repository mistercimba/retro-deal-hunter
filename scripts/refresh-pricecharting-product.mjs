import fs from 'node:fs/promises';
import path from 'node:path';

import { atomicWriteJson } from './atomic-write.mjs';
import { platformConfig } from './pricecharting.mjs';
import { refreshPricechartingPalSupplementProduct } from './pricecharting-targeted-refresh.mjs';

const MAIN_PATH = path.resolve('data/reference/pricecharting-pal-catalog.json');
const SUPPLEMENT_PATH = path.resolve('data/reference/pricecharting-pal-supplement.json');

async function readJson(file, fallback = null) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

function parseArgs(argv) {
  const positional = [];
  let force = false;
  let maxRequests = 4;
  let requestDelayMs = 1200;
  for (const arg of argv) {
    if (arg === '--force') force = true;
    else if (arg.startsWith('--max-requests=')) maxRequests = Number(arg.slice('--max-requests='.length));
    else if (arg.startsWith('--delay-ms=')) requestDelayMs = Number(arg.slice('--delay-ms='.length));
    else positional.push(arg);
  }
  const platform = positional.shift() ?? '';
  const title = positional.join(' ').trim();
  return {
    platform,
    title,
    force,
    maxRequests: Math.max(0, Math.min(4, Math.floor(Number(maxRequests) || 0))),
    requestDelayMs: Math.max(0, Number(requestDelayMs) || 0)
  };
}

const args = parseArgs(process.argv.slice(2));
if (!platformConfig(args.platform) || !args.title) {
  console.error('Usage: node scripts/refresh-pricecharting-product.mjs <platform> <title...> [--force] [--max-requests=1..4] [--delay-ms=1200]');
  console.error('Supported platforms: PS1, PS2, NES, SNES, N64, GameCube, Wii, Wii U, Switch, Game Boy, GBC, GBA, DS, 3DS');
  process.exitCode = 2;
} else {
  const mainCatalog = await readJson(MAIN_PATH);
  const supplement = await readJson(SUPPLEMENT_PATH);
  const result = await refreshPricechartingPalSupplementProduct({
    ...args,
    mainCatalog,
    supplement
  });

  if (result.changed) await atomicWriteJson(SUPPLEMENT_PATH, result.supplement);

  const before = result.diagnosisBefore?.reason ?? null;
  const after = result.diagnosisAfter?.reason ?? null;
  console.log(
    `PriceCharting targeted refresh: ${args.platform} | ${args.title} | status=${result.status} | `
    + `before=${before} | after=${after} | http=${result.httpAttempts}/4 | changed=${result.changed}.`
  );
  if (result.live?.stopReason) console.log(`Stop reason: ${result.live.stopReason}`);
  if (result.live?.result?.url) console.log(`Validated PAL product: ${result.live.result.title} | ${result.live.result.url}`);

  if (['blocked', 'error'].includes(result.status)) process.exitCode = 1;
}
