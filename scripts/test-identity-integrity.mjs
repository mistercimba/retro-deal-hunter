import assert from 'node:assert/strict';

import {
  createOlxListingEvidence,
  hasBlockingOlxEvidenceConflict,
  withOlxVisualEvidence
} from './olx-listing-evidence.mjs';
import { canonicalValuationTargets } from './marketplace-valuation-targets.mjs';

const image = 'https://img.olx.pt/identity.jpg';

const advertisedDragonBall = createOlxListingEvidence({
  title: 'Dragon Ball Z Budokai Nintendo GameCube',
  platform: 'GameCube',
  price: 20,
  images: [image]
});
const wrongPhoto = withOlxVisualEvidence(advertisedDragonBall, [{
  type: 'game',
  label: 'Dead Island Riptide',
  platform: 'Xbox 360',
  edition: null,
  region: 'PAL',
  confidence: 0.98,
  sourceImageIndex: 0,
  excluded: false
}]);
assert.equal(wrongPhoto.advertisedPlatform, 'GameCube');
assert.equal(wrongPhoto.visualTitle, 'Dead Island Riptide');
assert.equal(wrongPhoto.visualPlatform, 'Xbox 360');
assert.equal(wrongPhoto.visualRegion, 'PAL');
assert.equal(wrongPhoto.identityStatus, 'mismatch');
assert.ok(wrongPhoto.identityReasons.some((reason) => reason.type === 'title-mismatch'));
assert.ok(wrongPhoto.identityReasons.some((reason) => reason.type === 'platform-mismatch'));
assert.ok(wrongPhoto.conflicts.some((conflict) => conflict.code === 'METADATA_MISMATCH'));
assert.equal(hasBlockingOlxEvidenceConflict(wrongPhoto), true);
assert.deepEqual(canonicalValuationTargets({
  source: 'olx',
  title: advertisedDragonBall.advertisedTitle,
  platform: 'GameCube',
  isBundle: false,
  listingEvidence: wrongPhoto,
  sourceTriage: { dealType: 'Single' }
}), [], 'metadata mismatch must block CeX/PriceCharting valuation targets');

const correctPhoto = withOlxVisualEvidence(advertisedDragonBall, [{
  type: 'game',
  label: 'Dragon Ball Z Budokai',
  platform: 'Nintendo GameCube',
  confidence: 0.97,
  sourceImageIndex: 0,
  excluded: false
}]);
assert.equal(correctPhoto.identityStatus, 'confirmed');
assert.equal(hasBlockingOlxEvidenceConflict(correctPhoto), false);
assert.equal(canonicalValuationTargets({
  source: 'olx',
  title: advertisedDragonBall.advertisedTitle,
  platform: 'GameCube',
  isBundle: false,
  listingEvidence: correctPhoto,
  sourceTriage: { dealType: 'Single' }
}).length, 1);

const lowConfidence = withOlxVisualEvidence(advertisedDragonBall, [{
  type: 'game',
  label: 'Dead Island Riptide',
  platform: 'Xbox 360',
  confidence: 0.7,
  sourceImageIndex: 0,
  excluded: false
}]);
assert.equal(lowConfidence.identityStatus, 'unresolved', 'weak vision cannot create a hard mismatch');
assert.equal(hasBlockingOlxEvidenceConflict(lowConfidence), false);

const genericListing = withOlxVisualEvidence(createOlxListingEvidence({
  title: 'Jogo Nintendo GameCube',
  platform: 'GameCube',
  price: 10,
  images: [image]
}), [{
  type: 'game',
  label: 'Luigi Mansion',
  platform: 'GameCube',
  confidence: 0.96,
  sourceImageIndex: 0,
  excluded: false
}]);
assert.notEqual(genericListing.identityStatus, 'mismatch', 'generic seller wording must not cause a false title mismatch');

const bundle = withOlxVisualEvidence(createOlxListingEvidence({
  title: 'Lote 2 jogos GameCube',
  platform: 'GameCube',
  description: 'Mario Sunshine e Luigi Mansion',
  price: 30,
  images: [image]
}), [
  { type: 'game', label: 'Super Mario Sunshine', platform: 'GameCube', confidence: 0.96, sourceImageIndex: 0, excluded: false },
  { type: 'game', label: 'Luigi Mansion', platform: 'GameCube', confidence: 0.95, sourceImageIndex: 0, excluded: false }
]);
assert.equal(bundle.identityStatus, 'unresolved', 'multi-item bundles are reconciled component-by-component, not forced through a single identity');
assert.equal(hasBlockingOlxEvidenceConflict(bundle), false);

console.log('Marketplace identity integrity regression tests passed.');
