import {
  normalizeOlxText,
  qualityRejectReason,
  trueBundleSignal,
  UNSUPPORTED_TITLE_PLATFORM
} from './olx-quality-filter.mjs';

export const STRATEGIC_DISCOVERY_QUALIFICATION_VERSION = 1;
export const QUERY_STOP_WORDS = new Set([
  'a', 'as', 'de', 'do', 'da', 'e', 'for',
  'jogo', 'jogos', 'game', 'games', 'console', 'consola', 'nintendo'
]);

const MAGIC_PATTERN = /\b(magic(?:\s*:\s*the gathering|\s+the gathering)?|mtg)\b/i;
const MAGIC_STRONG_BULK_PATTERN = /\b(lote|lot|bulk|caixa|box|binder|pasta|centenas|hundreds|milhares|thousands)\b/i;
const MAGIC_COLLECTION_PATTERN = /\b(cole[cç][aã]o|collection|colecci[oó]n)\b/i;
const MAGIC_CARDS_PLURAL_PATTERN = /\b(cartas|cards|cartes)\b/i;
const BUNDLE_INTENT = /\b(lote|lot|pack|bundle|cole[cç][aã]o|collection|conjunto)\b/i;
const CONSOLE_INTENT = /\b(console|consola)\b/i;
const GAME_INTENT = /\b(jogo|jogos|game|games)\b/i;
const CONSOLE_TITLE = /\b(console|consola)\b/i;
const GAME_TITLE = /\b(jogo|jogos|jeu|jeux|cartuchos?|cartridges?|discos?|discs?|cd|dvd)\b|\bgames?\b(?!\s+(?:boy|cube)\b)/i;
// This is deliberately stricter than terminal rejection: mixed modern-platform
// cards stay in normal Tier 2, but cannot consume a verified strategic lane.
const EXPLICIT_INCOMPATIBLE_PLATFORM = /\b(?:pc|windows|steam)\b/i;
const MAGIC_STORAGE_TITLE = /\b(?:deck\s*box|deckbox|caixa\s+(?:para\s+)?(?:baralho|deck)|caixa\W*(?:protetora|showcase)|sleeves?|capas?\s+(?:de\s+)?protecao|storage|guardar|espaco\s+para\s+(?:dados|cartas))\b/i;
const MAGIC_SUBSTANTIAL_BULK = /\b(?:bulk|centenas|hundreds|milhares|thousands)\b|\b(?:[5-9]\d|[1-9]\d{2,})\s*(?:cartas|cards|cartes)\b|\b(?:lote|lot|colecao|collection|coleccion)\b.{0,48}\b(?:cartas|cards|cartes|magic|mtg)\b|\b(?:cartas|cards|cartes)\b.{0,48}\b(?:lote|lot|colecao|collection|coleccion)\b/i;

export function isMagicBulkText(text) {
  if (!MAGIC_PATTERN.test(text)) return false;
  if (MAGIC_STRONG_BULK_PATTERN.test(text)) return true;
  return MAGIC_COLLECTION_PATTERN.test(text) && MAGIC_CARDS_PLURAL_PATTERN.test(text);
}

export function inferOlxTargetFromText(value) {
  const text = normalizeOlxText(value);
  if (/\bzelda\b/.test(text) && /(\bnes\b|nintendo entertainment system)/.test(text)) return 'Zelda NES';
  if (isMagicBulkText(text)) return 'Magic Bulk';
  if (/game\s*boy\s*advance\s*sp|gameboy\s*advance\s*sp|\bgba\s*sp\b/.test(text)) return 'GBA SP';
  if (/game\s*cube|gamecube|\bngc\b/.test(text)) return 'GameCube';
  if (/playstation\s*(?:1|one)|\bps1\b|\bpsx\b/.test(text)) return 'PS1';
  if (/playstation\s*2|\bps2\b/.test(text)) return 'PS2';
  if (/\bsnes\b|super nintendo/.test(text)) return 'SNES';
  if (/nintendo\s*64|\bn64\b/.test(text)) return 'N64';
  if (/game\s*boy\s*advance|gameboy\s*advance|\bgba\b/.test(text)) return 'GBA';
  if (/game\s*boy\s*colou?r|gameboy\s*colou?r|\bgbc\b/.test(text)) return 'GBC';
  if (/game\s*boy|gameboy/.test(text)) return 'Game Boy';
  if (/wii\s*u/.test(text)) return 'Wii U';
  if (/\b3ds\b/.test(text)) return '3DS';
  if (/\b(?:nintendo\s*)?ds\b/.test(text)) return 'DS';
  if (/\bwii\b/.test(text)) return 'Wii';
  if (/nintendo\s*switch|\bswitch\b/.test(text)) return 'Switch';
  if (/\bnes\b|nintendo entertainment system/.test(text)) return 'NES';
  if (/\bmega\s*drive\b|\bgenesis\b/.test(text)) return 'Mega Drive';
  if (/\bmaster\s*system\b/.test(text)) return 'Master System';
  if (/\bmega[\s-]*cd\b|\bsega\s*cd\b/.test(text)) return 'Mega-CD';
  if (/\bsega\s*saturn\b/.test(text)) return 'Saturn';
  if (/\bdreamcast\b/.test(text)) return 'Dreamcast';
  if (/\bzelda\b/.test(text)) return 'Zelda';
  return null;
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
    if (intent.bundle && !trueBundleSignal({ title }) && titleTarget !== 'Magic Bulk') continue;
    if (titleTarget === 'Magic Bulk' && (!MAGIC_SUBSTANTIAL_BULK.test(title) || MAGIC_STORAGE_TITLE.test(title))) continue;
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
