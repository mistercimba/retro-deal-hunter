import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildPricechartingPalLocalCatalog,
  buildPricechartingPalScopedCatalog,
  promotePricechartingPalPlatformSnapshot
} from './build-pricecharting-pal-catalog.mjs';

const ALL = ['PS2', 'GameCube'];
const T1 = '2026-09-01T10:00:00Z';
const T2 = '2026-09-07T10:00:00Z';

const consoleSlug = (platform) => ({
  PS2: 'pal-playstation-2',
  GameCube: 'pal-gamecube'
})[platform];

function game(platform, index, generatedAt, overrides = {}) {
  const slug = overrides.slug ?? `${platform.toLowerCase().replace(/\s+/g, '-')}-game-${index}`;
  return {
    platform,
    region: 'PAL',
    title: overrides.title ?? `${platform} Game ${index}`,
    pricechartingUrl: `https://www.pricecharting.com/game/${consoleSlug(platform)}/${slug}`,
    pricechartingId: overrides.pricechartingId ?? null,
    pricechartingSlug: slug,
    looseUsd: overrides.looseUsd ?? 10 + index,
    cibUsd: overrides.cibUsd ?? 20 + index,
    newUsd: overrides.newUsd ?? 30 + index,
    scrapedAt: generatedAt
  };
}

function raw(platformCounts, generatedAt) {
  const platforms = Object.keys(platformCounts);
  const games = [];
  const metadata = [];
  for (const platform of platforms) {
    const count = platformCounts[platform];
    const rows = Array.from({ length: count }, (_, index) => game(platform, index + 1, generatedAt,
      platform === 'PS2' && index === 0
        ? { slug: 'suikoden-v', title: 'Suikoden V', pricechartingId: generatedAt === T1 ? 'legacy-id' : null }
        : {}));
    games.push(...rows);
    metadata.push({
      platform,
      expectedTotal: count,
      loadedRows: count,
      parsedGames: count,
      complete: true,
      scrapedAt: generatedAt
    });
  }
  return {
    version: 1,
    scraperVersion: 1,
    generatedAt,
    source: 'pricecharting-pal-public-catalog',
    region: 'PAL',
    platformsRequested: platforms,
    platforms: metadata,
    games
  };
}

const baseRaw = raw({ PS2: 5, GameCube: 3 }, T1);
const base = buildPricechartingPalLocalCatalog(baseRaw, { requiredPlatforms: ALL });
const baseSuikoden = base.games.find((entry) => entry.title === 'Suikoden V');
baseSuikoden.aliases = ['Suikoden 5'];
assert.equal(base.platformRefreshes.PS2, T1);
assert.equal(base.platformRefreshes.GameCube, T1);

const scopedRaw = raw({ PS2: 6 }, T2);
const scoped = buildPricechartingPalScopedCatalog(scopedRaw, {
  previousCatalog: base,
  scopePlatforms: ['PS2'],
  allPlatforms: ALL
});

assert.equal(scoped.games.filter((entry) => entry.platform === 'PS2').length, 6);
assert.equal(scoped.games.filter((entry) => entry.platform === 'GameCube').length, 3);
assert.deepEqual(
  scoped.games.filter((entry) => entry.platform === 'GameCube'),
  base.games.filter((entry) => entry.platform === 'GameCube'),
  'platform-scoped refresh must preserve untouched platform rows exactly'
);
const refreshedSuikoden = scoped.games.find((entry) => entry.title === 'Suikoden V');
assert.deepEqual(refreshedSuikoden.aliases, ['Suikoden 5'], 'manual aliases survive platform refresh');
assert.equal(refreshedSuikoden.pricechartingId, 'legacy-id', 'known PriceCharting IDs survive when scoped raw has none');
assert.equal(scoped.platformRefreshes.PS2, T2);
assert.equal(scoped.platformRefreshes.GameCube, T1, 'untouched platform retains its own refresh timestamp');
assert.deepEqual(scoped.lastRefresh, {
  mode: 'platform-scoped',
  platforms: ['PS2'],
  generatedAt: T2
});
assert.equal(scoped.validation.platformCount, 2);
assert.equal(scoped.validation.gameCount, 9);
assert.equal(scoped.validation.platformStats.find((row) => row.platform === 'GameCube').gameCount, 3);
assert.equal(scoped.validation.platformStats.find((row) => row.platform === 'PS2').gameCount, 6);

assert.throws(
  () => buildPricechartingPalScopedCatalog(raw({ PS2: 6, GameCube: 3 }, T2), {
    previousCatalog: base,
    scopePlatforms: ['PS2'],
    allPlatforms: ALL
  }),
  /platform scope mismatch/,
  'scoped raw payload may not smuggle another platform into the promotion'
);

{
  const largeBase = buildPricechartingPalLocalCatalog(raw({ PS2: 10, GameCube: 3 }, T1), {
    requiredPlatforms: ALL
  });
  const shrunk = raw({ PS2: 7 }, T2);
  assert.throws(
    () => buildPricechartingPalScopedCatalog(shrunk, {
      previousCatalog: largeBase,
      scopePlatforms: ['PS2'],
      allPlatforms: ALL
    }),
    /catastrophic shrink for PS2/,
    'platform refresh keeps the same 20% catastrophic-shrink guard as full refresh'
  );
}

{
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'pc-pal-platform-refresh-'));
  const rawPath = path.join(temp, 'raw.json');
  const outputPath = path.join(temp, 'catalog.json');
  const original = `${JSON.stringify(base, null, 2)}\n`;
  await fs.writeFile(outputPath, original);

  const broken = raw({ PS2: 6 }, T2);
  broken.platforms[0].complete = false;
  await fs.writeFile(rawPath, `${JSON.stringify(broken, null, 2)}\n`);
  await assert.rejects(
    promotePricechartingPalPlatformSnapshot({
      rawPath,
      outputPath,
      platforms: ['PS2'],
      allPlatforms: ALL
    }),
    /snapshot rejected/,
    'invalid scoped refresh must fail closed'
  );
  assert.equal(await fs.readFile(outputPath, 'utf8'), original,
    'failed scoped refresh must preserve the previous catalog byte-for-byte');

  await fs.writeFile(rawPath, `${JSON.stringify(scopedRaw, null, 2)}\n`);
  const promoted = await promotePricechartingPalPlatformSnapshot({
    rawPath,
    outputPath,
    platforms: ['PS2'],
    allPlatforms: ALL
  });
  assert.equal(promoted.games.length, 9);
  const disk = JSON.parse(await fs.readFile(outputPath, 'utf8'));
  assert.equal(disk.platformRefreshes.PS2, T2);
  assert.equal(disk.platformRefreshes.GameCube, T1);
  assert.deepEqual(
    disk.games.filter((entry) => entry.platform === 'GameCube'),
    base.games.filter((entry) => entry.platform === 'GameCube')
  );

  await fs.rm(temp, { recursive: true, force: true });
}

console.log('PriceCharting platform-scoped refresh safety tests passed.');
