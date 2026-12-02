import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import { normalize } from './cex-match.mjs';
import {
  CEX_PT_LOCAL_CATALOG_VERSION,
  DEFAULT_CEX_PT_LOCAL_CATALOG_PATH
} from './cex-local-catalog.mjs';

export const CEX_LOOKUP_INDEX_VERSION = 1;
export const DEFAULT_CEX_LOOKUP_DIR = path.resolve('data/reference/cex-lookup');

export function cexLookupPlatformSlug(platform) {
  const slug = String(platform ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) throw new Error(`Cannot build CeX lookup platform slug for "${platform ?? ''}".`);
  return slug;
}

export function cexLookupBucket(normalizedTitle) {
  const first = String(normalizedTitle ?? '').trim().charAt(0).toLowerCase();
  if (/^[a-z]$/.test(first)) return first;
  if (/^[0-9]$/.test(first)) return '0-9';
  return '_';
}

function finiteMoney(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
    ? Number(Number(value).toFixed(2))
    : null;
}

function compactProduct(game) {
  const normalizedTitle = String(game?.normalizedTitle ?? '').trim() || normalize(game?.boxName ?? '');
  const boxId = String(game?.boxId ?? '').trim();
  const boxName = String(game?.boxName ?? '').trim();
  const platform = String(game?.platform ?? '').trim();
  const sellPrice = finiteMoney(game?.sellPrice);
  if (!boxId || !boxName || !platform || !normalizedTitle || sellPrice === null) {
    throw new Error(`Invalid CeX lookup product: ${platform || '(platform?)'} / ${boxId || '(boxId?)'} / ${boxName || '(boxName?)'}`);
  }
  return {
    boxId,
    boxName,
    normalizedTitle,
    sellPrice,
    cashPrice: finiteMoney(game?.cashPrice),
    exchangePrice: finiteMoney(game?.exchangePrice),
    online: game?.online === true,
    cexUrl: String(game?.cexUrl ?? '').trim() || `https://pt.webuy.com/product-detail?id=${encodeURIComponent(boxId)}`
  };
}

export function buildCexLookupIndex(catalog) {
  if (catalog?.version !== CEX_PT_LOCAL_CATALOG_VERSION || !Array.isArray(catalog?.games)) {
    throw new Error('Unsupported or invalid CeX Portugal local catalog.');
  }

  const platformSlugs = new Map();
  const slugOwners = new Map();
  const shardItems = new Map();
  const platformStats = new Map();

  for (const raw of catalog.games) {
    const product = compactProduct(raw);
    let slug = platformSlugs.get(raw.platform);
    if (!slug) {
      slug = cexLookupPlatformSlug(raw.platform);
      const owner = slugOwners.get(slug);
      if (owner && owner !== raw.platform) {
        throw new Error(`CeX lookup platform slug collision: "${owner}" and "${raw.platform}" -> "${slug}".`);
      }
      platformSlugs.set(raw.platform, slug);
      slugOwners.set(slug, raw.platform);
    }

    const bucket = cexLookupBucket(product.normalizedTitle);
    const relativePath = `${slug}/${bucket}.json`;
    if (!shardItems.has(relativePath)) shardItems.set(relativePath, []);
    shardItems.get(relativePath).push(product);

    if (!platformStats.has(raw.platform)) {
      platformStats.set(raw.platform, { platform: raw.platform, slug, productCount: 0, buckets: new Set() });
    }
    const stats = platformStats.get(raw.platform);
    stats.productCount += 1;
    stats.buckets.add(bucket);
  }

  let maxShardProducts = 0;
  let maxShardBytes = 0;
  const shards = new Map();
  for (const [relativePath, items] of [...shardItems.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    items.sort((a, b) => a.normalizedTitle.localeCompare(b.normalizedTitle)
      || a.boxName.localeCompare(b.boxName)
      || a.boxId.localeCompare(b.boxId));
    const contents = `${JSON.stringify(items)}\n`;
    shards.set(relativePath, contents);
    maxShardProducts = Math.max(maxShardProducts, items.length);
    maxShardBytes = Math.max(maxShardBytes, Buffer.byteLength(contents, 'utf8'));
  }

  const platforms = [...platformStats.values()]
    .map((row) => ({
      platform: row.platform,
      slug: row.slug,
      productCount: row.productCount,
      buckets: [...row.buckets].sort((a, b) => a.localeCompare(b))
    }))
    .sort((a, b) => a.platform.localeCompare(b.platform));

  return {
    manifest: {
      version: CEX_LOOKUP_INDEX_VERSION,
      source: catalog.source ?? null,
      sourceCatalogGeneratedAt: catalog.generatedAt ?? null,
      sourceCatalogGameCount: catalog.gameCount ?? catalog.games.length,
      productCount: catalog.games.length,
      platformCount: platforms.length,
      shardCount: shards.size,
      maxShardProducts,
      maxShardBytes,
      platforms
    },
    shards
  };
}

async function listJsonFiles(root, relative = '') {
  const directory = path.join(root, relative);
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    const child = relative ? path.join(relative, entry.name) : entry.name;
    if (entry.isDirectory()) files.push(...await listJsonFiles(root, child));
    else if (entry.isFile() && entry.name.endsWith('.json')) files.push(child.split(path.sep).join('/'));
  }
  return files;
}

export async function writeCexLookupIndex(catalog, outputDir = DEFAULT_CEX_LOOKUP_DIR) {
  const built = buildCexLookupIndex(catalog);
  await fs.mkdir(outputDir, { recursive: true });

  const expected = new Set(['manifest.json', ...built.shards.keys()]);
  await Promise.all([...built.shards.entries()].map(([relativePath, contents]) =>
    atomicWriteText(path.join(outputDir, relativePath), contents)
  ));

  const existing = await listJsonFiles(outputDir);
  await Promise.all(existing
    .filter((relativePath) => !expected.has(relativePath))
    .map((relativePath) => fs.rm(path.join(outputDir, relativePath), { force: true })));

  // Publish the manifest last. Repository publication only happens after this
  // script exits successfully, so consumers never need the 17+ MB source file.
  await atomicWriteJson(path.join(outputDir, 'manifest.json'), built.manifest);
  return built.manifest;
}

export function findCexLookupMatches(items, title, limit = 20) {
  const query = normalize(title);
  if (!query) return [];
  const scored = [];
  for (const item of Array.isArray(items) ? items : []) {
    const candidate = String(item?.normalizedTitle ?? '').trim();
    let score = null;
    if (candidate === query) score = 0;
    else if (candidate.startsWith(`${query} `) || candidate.startsWith(query)) score = 1;
    else if (candidate.includes(query)) score = 2;
    if (score !== null) scored.push({ score, item });
  }
  return scored
    .sort((a, b) => a.score - b.score
      || a.item.normalizedTitle.localeCompare(b.item.normalizedTitle)
      || a.item.boxName.localeCompare(b.item.boxName)
      || a.item.boxId.localeCompare(b.item.boxId))
    .slice(0, Math.max(1, Number(limit) || 20))
    .map(({ item }) => item);
}

const invokedAsScript = process.argv[1]
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (invokedAsScript) {
  let catalog;
  try {
    catalog = JSON.parse(await fs.readFile(DEFAULT_CEX_PT_LOCAL_CATALOG_PATH, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') {
      console.warn('CeX lookup index skipped: local reference catalog is not available.');
      process.exit(0);
    }
    throw error;
  }

  const manifest = await writeCexLookupIndex(catalog);
  console.log(
    `CeX lightweight lookup index: ${manifest.productCount} products / ${manifest.platformCount} platforms / `
    + `${manifest.shardCount} shards; largest shard ${manifest.maxShardProducts} products / ${manifest.maxShardBytes} bytes.`
  );
}
