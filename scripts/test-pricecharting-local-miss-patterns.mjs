import assert from 'node:assert/strict';

import {
  PRICECHARTING_LOCAL_MISS_PATTERNS as P,
  classifyPricechartingLocalMissPattern
} from './pricecharting-local-miss-patterns.mjs';

const suggestion = (title, score = 0.8) => [{ title, platform: '3DS', score }];

for (const queryTitle of [
  'Animal Crossing: Happy Home Designer (No Card)',
  'LEGO Jurassic World (No Figure)',
  'Lego Batman 2 (No Toy)',
  'Asterix & Obelix XXXL (Sem DLC)'
]) {
  assert.equal(classifyPricechartingLocalMissPattern({
    queryTitle,
    suggestions: suggestion(queryTitle.replace(/\s*\([^)]*\)\s*$/, ''), 0.833)
  }).pattern, P.CONDITION_OR_COMPLETENESS_QUALIFIER);
}

assert.equal(classifyPricechartingLocalMissPattern({
  queryTitle: 'Game [Limited Edition]',
  suggestions: suggestion('Game', 0.9)
}).pattern, P.EDITION_SIGNAL_MISMATCH);

assert.equal(classifyPricechartingLocalMissPattern({
  queryTitle: 'Game 2',
  suggestions: suggestion('Game 3', 0.8)
}).pattern, P.NUMBER_OR_VERSION_MISMATCH);

assert.equal(classifyPricechartingLocalMissPattern({
  queryTitle: 'Big Hero 6',
  suggestions: suggestion('Big Hero 6 Battle In The Bay', 0.571)
}).pattern, P.QUERY_IS_SUBSET_OF_CANDIDATE);

assert.equal(classifyPricechartingLocalMissPattern({
  queryTitle: "Disney Frozen Olaf's Quest",
  suggestions: suggestion("Frozen Olaf's Quest", 0.857)
}).pattern, P.QUERY_IS_SUPERSET_OF_CANDIDATE);

assert.equal(classifyPricechartingLocalMissPattern({
  queryTitle: 'Ben 10 Galatic Racing',
  suggestions: suggestion('Ben 10 Galactic Racing', 0.75)
}).pattern, P.SINGLE_TOKEN_TYPO_LIKE);

assert.equal(classifyPricechartingLocalMissPattern({
  queryTitle: 'Castlevania Lords Of Shadow',
  suggestions: suggestion('Castlevania Lords of Shadow Mirror of Fate', 0.75)
}).pattern, P.QUERY_IS_SUBSET_OF_CANDIDATE);

const none = classifyPricechartingLocalMissPattern({ queryTitle: 'Unknown Game', suggestions: [] });
assert.equal(none.pattern, P.NO_NEARBY_CANDIDATE);
assert.equal(none.bestSuggestionScoreBand, 'NONE');

const other = classifyPricechartingLocalMissPattern({
  queryTitle: 'Alpha Racing Extreme',
  suggestions: suggestion('Alpha Rally Ultimate', 0.62)
});
assert.equal(other.pattern, P.OTHER_NEAR_MATCH);
assert.equal(other.bestSuggestionScoreBand, '0.60-0.69');
assert.equal(other.bestSuggestionScore, 0.62);

console.log('PriceCharting local miss pattern telemetry tests passed.');
