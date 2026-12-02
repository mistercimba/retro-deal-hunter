#!/usr/bin/env node
// Per-console copies of the PriceCharting PAL and CeX PT reference catalogs, plus a CeX
// barcode index, for the Retro Collection app.
//
// Why: the app runs on many short-lived serverless copies. Each new copy used to download
// the whole catalogs (7.7 MB + 20 MB) before it could show a price. Per-console files are
// 0.1–1.4 MB, small enough for Vercel's shared data cache (2 MB per entry), so a new copy
// reads one cached console file instead of 28 MB from GitHub.
//
// Deterministic: same inputs → byte-identical outputs (no Git diff when nothing changed).
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = path.join(ROOT, 'data', 'reference');
const OUT = path.join(REF, 'split');

export const slug = (platform) => String(platform).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sha = (text) => createHash('sha256').update(text).digest('hex');
const json = (value) => JSON.stringify(value) + '\n';

/** CeX fields the app reads (cex-catalog.ts); the rest of each row stays in the full catalog. */
export function slimCex(game) {
  return {
    boxId: game.boxId ?? null,
    boxName: game.boxName ?? null,
    platform: game.platform ?? null,
    productKind: game.productKind ?? null,
    sellPrice: game.sellPrice ?? null,
    cashPrice: game.cashPrice ?? null,
    cexUrl: game.cexUrl ?? null,
    variantSignals: {
      packaging: game.variantSignals?.packaging ?? null,
      edition: { flags: game.variantSignals?.edition?.flags ?? {}, isStandard: game.variantSignals?.edition?.isStandard ?? null },
    },
  };
}

export function splitCatalogs(pricecharting, cex) {
  const files = new Map();
  const manifest = { version: 1, pricecharting: null, cex: null, cexBarcodes: null };

  if (pricecharting && Array.isArray(pricecharting.games)) {
    const header = { version: pricecharting.version ?? 1, source: pricecharting.source, region: pricecharting.region, currency: pricecharting.currency, generatedAt: pricecharting.generatedAt };
    const byPlatform = new Map();
    for (const game of pricecharting.games) {
      if (!game?.platform) continue;
      if (!byPlatform.has(game.platform)) byPlatform.set(game.platform, []);
      byPlatform.get(game.platform).push(game);
    }
    const entries = {};
    for (const platform of [...byPlatform.keys()].sort()) {
      const file = `pricecharting/${slug(platform)}.json`;
      const text = json({ ...header, platform, games: byPlatform.get(platform) });
      files.set(file, text);
      entries[platform] = { path: file, sha256: sha(text), count: byPlatform.get(platform).length };
    }
    manifest.pricecharting = { ...header, platforms: entries };
  }

  if (cex && Array.isArray(cex.games)) {
    const header = { version: cex.version ?? 1, source: cex.source, generatedAt: cex.generatedAt };
    const byPlatform = new Map(), barcodes = {};
    for (const game of cex.games) {
      if (!game?.platform) continue;
      if (!byPlatform.has(game.platform)) byPlatform.set(game.platform, []);
      byPlatform.get(game.platform).push(slimCex(game));
      const id = String(game.boxId ?? '').trim();
      if (/^\d{8,14}$/.test(id) && game.boxName) (barcodes[id] ??= []).push([game.boxName, game.platform, game.productKind ?? null]);
    }
    const entries = {};
    for (const platform of [...byPlatform.keys()].sort()) {
      const file = `cex/${slug(platform)}.json`;
      const text = json({ ...header, platform, games: byPlatform.get(platform) });
      files.set(file, text);
      entries[platform] = { path: file, sha256: sha(text), count: byPlatform.get(platform).length };
    }
    manifest.cex = { ...header, platforms: entries };
    const sorted = Object.fromEntries(Object.keys(barcodes).sort().map((key) => [key, barcodes[key]]));
    const text = json({ ...header, barcodes: sorted });
    files.set('cex-barcodes.json', text);
    manifest.cexBarcodes = { path: 'cex-barcodes.json', sha256: sha(text), count: Object.keys(sorted).length };
  }

  files.set('manifest.json', json(manifest));
  return files;
}

async function readJson(file) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return null; }
}

export async function main() {
  const [pricecharting, cex] = await Promise.all([readJson(path.join(REF, 'pricecharting-pal-catalog.json')), readJson(path.join(REF, 'cex-pt-catalog.json'))]);
  const files = splitCatalogs(pricecharting, cex);
  const expected = new Set();
  for (const [relative, text] of files) {
    const target = path.join(OUT, relative);
    expected.add(target);
    await fs.mkdir(path.dirname(target), { recursive: true });
    const current = await fs.readFile(target, 'utf8').catch(() => null);
    if (current !== text) await fs.writeFile(target, text);
  }
  for (const dir of ['pricecharting', 'cex']) {
    for (const name of await fs.readdir(path.join(OUT, dir)).catch(() => [])) {
      const file = path.join(OUT, dir, name);
      if (!expected.has(file)) await fs.rm(file);
    }
  }
  const sizes = [...files].map(([name, text]) => text.length);
  console.log(`Split reference catalogs: ${files.size} files, largest ${(Math.max(...sizes) / 1048576).toFixed(2)} MB.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
