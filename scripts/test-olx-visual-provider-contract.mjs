import assert from 'node:assert/strict';
import {
  analyzeOlxListingPhotos,
  createOlxListingEvidence,
  OLX_EVIDENCE_SCHEMA_VERSION
} from './olx-listing-evidence.mjs';
import { refreshCachedOlxVisualEvidence } from './search-olx.mjs';

const evidence = createOlxListingEvidence({
  title: 'GameCube + jogos',
  price: 50,
  description: 'Material das fotos',
  images: ['https://img.olx.pt/a.jpg']
});

const malformed = await analyzeOlxListingPhotos(evidence, {
  analyze: async () => ({ findings: [] })
});
assert.equal(malformed.visualEvidenceStatus, 'failed', 'non-array provider payload fails closed');
assert.match(malformed.visualEvidenceError, /must return an array/i);
assert.deepEqual(malformed.visualEvidence, [], 'malformed provider payload cannot create valuation findings');

const cached = {
  detailSchemaVersion: OLX_EVIDENCE_SCHEMA_VERSION,
  fetchedAt: new Date().toISOString(),
  images: evidence.images,
  listingEvidence: malformed
};
let retryCalls = 0;
const retried = await refreshCachedOlxVisualEvidence(cached, {
  analyze: async () => {
    retryCalls += 1;
    return [{ type: 'game', label: 'Luigi Mansion', confidence: 0.96, sourceImageIndex: 0 }];
  }
});
assert.equal(retryCalls, 1, 'malformed provider failure is retried from the fresh cached gallery');
assert.equal(retried.listingEvidence.visualEvidenceStatus, 'completed');
assert.equal(retried.listingEvidence.visualEvidence[0].label, 'Luigi Mansion');

console.log('OLX visual provider contract tests passed.');
