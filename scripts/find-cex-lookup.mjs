import fs from 'node:fs/promises';
import path from 'node:path';

import { normalize } from './cex-match.mjs';
import {
  CEX_LOOKUP_INDEX_VERSION,
  DEFAULT_CEX_LOOKUP_DIR,
  cexLookupBucket,
  findCexLookupMatches
} from './cex-lookup-index.mjs';

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? String(process.argv[index + 1] ?? '').trim() : '';
}

const platformInput = arg('platform');
const title = arg('title');
const limit = Math.min(Math.max(Number(arg('limit') || 20), 1), 100);

if (!platformInput || !title) {
  console.error('Usage: npm run lookup:cex -- --platform PS1 --title "Tombi" [--limit 20]');
  process.exit(2);
}

const manifest = JSON.parse(await fs.readFile(path.join(DEFAULT_CEX_LOOKUP_DIR, 'manifest.json'), 'utf8'));
if (manifest?.version !== CEX_LOOKUP_INDEX_VERSION || !Array.isArray(manifest?.platforms)) {
  throw new Error('Unsupported or invalid CeX lightweight lookup manifest.');
}

const requested = platformInput.toLocaleLowerCase('pt-PT');
const platform = manifest.platforms.find((row) =>
  String(row.platform).toLocaleLowerCase('pt-PT') === requested
  || String(row.slug).toLocaleLowerCase('pt-PT') === requested
);

if (!platform) {
  console.error(`Unknown CeX lookup platform "${platformInput}". Available: ${manifest.platforms.map((row) => row.platform).join(', ')}`);
  process.exit(2);
}

const normalizedTitle = normalize(title);
const bucket = cexLookupBucket(normalizedTitle);
if (!platform.buckets.includes(bucket)) {
  console.log(JSON.stringify({
    sourceCatalogGeneratedAt: manifest.sourceCatalogGeneratedAt,
    platform: platform.platform,
    query: title,
    normalizedTitle,
    shard: `${platform.slug}/${bucket}.json`,
    matchCount: 0,
    matches: []
  }, null, 2));
  process.exit(0);
}

const shardRelative = `${platform.slug}/${bucket}.json`;
const items = JSON.parse(await fs.readFile(path.join(DEFAULT_CEX_LOOKUP_DIR, shardRelative), 'utf8'));
const matches = findCexLookupMatches(items, title, limit);
console.log(JSON.stringify({
  sourceCatalogGeneratedAt: manifest.sourceCatalogGeneratedAt,
  platform: platform.platform,
  query: title,
  normalizedTitle,
  shard: shardRelative,
  matchCount: matches.length,
  matches
}, null, 2));
