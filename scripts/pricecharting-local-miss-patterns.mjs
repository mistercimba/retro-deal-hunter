import { editionFlags, normalizeTitle } from './pricecharting.mjs';

export const PRICECHARTING_LOCAL_MISS_PATTERNS = Object.freeze({
  NO_NEARBY_CANDIDATE: 'NO_NEARBY_CANDIDATE',
  CONDITION_OR_COMPLETENESS_QUALIFIER: 'CONDITION_OR_COMPLETENESS_QUALIFIER',
  EDITION_SIGNAL_MISMATCH: 'EDITION_SIGNAL_MISMATCH',
  NUMBER_OR_VERSION_MISMATCH: 'NUMBER_OR_VERSION_MISMATCH',
  QUERY_IS_SUBSET_OF_CANDIDATE: 'QUERY_IS_SUBSET_OF_CANDIDATE',
  QUERY_IS_SUPERSET_OF_CANDIDATE: 'QUERY_IS_SUPERSET_OF_CANDIDATE',
  SINGLE_TOKEN_TYPO_LIKE: 'SINGLE_TOKEN_TYPO_LIKE',
  OTHER_NEAR_MATCH: 'OTHER_NEAR_MATCH'
});

const RELATION_STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'of', 'de', 'da', 'do', 'dos', 'das', 'para', 'e', 'o', 'os', 'as', 'um', 'uma'
]);
const VERSION_TOKENS = new Set(['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']);
const CONDITION_PATTERNS = [
  /\bno\s+card\b/i,
  /\bno\s+figure\b/i,
  /\bno\s+toy\b/i,
  /\bsem\s+manual\b/i,
  /\bsem\s+caixa\b/i,
  /\bsem\s+dlc\b/i,
  /\bno\s+dlc\b/i,
  /\bsolo\s+juego\b/i,
  /\bjuego\s+solo\b/i,
  /\b(?:disc|disk|game|cart|cartridge)\s+only\b/i,
  /\bno\s+gun\b/i,
  /\bsem\s+pistola\b/i,
  /\bwithout\s+gun\b/i,
  /\bno\s+manual\b/i,
  /\bno\s+box\b/i,
  /\bno\s+case\b/i,
  /\bwithout\s+(?:manual|box|case|card|dlc)\b/i
];

function relationTokens(value) {
  return normalizeTitle(value)
    .split(' ')
    .filter((token) => token && !RELATION_STOPWORDS.has(token));
}

function sameSet(left, right) {
  if (left.size !== right.size) return false;
  for (const item of left) if (!right.has(item)) return false;
  return true;
}

function strictSubset(left, right) {
  if (!left.size || left.size >= right.size) return false;
  for (const item of left) if (!right.has(item)) return false;
  return true;
}

function editDistance(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    let previousDiagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const previousRow = row[j];
      const substitution = previousDiagonal + (left[i - 1] === right[j - 1] ? 0 : 1);
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, substitution);
      previousDiagonal = previousRow;
    }
  }
  return row[right.length];
}

function singleTokenTypoLike(queryTitle, candidateTitle) {
  const query = relationTokens(queryTitle);
  const candidate = relationTokens(candidateTitle);
  if (query.length !== candidate.length || query.length < 2) return false;
  const differences = [];
  for (let index = 0; index < query.length; index += 1) {
    if (query[index] !== candidate[index]) differences.push([query[index], candidate[index]]);
  }
  if (differences.length !== 1) return false;
  const [left, right] = differences[0];
  if (left.length < 3 || right.length < 3) return false;
  const distance = editDistance(left, right);
  return distance > 0 && distance <= 2 && distance / Math.max(left.length, right.length) <= 0.34;
}

function versionTokens(value) {
  return new Set(relationTokens(value).filter((token) => /^\d+[a-z]?$/.test(token) || VERSION_TOKENS.has(token)));
}

function editionSignalMismatch(queryTitle, candidateTitle) {
  const query = editionFlags(queryTitle);
  const candidate = editionFlags(candidateTitle);
  return Object.keys(query).some((key) => Boolean(query[key]) !== Boolean(candidate[key]));
}

function scoreBand(score) {
  if (!Number.isFinite(Number(score))) return 'NONE';
  const value = Number(score);
  if (value >= 0.90) return '0.90-1.00';
  if (value >= 0.80) return '0.80-0.89';
  if (value >= 0.70) return '0.70-0.79';
  if (value >= 0.60) return '0.60-0.69';
  return '0.45-0.59';
}

export function classifyPricechartingLocalMissPattern({ queryTitle, suggestions = [] } = {}) {
  const best = Array.isArray(suggestions) && suggestions.length ? suggestions[0] : null;
  if (!best?.title) {
    return Object.freeze({
      pattern: PRICECHARTING_LOCAL_MISS_PATTERNS.NO_NEARBY_CANDIDATE,
      bestSuggestionTitle: null,
      bestSuggestionScore: null,
      bestSuggestionScoreBand: 'NONE'
    });
  }

  const query = String(queryTitle ?? '');
  const candidate = String(best.title ?? '');
  let pattern = PRICECHARTING_LOCAL_MISS_PATTERNS.OTHER_NEAR_MATCH;

  if (CONDITION_PATTERNS.some((regex) => regex.test(query))) {
    pattern = PRICECHARTING_LOCAL_MISS_PATTERNS.CONDITION_OR_COMPLETENESS_QUALIFIER;
  } else if (editionSignalMismatch(query, candidate)) {
    pattern = PRICECHARTING_LOCAL_MISS_PATTERNS.EDITION_SIGNAL_MISMATCH;
  } else {
    const queryVersions = versionTokens(query);
    const candidateVersions = versionTokens(candidate);
    if ((queryVersions.size || candidateVersions.size) && !sameSet(queryVersions, candidateVersions)) {
      pattern = PRICECHARTING_LOCAL_MISS_PATTERNS.NUMBER_OR_VERSION_MISMATCH;
    } else {
      const querySet = new Set(relationTokens(query));
      const candidateSet = new Set(relationTokens(candidate));
      if (strictSubset(querySet, candidateSet)) {
        pattern = PRICECHARTING_LOCAL_MISS_PATTERNS.QUERY_IS_SUBSET_OF_CANDIDATE;
      } else if (strictSubset(candidateSet, querySet)) {
        pattern = PRICECHARTING_LOCAL_MISS_PATTERNS.QUERY_IS_SUPERSET_OF_CANDIDATE;
      } else if (singleTokenTypoLike(query, candidate)) {
        pattern = PRICECHARTING_LOCAL_MISS_PATTERNS.SINGLE_TOKEN_TYPO_LIKE;
      }
    }
  }

  return Object.freeze({
    pattern,
    bestSuggestionTitle: candidate,
    bestSuggestionScore: Number.isFinite(Number(best.score)) ? Number(best.score) : null,
    bestSuggestionScoreBand: scoreBand(best.score)
  });
}
