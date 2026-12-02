import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_MAX_SHARD_BYTES = 240 * 1024;
export const SEARCH_INDEX_PREFIX = 'pricecharting-pal-search-';

function platformSlug(platform) {
  return String(platform ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function cleanCell(value) {
  return String(value ?? '').replace(/[\t\r\n]+/g, ' ').trim();
}

function priceCell(value) {
  return Number.isFinite(value) ? value.toFixed(2) : '';
}

function shardName(platform, index) {
  return `${SEARCH_INDEX_PREFIX}${platformSlug(platform)}-${String(index).padStart(2, '0')}.txt`;
}

export function buildPricechartingPalSearchShards(catalog, { maxShardBytes = DEFAULT_MAX_SHARD_BYTES } = {}) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) {
    throw new Error('PriceCharting search index requires a catalog object');
  }
  if (catalog.region !== 'PAL') throw new Error(`Expected PAL catalog, got ${catalog.region ?? '(missing)'}`);
  if (catalog.currency !== 'USD') throw new Error(`Expected USD catalog, got ${catalog.currency ?? '(missing)'}`);
  if (!Array.isArray(catalog.games)) throw new Error('PriceCharting catalog games must be an array');
  if (!Number.isFinite(maxShardBytes) || maxShardBytes < 1024) {
    throw new Error('maxShardBytes must be at least 1024');
  }

  const byPlatform = new Map();
  for (const game of catalog.games) {
    const platform = cleanCell(game?.platform);
    const title = cleanCell(game?.title);
    if (!platform || !title) continue;
    if (!byPlatform.has(platform)) byPlatform.set(platform, []);
    byPlatform.get(platform).push(game);
  }

  const shards = [];
  const platforms = [...byPlatform.keys()].sort((a, b) => a.localeCompare(b));
  for (const platform of platforms) {
    const games = byPlatform.get(platform).sort((a, b) => cleanCell(a.title).localeCompare(cleanCell(b.title)));
    const header = `# PriceCharting PAL search index | platform=${platform} | generatedAt=${cleanCell(catalog.generatedAt)} | currency=USD\n# platform\ttitle\tloose_usd\tcib_usd\tnew_usd\n`;
    let shardIndex = 1;
    let content = header;
    let rowCount = 0;

    const flush = () => {
      if (!rowCount) return;
      shards.push({
        platform,
        filename: shardName(platform, shardIndex),
        content,
        rowCount
      });
      shardIndex += 1;
      content = header;
      rowCount = 0;
    };

    for (const game of games) {
      const row = [
        platform,
        cleanCell(game.title),
        priceCell(game.loose),
        priceCell(game.cib),
        priceCell(game.new)
      ].join('\t') + '\n';

      if (rowCount && Buffer.byteLength(content + row, 'utf8') > maxShardBytes) flush();
      content += row;
      rowCount += 1;
    }
    flush();
  }

  return shards;
}

export async function writePricechartingPalSearchIndex({
  catalogPath = 'data/reference/pricecharting-pal-catalog.json',
  outputDir = 'data/reference',
  maxShardBytes = DEFAULT_MAX_SHARD_BYTES
} = {}) {
  const resolvedCatalog = path.resolve(catalogPath);
  const resolvedOutput = path.resolve(outputDir);
  const catalog = JSON.parse(await fs.readFile(resolvedCatalog, 'utf8'));
  const shards = buildPricechartingPalSearchShards(catalog, { maxShardBytes });

  await fs.mkdir(resolvedOutput, { recursive: true });
  const desired = new Set(shards.map((shard) => shard.filename));
  const existing = await fs.readdir(resolvedOutput);

  for (const filename of existing) {
    if (filename.startsWith(SEARCH_INDEX_PREFIX) && filename.endsWith('.txt') && !desired.has(filename)) {
      await fs.rm(path.join(resolvedOutput, filename), { force: true });
    }
  }

  for (const shard of shards) {
    const destination = path.join(resolvedOutput, shard.filename);
    const temp = `${destination}.tmp`;
    await fs.writeFile(temp, shard.content, 'utf8');
    await fs.rename(temp, destination);
  }

  return {
    gameCount: shards.reduce((total, shard) => total + shard.rowCount, 0),
    shardCount: shards.length,
    files: shards.map((shard) => shard.filename)
  };
}

function optionValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const maxShardBytesOption = optionValue('--max-shard-bytes');
  const result = await writePricechartingPalSearchIndex({
    catalogPath: optionValue('--catalog'),
    outputDir: optionValue('--output-dir'),
    maxShardBytes: maxShardBytesOption ? Number(maxShardBytesOption) : DEFAULT_MAX_SHARD_BYTES
  });
  console.log(`Built ${result.shardCount} searchable PAL PriceCharting shards for ${result.gameCount} games.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
