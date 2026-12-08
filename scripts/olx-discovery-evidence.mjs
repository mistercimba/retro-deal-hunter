import {
  normalizeOlxText,
  qualityRejectReason,
  trueBundleSignal,
  UNSUPPORTED_TITLE_PLATFORM
} from './olx-quality-filter.mjs';
import { inferOlxTargetFromNormalizedText, OLX_STRATEGIC_DISCOVERY } from './targets/index.mjs';

export const STRATEGIC_DISCOVERY_QUALIFICATION_VERSION = 1;
export const QUERY_STOP_WORDS = new Set([
  'a', 'as', 'de', 'do', 'da', 'e', 'for',
  'jogo', 'jogos', 'game', 'games', 'console', 'consola', 'nintendo'
]);

const BUNDLE_INTENT = /\b(lote|lot|pack|bundle|cole[cç][aã]o|collection|conjunto)\b/i;
const CONSOLE_INTENT = /\b(console|consola)\b/i;
const GAME_INTENT = /\b(jogo|jogos|game|games)\b/i;
const CONSOLE_TITLE = /\b(console|consola)\b/i;
const GAME_TITLE = /\b(jogo|jogos|jeu|jeux|cartuchos?|cartridges?|discos?|discs?|cd|dvd)\b|\bgames?\b(?!\s+(?:boy|cube)\b)/i;
// This is deliberately stricter than terminal rejection: mixed modern-platform
// cards stay in normal Tier 2, but cannot consume a verified strategic lane.
const EXPLICIT_INCOMPATIBLE_PLATFORM = /\b(?:pc|windows|steam)\b/i;

// Text identity comes from the target registry (#19).
export function inferOlxTargetFromText(value) {
  return inferOlxTargetFromNormalizedText(normalizeOlxText(value));
}

export function queryTerms(value) {
  return (normalizeOlxText(value).match(/[a-z0-9]+/g) ?? [])
    .filter((term) => term.length > 1 && !QUERY_STOP_WORDS.has(term));
}

export function queryTermOverlap(query, title) {
  const titleTerms = new Set((normalizeOlxText(title).match(/[a-z0-9]+/g) ?? []));
  return [...new Set(queryTerms(query).filter((term) => titleTerms.has(term)))];
}

function queryIntent(query) {
  const text = normalizeOlxText(query);
  return {
    bundle: BUNDLE_INTENT.test(text),
    console: CONSOLE_INTENT.test(text),
    game: GAME_INTENT.test(text)
  };
}

function hasExplicitIncompatiblePlatform(title) {
  return UNSUPPORTED_TITLE_PLATFORM.test(title) || EXPLICIT_INCOMPATIBLE_PLATFORM.test(title);
}

/**
 * Conservative pre-detail discovery evidence. Query provenance may prioritize a
 * card only after its own title proves the same concrete target and query intent.
 */
export function verifiedStrategicDiscoveryEvidence(entry, {
  minimumPriority = 120,
  minimumScore = 40,
  score,
  tier
} = {}) {
  if (tier !== 2 || !Number.isFinite(score) || score < minimumScore) return null;
  const title = normalizeOlxText(entry?.title);
  if (!title || hasExplicitIncompatiblePlatform(title)) return null;
  const titleTarget = inferOlxTargetFromText(title);
  if (!titleTarget) return null;

  for (const match of Array.isArray(entry?.searchMatches) ? entry.searchMatches : []) {
    const priority = Number(match?.priority) || 0;
    if (priority < minimumPriority) continue;
    const queryTarget = inferOlxTargetFromText(match?.query);
    if (!queryTarget || queryTarget !== titleTarget) continue;

    const intent = queryIntent(match.query);
    const targetRule = OLX_STRATEGIC_DISCOVERY.get(titleTarget);
    if (intent.bundle && !trueBundleSignal({ title }) && !targetRule?.skipsBundleIntentCheck) continue;
    if (targetRule?.titleQualifies && !targetRule.titleQualifies(title)) continue;
    if (intent.console && !CONSOLE_TITLE.test(title)) continue;
    if (intent.game && !GAME_TITLE.test(title)) continue;
    if (qualityRejectReason({ ...entry, title, platform: titleTarget,
      dealType: intent.console ? 'Console lead' : (intent.bundle ? 'Bundle' : entry?.dealType) })) continue;

    return {
      label: match?.label || 'Other',
      priority,
      query: match.query,
      target: titleTarget
    };
  }
  return null;
}
