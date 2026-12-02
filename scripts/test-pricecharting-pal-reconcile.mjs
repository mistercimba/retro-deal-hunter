import assert from 'node:assert/strict';

import {
  reconcilePricechartingPalFullSnapshot,
  reconciliationMarkdown
} from './pricecharting-pal-reconcile.mjs';

const T0 = '2026-08-01T00:00:00.000Z';
const T1 = '2026-09-01T00:00:00.000Z';

const mainGame = ({
  platform = 'PS2', title, slug, aliases = [], loose = 10, cib = 20, newPrice = 30, pricechartingId = null
}) => ({
  platform,
  region: 'PAL',
  title,
  normalizedTitle: title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
  aliases,
  pricechartingUrl: `https://www.pricecharting.com/game/${platform === 'GameCube' ? 'pal-gamecube' : 'pal-playstation-2'}/${slug}`,
  pricechartingId,
  pricechartingSlug: slug,
  loose,
  cib,
  new: newPrice,
  scrapedAt: T1
});

const supplementGame = ({
  platform = 'PS2', title, slug, aliases = [], loose = 11, cib = 21, newPrice = 31, fetchedAt = T0
}) => ({
  platform,
  region: 'PAL',
  title,
  normalizedTitle: title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
  aliases,
  pricechartingUrl: `https://www.pricecharting.com/game/${platform === 'GameCube' ? 'pal-gamecube' : 'pal-playstation-2'}/${slug}`,
  pricechartingId: null,
  pricechartingSlug: slug,
  loose,
  cib,
  new: newPrice,
  scrapedAt: fetchedAt,
  fetchedAt,
  provenance: 'targeted-live-refresh'
});

const supplement = (games) => ({
  version: 1,
  generatedAt: T0,
  source: 'pricecharting-pal-supplement',
  region: 'PAL',
  currency: 'USD',
  games
});

const previous = {
  version: 1,
  generatedAt: T0,
  source: 'pricecharting-pal-local-snapshot',
  games: [
    mainGame({ title: 'Suikoden V', slug: 'suikoden-v', aliases: ['Suikoden 5'] }),
    mainGame({ title: 'Old Vanished', slug: 'old-vanished' }),
    mainGame({ title: 'URL Changed', slug: 'url-changed-old' }),
    mainGame({ platform: 'GameCube', title: 'Resident Evil 4', slug: 'resident-evil-4' })
  ]
};

const current = {
  version: 1,
  generatedAt: T1,
  source: 'pricecharting-pal-local-snapshot',
  games: [
    mainGame({ title: 'Suikoden V', slug: 'suikoden-v', aliases: ['Suikoden 5'], loose: null, pricechartingId: null }),
    mainGame({ title: 'URL Changed', slug: 'url-changed-new' }),
    mainGame({ title: 'Collision Owner', slug: 'collision-owner', aliases: ['Taken Alias'] }),
    mainGame({ platform: 'GameCube', title: 'Resident Evil 4', slug: 'resident-evil-4' })
  ]
};

const inputSupplement = supplement([
  supplementGame({ title: 'Suikoden V Special Query', slug: 'suikoden-v', aliases: ['Suikoden Five'], loose: 12 }),
  supplementGame({ title: 'Still Missing', slug: 'still-missing' }),
  supplementGame({ title: 'URL Changed', slug: 'url-changed-supplement' })
]);

const result = reconcilePricechartingPalFullSnapshot({
  previousMainCatalog: previous,
  currentMainCatalog: current,
  supplement: inputSupplement,
  generatedAt: T1
});

assert.equal(result.report.supplementInputCount, 3);
assert.equal(result.report.supplementPromotedCount, 1,
  'only exact URL matches are safe to promote out of the supplement');
assert.equal(result.report.supplementRemainingCount, 2);
assert.equal(result.report.unresolvedSupplementCount, 1);
assert.equal(result.report.supplementIdentityConflictCount, 1,
  'same normalized identity with a different URL must be retained and reported, not guessed away');
assert.equal(result.report.mainVanishedCount, 1);
assert.equal(result.report.mainIdentityChangeCount, 1);

const reconciledSuikoden = result.mainCatalog.games.find((game) => game.title === 'Suikoden V');
assert.ok(reconciledSuikoden.aliases.includes('Suikoden Five'));
assert.ok(reconciledSuikoden.aliases.includes('Suikoden V Special Query'));
assert.equal(reconciledSuikoden.loose, 12,
  'an exact supplement URL may fill a missing main price but never overwrite a present full-snapshot price');
assert.equal(reconciledSuikoden.cib, 20);
assert.equal(reconciledSuikoden.new, 30);
assert.equal(result.report.filledPriceCount, 1);
assert.equal(result.supplement.games.some((game) => game.pricechartingUrl.endsWith('/suikoden-v')), false,
  'redundant exact-URL supplement entries are removed after safe promotion');
assert.equal(result.supplement.games.some((game) => game.title === 'Still Missing'), true);
assert.equal(result.supplement.games.some((game) => game.title === 'URL Changed'), true,
  'identity conflict remains in supplement for later targeted/manual resolution');
assert.equal(result.supplement.generatedAt, T1);
assert.match(reconciliationMarkdown(result.report), /only exact PriceCharting URLs are promoted/i);

// Exact URL is not enough to permit a colliding alias to be injected into main.
const collidingSupplement = supplement([
  supplementGame({ title: 'Suikoden V', slug: 'suikoden-v', aliases: ['Taken Alias'] })
]);
assert.throws(
  () => reconcilePricechartingPalFullSnapshot({
    previousMainCatalog: previous,
    currentMainCatalog: current,
    supplement: collidingSupplement,
    generatedAt: T1
  }),
  /alias collision/,
  'alias collisions must fail closed instead of corrupting main lookup identity'
);

// Empty supplement is a legitimate no-op reconciliation and still reports main catalog changes.
const empty = reconcilePricechartingPalFullSnapshot({
  previousMainCatalog: previous,
  currentMainCatalog: current,
  supplement: supplement([]),
  generatedAt: T1
});
assert.equal(empty.report.supplementInputCount, 0);
assert.equal(empty.report.supplementPromotedCount, 0);
assert.equal(empty.report.mainVanishedCount, 1);
assert.equal(empty.report.mainIdentityChangeCount, 1);
assert.equal(empty.supplement.generatedAt, T0,
  'empty/unmodified supplement does not churn its own generatedAt');

console.log('PriceCharting PAL full reconciliation tests passed.');
