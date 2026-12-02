import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildPricechartingPalLocalCatalog,
  promotePricechartingPalSnapshot,
  validatePricechartingPalRawSnapshot
} from './build-pricecharting-pal-catalog.mjs';

const scrapedAt = '2026-09-04T17:00:00Z';

function game(platform, slug, title, prices = { looseUsd: 10, cibUsd: 20, newUsd: 30 }) {
  const consoleSlug = {
    PS2: 'pal-playstation-2',
    GameCube: 'pal-gamecube'
  }[platform];
  return {
    platform,
    region: 'PAL',
    title,
    pricechartingUrl: `https://www.pricecharting.com/game/${consoleSlug}/${slug}`,
    pricechartingId: null,
    pricechartingSlug: slug,
    looseUsd: prices.looseUsd ?? null,
    cibUsd: prices.cibUsd ?? null,
    newUsd: prices.newUsd ?? null,
    scrapedAt
  };
}

function rawSnapshot({ ps2Count = 2, gamecubeCount = 2 } = {}) {
  const ps2 = Array.from({ length: ps2Count }, (_, index) => game(
    'PS2',
    index === 0 ? 'suikoden-v' : `ps2-game-${index + 1}`,
    index === 0 ? 'Suikoden V' : `PS2 Game ${index + 1}`
  ));
  const gamecube = Array.from({ length: gamecubeCount }, (_, index) => game(
    'GameCube',
    index === 0 ? 'resident-evil-4' : `gamecube-game-${index + 1}`,
    index === 0 ? 'Resident Evil 4' : `GameCube Game ${index + 1}`
  ));
  return {
    version: 1,
    scraperVersion: 1,
    generatedAt: scrapedAt,
    source: 'pricecharting-pal-public-catalog',
    region: 'PAL',
    platformsRequested: ['PS2', 'GameCube'],
    platforms: [
      { platform: 'PS2', expectedTotal: ps2Count, loadedRows: ps2Count, parsedGames: ps2Count, complete: true },
      { platform: 'GameCube', expectedTotal: gamecubeCount, loadedRows: gamecubeCount, parsedGames: gamecubeCount, complete: true }
    ],
    games: [...ps2, ...gamecube]
  };
}

const requiredPlatforms = ['PS2', 'GameCube'];
const previousBootstrap = {
  version: 1,
  source: 'bootstrap-fixture-no-market-data',
  games: [
    {
      platform: 'PS2',
      title: 'Suikoden V',
      normalizedTitle: 'suikoden v',
      aliases: ['Suikoden 5'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/suikoden-v',
      pricechartingId: 'legacy-id'
    }
  ]
};

const validRaw = rawSnapshot();
const validation = validatePricechartingPalRawSnapshot(validRaw, { previousCatalog: previousBootstrap, requiredPlatforms });
assert.equal(validation.gameCount, 4);
assert.equal(validation.platformCount, 2);

const built = buildPricechartingPalLocalCatalog(validRaw, { previousCatalog: previousBootstrap, requiredPlatforms });
const suikoden = built.games.find((entry) => entry.platform === 'PS2' && entry.title === 'Suikoden V');
assert.deepEqual(suikoden.aliases, ['Suikoden 5'], 'manual aliases survive snapshot promotion');
assert.equal(suikoden.pricechartingId, 'legacy-id', 'known IDs survive when the raw scraper has no ID');
assert.equal(suikoden.loose, 10);
assert.equal(suikoden.cib, 20);
assert.equal(suikoden.new, 30);
assert.equal(built.currency, 'USD');
assert.equal(built.source, 'pricecharting-pal-local-snapshot');

{
  const broken = rawSnapshot();
  broken.platforms[0].expectedTotal = 3;
  broken.platforms[0].loadedRows = 2;
  broken.platforms[0].complete = false;
  assert.throws(
    () => validatePricechartingPalRawSnapshot(broken, { requiredPlatforms }),
    /incomplete lazy-load|marked PS2 incomplete/,
    'partial lazy-loading must be rejected'
  );
}

{
  const broken = rawSnapshot();
  broken.platforms[0].expectedTotal = null;
  assert.throws(
    () => validatePricechartingPalRawSnapshot(broken, { requiredPlatforms }),
    /trustworthy expectedTotal/,
    'unknown catalog totals must fail closed'
  );
}

{
  const broken = rawSnapshot();
  broken.games[1].pricechartingUrl = broken.games[0].pricechartingUrl;
  assert.throws(
    () => validatePricechartingPalRawSnapshot(broken, { requiredPlatforms }),
    /duplicate PriceCharting URL/,
    'duplicate products must be rejected'
  );
}

{
  const broken = rawSnapshot();
  broken.games[0].looseUsd = -5;
  assert.throws(
    () => validatePricechartingPalRawSnapshot(broken, { requiredPlatforms }),
    /invalid looseUsd/,
    'invalid prices must be rejected'
  );
}

{
  const broken = rawSnapshot();
  broken.games[0].looseUsd = null;
  broken.games[0].cibUsd = null;
  broken.games[0].newUsd = null;
  assert.throws(
    () => validatePricechartingPalRawSnapshot(broken, { requiredPlatforms }),
    /too many products without any price for PS2/,
    'suspicious missing-price rates must be rejected per platform'
  );
}

{
  const previousReal = {
    version: 1,
    source: 'pricecharting-pal-local-snapshot',
    games: Array.from({ length: 10 }, (_, index) => ({ platform: 'PS2', title: `Old ${index}` }))
  };
  const shrunk = rawSnapshot({ ps2Count: 7, gamecubeCount: 2 });
  assert.throws(
    () => validatePricechartingPalRawSnapshot(shrunk, { previousCatalog: previousReal, requiredPlatforms }),
    /catastrophic shrink for PS2/,
    'a real catalog may not silently shrink by more than 20%'
  );
}

{
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'pc-pal-snapshot-'));
  const rawPath = path.join(temp, 'raw.json');
  const outputPath = path.join(temp, 'catalog.json');
  const original = `${JSON.stringify(previousBootstrap, null, 2)}\n`;
  await fs.writeFile(outputPath, original);

  const broken = rawSnapshot();
  broken.platforms[0].complete = false;
  await fs.writeFile(rawPath, `${JSON.stringify(broken, null, 2)}\n`);
  await assert.rejects(
    promotePricechartingPalSnapshot({ rawPath, outputPath, requiredPlatforms }),
    /snapshot rejected/,
    'failed validation must reject promotion'
  );
  assert.equal(await fs.readFile(outputPath, 'utf8'), original, 'failed promotion must preserve the previous snapshot byte-for-byte');

  await fs.writeFile(rawPath, `${JSON.stringify(validRaw, null, 2)}\n`);
  const promoted = await promotePricechartingPalSnapshot({ rawPath, outputPath, requiredPlatforms });
  assert.equal(promoted.games.length, 4);
  const disk = JSON.parse(await fs.readFile(outputPath, 'utf8'));
  assert.equal(disk.games.length, 4);
  assert.deepEqual(
    disk.games.find((entry) => entry.title === 'Suikoden V')?.aliases,
    ['Suikoden 5'],
    'successful atomic promotion writes the validated catalog'
  );

  await fs.rm(temp, { recursive: true, force: true });
}

console.log('PriceCharting PAL snapshot builder tests passed.');
