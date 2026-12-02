import assert from 'node:assert/strict';
import { olxRegionPreferenceRejectReason, unsupportedOlxRegionEvidence } from './olx-region-preference.mjs';
import { qualityRejectReason } from './olx-quality-filter.mjs';
import { olxFreshCardEvidence } from './publish-fresh-listings.mjs';

const highPriority = [{ label: 'GameCube', query: 'GameCube', priority: 999 }];

const productionJapanese = {
  id: 'IDIQ5PE',
  title: 'Jogos GameCube Japoneses',
  price: 60,
  currency: 'EUR',
  platform: 'GameCube',
  dealType: 'Bundle',
  matches: highPriority,
  searchMatches: highPriority
};

assert.deepEqual(unsupportedOlxRegionEvidence(productionJapanese)?.region, 'Japanese');
assert.match(qualityRejectReason(productionJapanese), /Non-PAL Japanese region/);
assert.deepEqual(olxFreshCardEvidence(productionJapanese), {
  accepted: false,
  reason: 'quality:Non-PAL Japanese region is outside the default PAL/European hunting profile'
}, 'high GameCube priority must not override the Japanese-region preference filter');

const usTitle = {
  title: 'Super Mario Sunshine GameCube NTSC-U version',
  platform: 'GameCube',
  dealType: 'Single'
};
assert.deepEqual(unsupportedOlxRegionEvidence(usTitle)?.region, 'US');
assert.match(qualityRejectReason(usTitle), /Non-PAL US region/);

const usDescription = {
  title: 'Super Mario Sunshine GameCube',
  description: 'Jogo original. Versão americana / NTSC-U.',
  platform: 'GameCube',
  dealType: 'Single'
};
assert.deepEqual(unsupportedOlxRegionEvidence(usDescription)?.source, 'description');
assert.match(qualityRejectReason(usDescription), /Non-PAL US region/);

const structuredUs = {
  title: 'Super Mario Sunshine GameCube',
  region: 'USA',
  platform: 'GameCube',
  dealType: 'Single'
};
assert.deepEqual(unsupportedOlxRegionEvidence(structuredUs), {
  region: 'US', source: 'structured-region', value: 'usa'
});

const palControl = {
  title: 'Jogos GameCube PAL Europeus',
  region: 'PAL',
  price: 60,
  platform: 'GameCube',
  dealType: 'Bundle',
  matches: highPriority,
  searchMatches: highPriority
};
assert.equal(olxRegionPreferenceRejectReason(palControl), null);
assert.equal(olxFreshCardEvidence(palControl).accepted, true, 'PAL/European GameCube listings remain eligible');

const daytonaPal = {
  title: 'Daytona USA Dreamcast PAL',
  region: 'PAL',
  platform: 'Dreamcast',
  dealType: 'Single'
};
assert.equal(olxRegionPreferenceRejectReason(daytonaPal), null, 'USA inside a game title is not itself US-region evidence');

const lastOfUsControl = {
  title: 'The Last of Us PS3',
  description: 'PAL version',
  region: 'PAL'
};
assert.equal(olxRegionPreferenceRejectReason(lastOfUsControl), null, 'the word “us” in a title is not a region signal');

console.log('OLX PAL/European region preference regressions passed.');
