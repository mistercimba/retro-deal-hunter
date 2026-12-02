import assert from 'node:assert/strict';
import { sanitizeVintedReviewPayload } from './semantic-review-input.mjs';
import { enrichVintedVisualRows, selectVintedVisualRows } from './vinted-visual-evidence.mjs';
import {
  buildVintedVisualInput,
  candidateVisualBoost,
  projectVintedVisualRowsToReview
} from './vinted-visual-input.mjs';

const detailBacked = {
  candidate: {
    id: 'detail-gc',
    title: 'F-Zero GX GameCube',
    price: '30',
    currency: 'EUR',
    triage: { platform: 'GameCube', category: 'gamecube', score: 120, warnings: [] }
  },
  detail: {
    id: 'detail-gc',
    title: 'F-Zero GX GameCube',
    description: 'Completo.',
    price: '30',
    currency: 'EUR',
    photoUrls: ['https://img.example/fzero.jpg']
  }
};

const freshDuplicate = {
  id: 'detail-gc',
  title: 'Wrong duplicate title',
  price: '5',
  currency: 'EUR',
  photoUrl: 'https://img.example/duplicate.jpg',
  triage: { platform: 'GameCube', category: 'gamecube', score: 5, warnings: [] }
};

const freshZelda = {
  id: 'fresh-zelda',
  title: 'Zelda 2',
  price: '45',
  currency: 'EUR',
  photoUrl: 'https://img.example/zelda.jpg',
  url: 'https://www.vinted.pt/items/fresh-zelda',
  triage: {
    platform: 'NES',
    category: 'zelda-nes',
    label: 'Zelda NES',
    score: 170,
    warnings: ['NES inferred from Zelda NES search; confirm in details']
  }
};

const freshPs2Bundle = {
  id: 'fresh-ps2-bundle',
  title: 'Lote 12 jogos PS2',
  price: '25',
  currency: 'EUR',
  photoUrl: 'https://img.example/ps2-lot.jpg',
  triage: { platform: 'PS2', category: 'bundle', score: 140, isBundle: true, warnings: [] }
};

const unrelated3ds = {
  id: 'fresh-3ds',
  title: 'Mario Sports Superstars 3DS',
  price: '15',
  currency: 'EUR',
  photoUrl: 'https://img.example/3ds.jpg',
  triage: { platform: '3DS', category: '3ds', score: 90, warnings: [] }
};

assert.ok(candidateVisualBoost(freshZelda) > candidateVisualBoost(freshPs2Bundle), 'Zelda NES stays ahead of non-Zelda PS2 bundles.');
assert.ok(candidateVisualBoost(freshPs2Bundle) > candidateVisualBoost(detailBacked.candidate), 'High-upside bundles beat ordinary GameCube singles.');

const input = buildVintedVisualInput(
  [detailBacked],
  [freshDuplicate, freshZelda, freshPs2Bundle, unrelated3ds]
);
assert.equal(input.detailBackedInputCount, 1);
assert.equal(input.freshCandidateInputCount, 2, 'Only collector-priority fresh thumbnails enter the visual fast lane.');
assert.equal(input.visualInputCount, 3);
assert.equal(input.rows.filter((row) => row?.candidate?.id === 'detail-gc').length, 1, 'Detail-backed row wins over a fresh duplicate.');
assert.equal(input.rows.find((row) => row?.candidate?.id === 'detail-gc')?.candidate?.title, 'F-Zero GX GameCube');
assert.ok(Number(input.rows[0].candidate.triage.score) > 120, 'Visual-only priority boost is applied to the transient input.');

const selected = selectVintedVisualRows(input.rows, { version: 2, items: {} }, 1);
assert.equal(selected.selected.length, 1);
assert.equal(selected.selected[0].id, 'fresh-zelda', 'Fresh Zelda thumbnail gets the first Gemini slot.');

const protectedRow = (id, { category, platform = null, isBundle = false, score = 100 }) => ({
  candidate: {
    id,
    title: id,
    price: '20',
    currency: 'EUR',
    triage: {
      category,
      platform,
      isBundle,
      score,
      warnings: ['Inspect collector-priority thumbnail']
    }
  },
  detail: {
    id,
    title: id,
    description: '',
    price: '20',
    currency: 'EUR',
    photoUrls: [`https://img.example/${id}.jpg`]
  }
});

const protectedSelection = selectVintedVisualRows([
  protectedRow('zelda-nes-1', { category: 'zelda-nes', platform: 'NES', score: 900_000 }),
  protectedRow('zelda-nes-2', { category: 'zelda-nes', platform: 'NES', score: 800_000 }),
  protectedRow('zelda-other', { category: 'zelda-gamecube', platform: 'GameCube', score: 100 }),
  protectedRow('gamecube', { category: 'gamecube', platform: 'GameCube', score: 90 }),
  protectedRow('ps2', { category: 'ps2', platform: 'PS2', score: 80 }),
  protectedRow('bundle', { category: 'bundle', isBundle: true, score: 70 })
], { version: 2, items: {} }, 5);
assert.deepEqual(
  protectedSelection.selected.map((entry) => entry.bucket),
  ['zelda-nes', 'zelda-other', 'gamecube', 'ps1-ps2', 'bundle'],
  'Protected category slots survive even when a second Zelda NES row has a much larger generic score.'
);
assert.equal(protectedSelection.selectedByBucket['zelda-nes'], 1);
assert.equal(protectedSelection.deferredByBucket['zelda-nes'], 1);
assert.equal(protectedSelection.deferredByBudget, 1);

let calls = 0;
const visual = await enrichVintedVisualRows(input.rows, {
  provider: {
    name: 'fake-vinted-thumbnail-provider',
    async analyze() {
      calls += 1;
      return [{
        type: 'game',
        label: 'Zelda II: The Adventure of Link',
        platform: 'NES',
        confidence: 0.98,
        sourceImageIndex: 0,
        count: 1,
        excluded: false,
        blocksAutomatedValuation: false,
        reproRisk: false,
        fakeRisk: false,
        packagingOnly: false
      }];
    }
  },
  state: { version: 2, items: {} },
  maxListings: 1,
  maxImages: 1
});
assert.equal(calls, 1);
assert.equal(visual.meta.completedCount, 1);
assert.equal(visual.discoveries.length, 1);
assert.equal(visual.discoveries[0].listingId, 'fresh-zelda');
assert.equal(visual.discoveries[0].components[0].label, 'Zelda II: The Adventure of Link');

const projected = projectVintedVisualRowsToReview(visual.rows, [detailBacked]);
assert.equal(projected.length, 2, 'A safe completed fresh-thumbnail discovery is promoted into the same review generation.');
assert.equal(projected.filter((row) => row?.candidate?.id === 'detail-gc').length, 1, 'Existing detail-backed rows remain deduplicated.');
const promotedZelda = projected.find((row) => row?.candidate?.id === 'fresh-zelda');
assert.ok(promotedZelda, 'Visual-only Zelda reaches the review payload without a Vinted detail request.');
assert.equal(promotedZelda.candidate.triage.score, 170, 'Transient visual priority boosts never leak into the review payload.');
assert.ok(!promotedZelda.candidate.triage.warnings.includes('Inspect collector-priority thumbnail'));
assert.equal(promotedZelda.listingEvidence.visualEvidenceStatus, 'completed');
assert.equal(sanitizeVintedReviewPayload({ items: projected }).payload.items.length, 2, 'Safe promoted discovery survives the semantic valuation guard.');

const gameFinding = (label) => ({
  type: 'game',
  label,
  platform: 'GameCube',
  confidence: 0.97,
  sourceImageIndex: 0,
  count: 1,
  excluded: false,
  blocksAutomatedValuation: false,
  reproRisk: false,
  fakeRisk: false,
  packagingOnly: false
});
const freshGcBundleVisual = {
  candidate: {
    id: 'fresh-gc-bundle',
    title: 'Lot GameCube PAL',
    price: '80',
    currency: 'EUR',
    url: 'https://www.vinted.pt/items/fresh-gc-bundle',
    triage: { platform: 'GameCube', category: 'bundle', score: 140, isBundle: true, warnings: [] }
  },
  visualInputSource: 'fresh-thumbnail',
  listingEvidence: {
    visualEvidenceStatus: 'completed',
    visualEvidence: [gameFinding('F-Zero GX'), gameFinding('Mario Kart: Double Dash!!')]
  },
  visualBundleParse: {
    components: [
      { title: 'F-Zero GX', platform: 'GameCube', quantity: 1, completeness: 'Unknown', mediaCondition: 'unknown', condition: 'Unknown' },
      { title: 'Mario Kart: Double Dash!!', platform: 'GameCube', quantity: 1, completeness: 'Unknown', mediaCondition: 'unknown', condition: 'Unknown' }
    ],
    parsedComponentCount: 2,
    truncated: false,
    saleMode: 'whole-lot',
    confidence: 'high',
    format: 'visual-evidence',
    warnings: [],
    marketplace: 'vinted',
    effectiveListingPrice: 80,
    evidence: { positive: { quantitySignalsConflict: false, componentListMatchesTitle: true }, negative: [] }
  },
  skipAutomatedValuation: false,
  visualPlatformCorrection: { platform: 'GameCube', category: 'gamecube', label: 'GameCube', source: 'visual' }
};
const fakeVisualOnly = {
  candidate: {
    id: 'fresh-fake',
    title: 'Zelda 7 in 1 GBA',
    price: '20',
    currency: 'EUR',
    triage: { platform: 'GBA', category: 'zelda-gba', score: 160, warnings: [] }
  },
  visualInputSource: 'fresh-thumbnail',
  listingEvidence: {
    visualEvidenceStatus: 'completed',
    visualEvidence: [{ type: 'fake-risk', label: 'Unofficial multicart', confidence: 0.99, sourceImageIndex: 0 }]
  },
  visualBundleParse: null,
  skipAutomatedValuation: true,
  visualPlatformCorrection: null
};

const promotedVisualOnly = projectVintedVisualRowsToReview([freshGcBundleVisual, fakeVisualOnly], []);
assert.equal(promotedVisualOnly.length, 2, 'Completed visual discoveries remain visible in review even when one is blocked.');
const sanitizedVisualOnly = sanitizeVintedReviewPayload({ items: promotedVisualOnly });
assert.equal(sanitizedVisualOnly.meta.valuationFilteredCount, 1, 'Blocked fake/repro discovery is excluded before automated valuation.');
assert.equal(sanitizedVisualOnly.payload.items.length, 1);
assert.equal(sanitizedVisualOnly.payload.items[0].candidate.id, 'fresh-gc-bundle');
assert.equal(sanitizedVisualOnly.payload.items[0].detail.visualBundleDerived, true, 'Safe visual-only GameCube bundle reaches the existing valuation representation.');
assert.match(sanitizedVisualOnly.payload.items[0].detail.description, /F-Zero GX/);
assert.match(sanitizedVisualOnly.payload.items[0].detail.description, /Mario Kart: Double Dash/);

console.log('Vinted fresh-thumbnail visual fast-lane tests passed.');
