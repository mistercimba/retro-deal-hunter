import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { atomicWriteJson } from './atomic-write.mjs';
import { normalizeTitle, platformConfig } from './pricecharting.mjs';

export const REQUIRED_PAL_PLATFORMS = Object.freeze([
  'PS1', 'PS2', 'NES', 'SNES', 'N64', 'GameCube', 'Wii', 'Wii U',
  'Switch', 'Game Boy', 'GBC', 'GBA', 'DS', '3DS'
]);

export const SNAPSHOT_RULES = Object.freeze({
  minimumExpectedCoverage: 0.95,
  maximumMissingAllPricesRatio: 0.35,
  maximumPlatformShrinkRatio: 0.20,
  maximumPriceUsd: 1_000_000
});

const RAW_SOURCE = 'pricecharting-pal-public-catalog';
const LOCAL_SOURCE = 'pricecharting-pal-local-snapshot';
const BOOTSTRAP_SOURCE = 'bootstrap-fixture-no-market-data';

function fail(message) {
  throw new Error(`PriceCharting PAL snapshot rejected: ${message}`);
}

function validIsoDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function countByPlatform(games = []) {
  const counts = new Map();
  for (const game of games) {
    counts.set(game.platform, (counts.get(game.platform) ?? 0) + 1);
  }
  return counts;
}

function ensureExactPlatformSet(actual = [], required = REQUIRED_PAL_PLATFORMS) {
  const actualSet = new Set(actual);
  if (actualSet.size !== actual.length) fail('platformsRequested contains duplicates');
  const missing = required.filter((platform) => !actualSet.has(platform));
  const unexpected = actual.filter((platform) => !required.includes(platform));
  if (missing.length || unexpected.length || actual.length !== required.length) {
    fail(`platform scope mismatch (missing: ${missing.join(', ') || 'none'}; unexpected: ${unexpected.join(', ') || 'none'})`);
  }
}

function expectedSlugFor(platform) {
  const config = platformConfig(platform);
  const palSlug = config?.slugs?.find((slug) => slug.startsWith('pal-'));
  if (!palSlug) fail(`unsupported or non-PAL platform ${platform}`);
  return palSlug;
}

function validateProductUrl(game) {
  let url;
  try {
    url = new URL(game.pricechartingUrl);
  } catch {
    fail(`invalid PriceCharting URL for ${game.platform} / ${game.title}`);
  }
  const parts = url.pathname.split('/').filter(Boolean);
  if (url.protocol !== 'https:' || url.hostname !== 'www.pricecharting.com'
      || parts[0] !== 'game' || parts[1] !== expectedSlugFor(game.platform) || !parts[2]) {
    fail(`wrong PAL product URL for ${game.platform} / ${game.title}`);
  }
  return url.href;
}

function validatePrice(value, field, game) {
  if (value === null || value === undefined) return;
  if (!Number.isFinite(value) || value <= 0 || value > SNAPSHOT_RULES.maximumPriceUsd) {
    fail(`invalid ${field} for ${game.platform} / ${game.title}: ${value}`);
  }
}

function previousAliases(previousCatalog = {}) {
  const byUrl = new Map();
  const byTitle = new Map();

  const addUnique = (map, key, value) => {
    if (!key || !value?.length) return;
    if (!map.has(key)) map.set(key, value);
    else map.set(key, null);
  };

  for (const game of previousCatalog?.games ?? []) {
    const aliases = Array.isArray(game?.aliases)
      ? [...new Set(game.aliases.map((alias) => String(alias ?? '').trim()).filter(Boolean))]
      : [];
    if (!aliases.length) continue;
    addUnique(byUrl, game.pricechartingUrl, aliases);
    addUnique(byTitle, `${game.platform}|${normalizeTitle(game.title)}`, aliases);
  }
  return { byUrl, byTitle };
}

function previousEntryMaps(previousCatalog = {}) {
  const byUrl = new Map();
  const byTitle = new Map();
  for (const game of previousCatalog?.games ?? []) {
    if (game?.pricechartingUrl) byUrl.set(game.pricechartingUrl, game);
    const key = `${game?.platform ?? ''}|${normalizeTitle(game?.title ?? '')}`;
    if (!byTitle.has(key)) byTitle.set(key, game);
    else byTitle.set(key, null);
  }
  return { byUrl, byTitle };
}

function sortGames(games, platforms) {
  const platformOrder = new Map(platforms.map((platform, index) => [platform, index]));
  return [...games].sort((a, b) => (platformOrder.get(a.platform) - platformOrder.get(b.platform))
    || a.normalizedTitle.localeCompare(b.normalizedTitle)
    || a.pricechartingUrl.localeCompare(b.pricechartingUrl));
}

function platformRefreshesForFull(platforms, generatedAt) {
  return Object.fromEntries(platforms.map((platform) => [platform, generatedAt]));
}

export function validatePricechartingPalRawSnapshot(
  raw,
  { previousCatalog = null, requiredPlatforms = REQUIRED_PAL_PLATFORMS } = {}
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('payload must be an object');
  if (raw.source !== RAW_SOURCE) fail(`unexpected source ${raw.source ?? '(missing)'}`);
  if (raw.region !== 'PAL') fail(`unexpected region ${raw.region ?? '(missing)'}`);
  if (!validIsoDate(raw.generatedAt)) fail('generatedAt must be a valid ISO timestamp');
  if (!Array.isArray(raw.platformsRequested)) fail('platformsRequested must be an array');
  if (!Array.isArray(raw.platforms)) fail('platforms metadata must be an array');
  if (!Array.isArray(raw.games)) fail('games must be an array');

  ensureExactPlatformSet(raw.platformsRequested, requiredPlatforms);

  const metaByPlatform = new Map();
  for (const meta of raw.platforms) {
    if (!requiredPlatforms.includes(meta?.platform)) fail(`unexpected platform metadata ${meta?.platform ?? '(missing)'}`);
    if (metaByPlatform.has(meta.platform)) fail(`duplicate platform metadata for ${meta.platform}`);
    metaByPlatform.set(meta.platform, meta);
  }

  const seenUrls = new Set();
  const actualCounts = new Map(requiredPlatforms.map((platform) => [platform, 0]));
  const missingPriceCounts = new Map(requiredPlatforms.map((platform) => [platform, 0]));

  for (const game of raw.games) {
    if (!requiredPlatforms.includes(game?.platform)) fail(`unexpected game platform ${game?.platform ?? '(missing)'}`);
    if (game.region !== 'PAL') fail(`non-PAL game in ${game.platform}: ${game.title ?? '(missing title)'}`);
    if (!String(game.title ?? '').trim()) fail(`missing title in ${game.platform}`);
    if (!validIsoDate(game.scrapedAt)) fail(`invalid scrapedAt for ${game.platform} / ${game.title}`);

    const url = validateProductUrl(game);
    if (seenUrls.has(url)) fail(`duplicate PriceCharting URL ${url}`);
    seenUrls.add(url);

    validatePrice(game.looseUsd, 'looseUsd', game);
    validatePrice(game.cibUsd, 'cibUsd', game);
    validatePrice(game.newUsd, 'newUsd', game);

    actualCounts.set(game.platform, actualCounts.get(game.platform) + 1);
    if (game.looseUsd == null && game.cibUsd == null && game.newUsd == null) {
      missingPriceCounts.set(game.platform, missingPriceCounts.get(game.platform) + 1);
    }
  }

  const platformStats = [];
  for (const platform of requiredPlatforms) {
    const meta = metaByPlatform.get(platform);
    if (!meta) fail(`missing platform metadata for ${platform}`);
    if (!Number.isInteger(meta.expectedTotal) || meta.expectedTotal <= 0) {
      fail(`missing trustworthy expectedTotal for ${platform}`);
    }
    if (!Number.isInteger(meta.loadedRows) || meta.loadedRows < meta.expectedTotal) {
      fail(`incomplete lazy-load for ${platform}: loaded ${meta.loadedRows}, expected ${meta.expectedTotal}`);
    }
    if (meta.complete !== true) fail(`scraper marked ${platform} incomplete`);

    const actual = actualCounts.get(platform);
    if (meta.parsedGames !== actual) {
      fail(`parsedGames mismatch for ${platform}: metadata ${meta.parsedGames}, actual ${actual}`);
    }
    const minimum = Math.ceil(meta.expectedTotal * SNAPSHOT_RULES.minimumExpectedCoverage);
    if (actual < minimum) {
      fail(`low parsed coverage for ${platform}: ${actual}/${meta.expectedTotal} (< ${SNAPSHOT_RULES.minimumExpectedCoverage * 100}%)`);
    }

    const missingRatio = actual ? missingPriceCounts.get(platform) / actual : 1;
    if (missingRatio > SNAPSHOT_RULES.maximumMissingAllPricesRatio) {
      fail(`too many products without any price for ${platform}: ${(missingRatio * 100).toFixed(1)}%`);
    }

    platformStats.push({
      platform,
      expectedTotal: meta.expectedTotal,
      loadedRows: meta.loadedRows,
      gameCount: actual,
      missingAllPrices: missingPriceCounts.get(platform),
      missingAllPricesRatio: Number(missingRatio.toFixed(4))
    });
  }

  if (previousCatalog?.source && previousCatalog.source !== BOOTSTRAP_SOURCE) {
    const previousCounts = countByPlatform(previousCatalog.games);
    for (const { platform, gameCount } of platformStats) {
      const before = previousCounts.get(platform) ?? 0;
      if (!before) continue;
      const minimum = Math.ceil(before * (1 - SNAPSHOT_RULES.maximumPlatformShrinkRatio));
      if (gameCount < minimum) {
        fail(`catastrophic shrink for ${platform}: ${before} -> ${gameCount}`);
      }
    }
  }

  return {
    gameCount: raw.games.length,
    platformCount: requiredPlatforms.length,
    platformStats
  };
}

export function buildPricechartingPalLocalCatalog(
  raw,
  { previousCatalog = null, requiredPlatforms = REQUIRED_PAL_PLATFORMS } = {}
) {
  const validation = validatePricechartingPalRawSnapshot(raw, { previousCatalog, requiredPlatforms });
  const aliases = previousAliases(previousCatalog);
  const previous = previousEntryMaps(previousCatalog);

  const games = sortGames(raw.games.map((game) => {
    const normalizedTitle = normalizeTitle(game.title);
    const titleKey = `${game.platform}|${normalizedTitle}`;
    const previousEntry = previous.byUrl.get(game.pricechartingUrl) ?? previous.byTitle.get(titleKey);
    const preservedAliases = aliases.byUrl.get(game.pricechartingUrl) ?? aliases.byTitle.get(titleKey) ?? [];

    return {
      platform: game.platform,
      region: 'PAL',
      title: String(game.title).trim(),
      normalizedTitle,
      aliases: preservedAliases,
      pricechartingUrl: game.pricechartingUrl,
      pricechartingId: game.pricechartingId ?? previousEntry?.pricechartingId ?? null,
      pricechartingSlug: game.pricechartingSlug ?? null,
      loose: game.looseUsd ?? null,
      cib: game.cibUsd ?? null,
      new: game.newUsd ?? null,
      scrapedAt: game.scrapedAt
    };
  }), requiredPlatforms);

  return {
    version: 1,
    generatedAt: raw.generatedAt,
    source: LOCAL_SOURCE,
    rawSource: raw.source,
    region: 'PAL',
    currency: 'USD',
    validation,
    platformRefreshes: platformRefreshesForFull(requiredPlatforms, raw.generatedAt),
    lastRefresh: {
      mode: 'full',
      platforms: [...requiredPlatforms],
      generatedAt: raw.generatedAt
    },
    games
  };
}

function previousStatsMap(previousCatalog) {
  return new Map((previousCatalog?.validation?.platformStats ?? [])
    .filter((row) => row?.platform)
    .map((row) => [row.platform, row]));
}

function requireReusableBaseCatalog(previousCatalog, allPlatforms) {
  if (!previousCatalog || previousCatalog.source !== LOCAL_SOURCE) {
    fail('platform-scoped refresh requires an existing validated local catalog');
  }
  const counts = countByPlatform(previousCatalog.games);
  const missing = allPlatforms.filter((platform) => !(counts.get(platform) > 0));
  if (missing.length) fail(`platform-scoped base catalog is incomplete (missing: ${missing.join(', ')})`);
  const stats = previousStatsMap(previousCatalog);
  const missingStats = allPlatforms.filter((platform) => !stats.has(platform));
  if (missingStats.length) fail(`platform-scoped base validation metadata is incomplete (missing: ${missingStats.join(', ')})`);
}

export function buildPricechartingPalScopedCatalog(
  raw,
  {
    previousCatalog,
    scopePlatforms = raw?.platformsRequested ?? [],
    allPlatforms = REQUIRED_PAL_PLATFORMS
  } = {}
) {
  requireReusableBaseCatalog(previousCatalog, allPlatforms);
  const scope = [...new Set(scopePlatforms)];
  if (!scope.length) fail('platform-scoped refresh requires at least one platform');
  const unsupported = scope.filter((platform) => !allPlatforms.includes(platform));
  if (unsupported.length) fail(`unsupported platform scope: ${unsupported.join(', ')}`);

  const scopedCatalog = buildPricechartingPalLocalCatalog(raw, {
    previousCatalog,
    requiredPlatforms: scope
  });
  const scopeSet = new Set(scope);
  const games = sortGames([
    ...previousCatalog.games.filter((game) => !scopeSet.has(game.platform)),
    ...scopedCatalog.games
  ], allPlatforms);

  const oldStats = previousStatsMap(previousCatalog);
  const newStats = new Map(scopedCatalog.validation.platformStats.map((row) => [row.platform, row]));
  const platformStats = allPlatforms.map((platform) => newStats.get(platform) ?? oldStats.get(platform));
  const previousRefreshes = previousCatalog.platformRefreshes ?? {};
  const platformRefreshes = Object.fromEntries(allPlatforms.map((platform) => [
    platform,
    scopeSet.has(platform)
      ? raw.generatedAt
      : previousRefreshes[platform] ?? previousCatalog.generatedAt ?? null
  ]));

  return {
    ...previousCatalog,
    version: previousCatalog.version ?? 1,
    generatedAt: raw.generatedAt,
    source: LOCAL_SOURCE,
    rawSource: raw.source,
    region: 'PAL',
    currency: 'USD',
    validation: {
      gameCount: games.length,
      platformCount: allPlatforms.length,
      platformStats
    },
    platformRefreshes,
    lastRefresh: {
      mode: 'platform-scoped',
      platforms: scope,
      generatedAt: raw.generatedAt
    },
    games
  };
}

async function readJsonIfExists(file) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

export async function promotePricechartingPalSnapshot({ rawPath, outputPath, requiredPlatforms } = {}) {
  const resolvedRaw = path.resolve(rawPath ?? 'data/reference/pricecharting-pal-raw.json');
  const resolvedOutput = path.resolve(outputPath ?? 'data/reference/pricecharting-pal-catalog.json');
  const raw = JSON.parse(await fs.readFile(resolvedRaw, 'utf8'));
  const previousCatalog = await readJsonIfExists(resolvedOutput);
  const catalog = buildPricechartingPalLocalCatalog(raw, { previousCatalog, requiredPlatforms });
  await atomicWriteJson(resolvedOutput, catalog);
  return catalog;
}

export async function promotePricechartingPalPlatformSnapshot({
  rawPath,
  outputPath,
  platforms,
  allPlatforms = REQUIRED_PAL_PLATFORMS
} = {}) {
  const resolvedRaw = path.resolve(rawPath ?? 'data/reference/pricecharting-pal-raw.json');
  const resolvedOutput = path.resolve(outputPath ?? 'data/reference/pricecharting-pal-catalog.json');
  const raw = JSON.parse(await fs.readFile(resolvedRaw, 'utf8'));
  const previousCatalog = await readJsonIfExists(resolvedOutput);
  const catalog = buildPricechartingPalScopedCatalog(raw, {
    previousCatalog,
    scopePlatforms: platforms?.length ? platforms : raw.platformsRequested,
    allPlatforms
  });
  await atomicWriteJson(resolvedOutput, catalog);
  return catalog;
}

function optionValue(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function optionValues(name) {
  const values = [];
  for (let index = 0; index < process.argv.length; index += 1) {
    if (process.argv[index] === name && process.argv[index + 1]) values.push(process.argv[index + 1]);
  }
  return values;
}

async function main() {
  const platforms = optionValues('--platform');
  const options = {
    rawPath: optionValue('--raw'),
    outputPath: optionValue('--output')
  };
  const catalog = platforms.length
    ? await promotePricechartingPalPlatformSnapshot({ ...options, platforms })
    : await promotePricechartingPalSnapshot(options);
  console.log(
    platforms.length
      ? `Promoted scoped PAL PriceCharting refresh for ${platforms.join(', ')}; catalog remains ${catalog.games.length} products across ${catalog.validation.platformCount} platforms.`
      : `Promoted ${catalog.games.length} PAL PriceCharting products across ${catalog.validation.platformCount} platforms.`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
