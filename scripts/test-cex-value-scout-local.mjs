import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  CEX_SCOUT_LOCAL_CLEANUP_VERSION,
  cexScoutLocalTitleCandidates,
  resolveCexScoutLocalPricecharting,
  withLegacyCexScoutVolumes
} from './cex-value-scout-local.mjs';

assert.equal(CEX_SCOUT_LOCAL_CLEANUP_VERSION, 'cex-cleanup-2');

const catalog = buildPricechartingLocalCatalogIndex({
  version: 1,
  source: 'test-pal',
  generatedAt: '2026-09-04T22:00:00Z',
  currency: 'USD',
  games: [
    {
      platform: 'PS2',
      title: 'Suikoden V',
      normalizedTitle: 'suikoden v',
      aliases: ['Suikoden 5'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/suikoden-v',
      loose: 40,
      cib: 72,
      new: 150
    },
    {
      platform: 'PS2',
      title: 'Some Game',
      normalizedTitle: 'some game',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/some-game',
      loose: 10,
      cib: 20,
      new: 40
    },
    {
      platform: 'GameCube',
      title: 'Eternal Darkness',
      normalizedTitle: 'eternal darkness',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-gamecube/eternal-darkness',
      loose: 25.31,
      cib: 32,
      new: 100.58
    },
    {
      platform: 'GameCube',
      title: 'Mario Party 6',
      normalizedTitle: 'mario party 6',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-gamecube/mario-party-6',
      loose: 30,
      cib: 45,
      new: 100
    },
    {
      platform: 'PS1',
      title: 'Final Fantasy IX',
      normalizedTitle: 'final fantasy ix',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation/final-fantasy-ix',
      loose: 20,
      cib: 35,
      new: 90
    },
    {
      platform: '3DS',
      title: 'Animal Crossing Happy Home Designer',
      normalizedTitle: 'animal crossing happy home designer',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/animal-crossing-happy-home-designer',
      loose: 8,
      cib: 12,
      new: 25
    },
    {
      platform: 'Game Boy',
      title: 'Aladdin',
      normalizedTitle: 'aladdin',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-gameboy/aladdin',
      loose: 10,
      cib: 25,
      new: 80
    },
    {
      platform: 'Game Boy',
      title: 'The Lion King',
      normalizedTitle: 'the lion king',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-gameboy/the-lion-king',
      loose: 10,
      cib: 25,
      new: 80
    },
    {
      platform: '3DS',
      title: 'LEGO Jurassic World',
      normalizedTitle: 'lego jurassic world',
      aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/lego-jurassic-world',
      loose: 10,
      cib: 20,
      new: 30
    }
  ]
});

assert.deepEqual(
  cexScoutLocalTitleCandidates('Suikoden V, Sem Manual, Caixa'),
  ['Suikoden V, Sem Manual, Caixa', 'Suikoden V'],
  'CeX packaging suffix is safely removable for identity lookup'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Suikoden V, Caixa'),
  ['Suikoden V, Caixa', 'Suikoden V']
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Mario Party 6 (Solo Juego), + Manual, Caixa'),
  ['Mario Party 6 (Solo Juego), + Manual, Caixa', 'Mario Party 6'],
  'CeX complete-copy and solo-juego annotations are completeness metadata, not title identity'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Final Fantasy IX (4 Discos), + Manual, Caixa'),
  ['Final Fantasy IX (4 Discos), + Manual, Caixa', 'Final Fantasy IX'],
  'CeX multi-disc count and complete-copy annotations are removable for title identity'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Animal Crossing: Happy Home Designer (No Card)'),
  ['Animal Crossing: Happy Home Designer (No Card)', 'Animal Crossing: Happy Home Designer'],
  'missing-card annotation is removable without changing the game identity'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates("Aladdin (Disney's), Sem Caixa"),
  ["Aladdin (Disney's), Sem Caixa", 'Aladdin'],
  'CeX Disney publisher annotation and packaging suffix can be removed together'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates("Lion King, The (Disney's), Sem Caixa"),
  ["Lion King, The (Disney's), Sem Caixa", 'Lion King, The'],
  'trailing article remains available for the local token-equivalent matcher'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('LEGO Jurassic World (No Figure)'),
  ['LEGO Jurassic World (No Figure)', 'LEGO Jurassic World']
);
assert.deepEqual(
  cexScoutLocalTitleCandidates("Disney's Aladdin"),
  ["Disney's Aladdin"],
  'publisher words are never stripped unless they are the known parenthetical CeX annotation'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Some Game Platinum'),
  ['Some Game Platinum'],
  'edition words are never stripped to force a baseline match'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Some Game (Limited Edition)'),
  ['Some Game (Limited Edition)'],
  'edition annotations are never treated as removable completeness metadata'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Some Game (Limited Edition), + Manual, Caixa'),
  ['Some Game (Limited Edition), + Manual, Caixa', 'Some Game (Limited Edition)'],
  'complete-copy cleanup must retain edition identity'
);
assert.deepEqual(
  cexScoutLocalTitleCandidates('Some Game (4 Discos de Oro), + Manual, Caixa'),
  ['Some Game (4 Discos de Oro), + Manual, Caixa', 'Some Game (4 Discos de Oro)'],
  'disc-count cleanup must require the whole parenthetical annotation, not arbitrary title text'
);

const exact = resolveCexScoutLocalPricecharting({ platform: 'PS2', boxName: 'Suikoden V' }, catalog);
assert.ok(exact);
assert.equal(exact.matchConfidence, 'high');
assert.equal(exact.matchedBy, 'title');
assert.equal(exact.looseUsd, 40);
assert.equal(exact.cibUsd, 72);
assert.equal(exact.source, 'local-pal-catalog');

const conditioned = resolveCexScoutLocalPricecharting({
  platform: 'PS2',
  boxName: 'Suikoden V, Sem Manual, Caixa'
}, catalog);
assert.ok(conditioned);
assert.equal(conditioned.lookupTitle, 'Suikoden V');
assert.equal(conditioned.matchedBy, 'cex-condition-title');
assert.equal(conditioned.cibUsd, 72);

const marioPartyComplete = resolveCexScoutLocalPricecharting({
  platform: 'GameCube',
  boxName: 'Mario Party 6 (Solo Juego), + Manual, Caixa'
}, catalog);
assert.ok(marioPartyComplete);
assert.equal(marioPartyComplete.lookupTitle, 'Mario Party 6');
assert.equal(marioPartyComplete.matchedBy, 'cex-condition-title');

const finalFantasyMultiDisc = resolveCexScoutLocalPricecharting({
  platform: 'PS1',
  boxName: 'Final Fantasy IX (4 Discos), + Manual, Caixa'
}, catalog);
assert.ok(finalFantasyMultiDisc);
assert.equal(finalFantasyMultiDisc.lookupTitle, 'Final Fantasy IX');
assert.equal(finalFantasyMultiDisc.matchedBy, 'cex-condition-title');

const noCard = resolveCexScoutLocalPricecharting({
  platform: '3DS', boxName: 'Animal Crossing: Happy Home Designer (No Card)'
}, catalog);
assert.ok(noCard);
assert.equal(noCard.lookupTitle, 'Animal Crossing: Happy Home Designer');
assert.equal(noCard.matchConfidence, 'high');
assert.equal(noCard.matchedBy, 'cex-condition-title');

const disney = resolveCexScoutLocalPricecharting({
  platform: 'Game Boy', boxName: "Aladdin (Disney's), Sem Caixa"
}, catalog);
assert.ok(disney);
assert.equal(disney.lookupTitle, 'Aladdin');
assert.equal(disney.matchConfidence, 'high');

const trailingArticle = resolveCexScoutLocalPricecharting({
  platform: 'Game Boy', boxName: "Lion King, The (Disney's), Sem Caixa"
}, catalog);
assert.ok(trailingArticle);
assert.equal(trailingArticle.matchConfidence, 'medium');
assert.equal(trailingArticle.matchedBy, 'cex-condition-token-equivalent');
assert.equal(trailingArticle.title, 'The Lion King');

const noFigure = resolveCexScoutLocalPricecharting({
  platform: '3DS', boxName: 'LEGO Jurassic World (No Figure)'
}, catalog);
assert.ok(noFigure);
assert.equal(noFigure.lookupTitle, 'LEGO Jurassic World');

const alias = resolveCexScoutLocalPricecharting({ platform: 'PS2', boxName: 'Suikoden 5' }, catalog);
assert.ok(alias);
assert.equal(alias.matchConfidence, 'medium');
assert.equal(alias.matchedBy, 'alias');

assert.equal(
  resolveCexScoutLocalPricecharting({ platform: 'GameCube', boxName: 'Suikoden V' }, catalog),
  null,
  'never cross-match platforms'
);
assert.equal(
  resolveCexScoutLocalPricecharting({ platform: 'PS2', boxName: 'Some Game Platinum' }, catalog),
  null,
  'special-edition text cannot silently fall back to the base game'
);
assert.equal(
  resolveCexScoutLocalPricecharting({ platform: 'PS2', boxName: 'Some Game (Limited Edition)' }, catalog),
  null,
  'special-edition annotations cannot silently fall back to the base game'
);
assert.equal(
  resolveCexScoutLocalPricecharting({ platform: 'PS2', boxName: 'Some Game (Limited Edition), + Manual, Caixa' }, catalog),
  null,
  'completeness cleanup cannot erase a special-edition signal'
);

const ambiguousCatalog = buildPricechartingLocalCatalogIndex({
  version: 1,
  currency: 'USD',
  games: [
    { platform: 'PS2', title: 'Collision', normalizedTitle: 'collision', aliases: [], loose: 1, cib: 2, new: 3 },
    { platform: 'PS2', title: 'Other', normalizedTitle: 'other', aliases: ['Collision'], loose: 4, cib: 5, new: 6 }
  ]
});
assert.equal(
  resolveCexScoutLocalPricecharting({ platform: 'PS2', boxName: 'Collision' }, ambiguousCatalog),
  null,
  'ambiguous local identities fail closed'
);

const local = resolveCexScoutLocalPricecharting({ platform: 'GameCube', boxName: 'Eternal Darkness' }, catalog);
const withVolume = withLegacyCexScoutVolumes(local, {
  title: 'Eternal Darkness',
  url: local.url,
  looseUsd: 999,
  cibUsd: 999,
  looseVolumeAnnual: 1.5,
  cibVolumeAnnual: 3
});
assert.equal(withVolume.looseUsd, 25.31, 'legacy cache must never override local snapshot prices');
assert.equal(withVolume.cibUsd, 32);
assert.equal(withVolume.looseVolumeAnnual, 1.5, 'legacy volume may be reused for same identity');
assert.equal(withVolume.cibVolumeAnnual, 3);

const mismatchedLegacy = withLegacyCexScoutVolumes(local, {
  title: 'Different Game',
  url: 'https://www.pricecharting.com/game/pal-gamecube/different-game',
  looseVolumeAnnual: 99,
  cibVolumeAnnual: 99
});
assert.equal(mismatchedLegacy.looseVolumeAnnual, null, 'different legacy identity is ignored');
assert.equal(mismatchedLegacy.cibVolumeAnnual, null);

const scout = await fs.readFile(new URL('./cex-value-scout.mjs', import.meta.url), 'utf8');
assert.match(scout, /resolveCexScoutLocalPricecharting/);
assert.match(scout, /getDefaultPricechartingLocalCatalogIndex/);
assert.match(scout, /pricechartingHttpRequests:\s*0/, 'CeX scout reports zero PriceCharting HTTP');
assert.doesNotMatch(scout, /www\.pricecharting\.com|PC_MAX_LOOKUPS|PC_REQUEST_DELAY_MS|parseProductPage|parseSearchLinks|slugifyTitle/,
  'runtime CeX scout contains no PriceCharting network crawler');

const workflow = await fs.readFile(new URL('../.github/workflows/cex-value-scout.yml', import.meta.url), 'utf8');
const prChecks = await fs.readFile(new URL('../.github/workflows/check.yml', import.meta.url), 'utf8');
const triggers = workflow.slice(workflow.indexOf('on:'), workflow.indexOf('\npermissions:'));
assert.match(workflow, /Scan CeX Portugal against local PAL catalog/);
assert.match(workflow, /scripts\/cex-value-scout-local\.mjs/);
assert.doesNotMatch(workflow, /node scripts\/test-cex-value-scout-local\.mjs/,
  'CeX production must not rerun the static local-PAL regression on every scan');
assert.match(prChecks, /node scripts\/test-cex-value-scout-local\.mjs/,
  'PR Checks must run the CeX local PAL regression before merge');
assert.doesNotMatch(triggers, /^  push:\s*$/m,
  'CeX production scout must not run on repository pushes just to refresh the local PAL dependency');
assert.doesNotMatch(workflow, /PC_MAX_LOOKUPS|PC_REQUEST_DELAY_MS|PC_CACHE_TTL_HOURS|PC_ERROR_TTL_HOURS/,
  'CeX scout workflow no longer configures PriceCharting network budgets or TTLs');

console.log('CeX scout local PAL regression tests passed.');