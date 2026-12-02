import assert from 'node:assert/strict';
import {
  DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS,
  VINTED_REVIEW_CORE_MAX_DEFERRED_RUNS,
  VINTED_REVIEW_LOW_MAX_DEFERRED_RUNS,
  pruneVintedReviewQueue
} from './vinted-review-retention.mjs';
import { resolveVintedPlatformEvidence } from './vinted-platform-evidence.mjs';
import { enrichVintedVisualRows, VINTED_VISUAL_STATE_VERSION } from './vinted-visual-evidence.mjs';
import { projectVintedVisualRowsToReview } from './vinted-visual-input.mjs';

function candidate(id, {
  title = id,
  platform = 'PS2',
  category = 'ps2',
  price = '20',
  score = 70,
  isBundle = false,
  isConsoleLead = false,
  deferredRuns = 0
} = {}) {
  return {
    id,
    title,
    price,
    triage: { platform, category, score, isBundle, isConsoleLead },
    _reviewQueue: { deferredRuns }
  };
}

const staleLow = candidate('stale-low', {
  platform: 'Magic',
  category: 'magic-bulk',
  deferredRuns: VINTED_REVIEW_LOW_MAX_DEFERRED_RUNS + 1
});
const freshLow = candidate('fresh-low', {
  platform: 'Magic',
  category: 'magic-bulk',
  deferredRuns: VINTED_REVIEW_LOW_MAX_DEFERRED_RUNS
});
const staleCore = candidate('stale-core', {
  platform: 'PS2',
  category: 'ps2',
  deferredRuns: VINTED_REVIEW_CORE_MAX_DEFERRED_RUNS + 1
});
const freshCore = candidate('fresh-core', {
  platform: 'PS2',
  category: 'ps2',
  deferredRuns: VINTED_REVIEW_CORE_MAX_DEFERRED_RUNS
});
const ancientZelda = candidate('ancient-zelda', {
  title: 'The Legend of Zelda NES',
  platform: 'NES',
  category: 'zelda-nes',
  deferredRuns: 999
});
const ancientGameCube = candidate('ancient-gamecube', {
  title: 'Paper Mario GameCube',
  platform: 'GameCube',
  category: 'gamecube',
  deferredRuns: 999
});
const ancientBundle = candidate('ancient-bundle', {
  title: 'Lot 20 jeux PS2',
  platform: 'PS2',
  category: 'bundle',
  score: 140,
  isBundle: true,
  deferredRuns: 999
});

const aged = pruneVintedReviewQueue([
  staleLow,
  freshLow,
  staleCore,
  freshCore,
  ancientZelda,
  ancientGameCube,
  ancientBundle
]);
assert.deepEqual(
  new Set(aged.items.map((item) => item.id)),
  new Set(['fresh-low', 'fresh-core', 'ancient-zelda', 'ancient-gamecube', 'ancient-bundle'])
);
assert.equal(aged.stats.staleEvictedCount, 2);
assert.deepEqual(
  new Set(aged.evicted.filter((entry) => entry.reason === 'stale').map((entry) => entry.candidate.id)),
  new Set(['stale-low', 'stale-core'])
);

const crowded = [];
for (let index = 0; index < DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS + 40; index += 1) {
  crowded.push(candidate(`core-${index}`, {
    platform: 'PS2',
    category: 'ps2',
    price: String(20 + index),
    deferredRuns: index % 3
  }));
}
crowded.push(ancientZelda, ancientGameCube, ancientBundle);

const capped = pruneVintedReviewQueue(crowded);
assert.equal(capped.items.length, DEFAULT_VINTED_REVIEW_QUEUE_MAX_ITEMS);
assert.equal(capped.stats.capEvictedCount, 43);
for (const protectedId of ['ancient-zelda', 'ancient-gamecube', 'ancient-bundle']) {
  assert.ok(capped.items.some((item) => item.id === protectedId), `${protectedId} must survive capacity pruning`);
}

const tiny = pruneVintedReviewQueue(
  [
    candidate('plain-ps2', { platform: 'PS2', category: 'ps2', deferredRuns: 0 }),
    candidate('ps2-bundle', { platform: 'PS2', category: 'bundle', score: 140, isBundle: true, deferredRuns: 50 }),
    candidate('zelda-gba', { platform: 'GBA', category: 'zelda-gba', deferredRuns: 50 })
  ],
  { maxItems: 25 }
);
assert.deepEqual(tiny.items.slice(0, 2).map((item) => item.id).sort(), ['ps2-bundle', 'zelda-gba']);

const saturatedProtected = Array.from({ length: 300 }, (_, index) => candidate(`aged-gc-${index}`, {
  title: 'Paper Mario GameCube', platform: 'GameCube', category: 'gamecube', deferredRuns: 999
}));
const freshZelda = candidate('fresh-priority-zelda', {
  title: 'The Legend of Zelda NES', platform: 'NES', category: 'zelda-nes'
});
const freshPriority = pruneVintedReviewQueue([...saturatedProtected, freshZelda]);
assert.ok(freshPriority.items.some((item) => item.id === freshZelda.id),
  'an aged protected backlog cannot evict a fresh candidate with higher objective priority');
assert.equal(freshPriority.items.length, 300);
assert.equal(freshPriority.stats.staleEvictedCount, 0, 'protected candidates still have no age expiry');
assert.equal(freshPriority.evicted[0].tier, 'protected', 'capacity still applies within protected candidates');

const nesClassicsGbaTitle = 'The Legend of Zelda NES Classics – Game Boy Advance – Cartucho + Manual';
const explicitGba = resolveVintedPlatformEvidence(nesClassicsGbaTitle);
assert.equal(explicitGba.ambiguous, false);
assert.equal(explicitGba.def?.platform, 'GBA', 'full Game Boy Advance evidence outranks the NES Classics branding token');

const correctedQueue = pruneVintedReviewQueue([
  candidate('wrong-nes-gba', {
    title: nesClassicsGbaTitle,
    platform: 'NES',
    category: 'zelda-nes',
    score: 170,
    deferredRuns: 12
  })
], { maxItems: 25 });
assert.equal(correctedQueue.items[0].triage.platform, 'GBA');
assert.equal(correctedQueue.items[0].triage.category, 'zelda-gba');
assert.equal(correctedQueue.items[0].triage.label, 'Zelda GBA');
assert.match(correctedQueue.items[0].triage.reasons.join(' '), /corrected from NES to GBA/i);

const mixedPlatforms = resolveVintedPlatformEvidence('Lot jeux PS1 + PS2');
assert.equal(mixedPlatforms.ambiguous, true, 'two similarly strong explicit platforms remain ambiguous instead of being guessed');

const visualOriginal = {
  candidate: {
    id: 'visual-wrong-platform',
    title: 'Zelda collector game',
    price: '30',
    currency: 'EUR',
    url: 'https://www.vinted.pt/items/visual-wrong-platform',
    triage: {
      platform: 'NES',
      category: 'zelda-nes',
      label: 'Zelda NES',
      score: 170,
      isBundle: false,
      isConsoleLead: false,
      confidence: 'medium',
      reasons: ['Matched Zelda NES search'],
      warnings: ['NES inferred from Zelda NES search; confirm in details', 'Inspect collector-priority thumbnail']
    }
  },
  detail: {
    id: 'visual-wrong-platform',
    title: 'Zelda collector game',
    description: 'Voir photo.',
    price: '30',
    currency: 'EUR',
    url: 'https://www.vinted.pt/items/visual-wrong-platform',
    photoUrls: ['https://img.example/zelda-3ds.jpg']
  }
};
const visualProvider = {
  name: 'fake-platform-correction-vision',
  async analyze() {
    return [{
      type: 'game',
      label: 'The Legend of Zelda: A Link Between Worlds (Nintendo 3DS)',
      confidence: 0.97,
      sourceImageIndex: 0,
      count: null,
      excluded: false,
      blocksAutomatedValuation: false,
      reproRisk: false,
      fakeRisk: false,
      packagingOnly: false
    }];
  }
};
const visual = await enrichVintedVisualRows([visualOriginal], {
  provider: visualProvider,
  state: { version: VINTED_VISUAL_STATE_VERSION, items: {} },
  maxListings: 1
});
assert.equal(visual.discoveries[0].platform, '3DS', 'high-confidence single-platform visual evidence corrects discovery platform');
assert.equal(visual.rows[0].visualPlatformCorrection?.platform, '3DS');
const projected = projectVintedVisualRowsToReview(visual.rows, [visualOriginal]);
assert.equal(projected[0].candidate.triage.platform, '3DS');
assert.equal(projected[0].candidate.triage.category, 'zelda-3ds');
assert.equal(projected[0].candidate.triage.label, 'Zelda 3DS');
assert.ok(!projected[0].candidate.triage.warnings.some((warning) => /inferred from .*search/i.test(warning)));

console.log('Vinted bounded review retention and platform-evidence regression tests passed.');
