function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const ACCESSORY_ONLY_SHAPE = /^(?:(?:lot|lote|bundle|pack|ensemble|set)\s+(?:de\s+)?)?(?:\d+\s+)?(?:figuras?|figurines?|peluches?|plush|amiibo|porte[- ]?cle|keychains?|poster|affiche|sticker|autocollant|depliant|brochure|chargeur|charger|adaptateur|adapter|cable|cabo|custodia|coque|action replay|controllers?|controladores?|manettes?|gamepads?|nunchuks?|wiimotes?|wii remotes?|joysticks?|accessories?|accesorios?|accessoires?|acessorios?|soportes?|suportes?|supports?|stands?)(?:\b|$)/;
const INCLUDED_GAME_SIGNAL = /\b(?:jeux?|jogos?|games?|cartouche|cartridge|disques?|discos?)\b/;
const INCLUDED_CONSOLE_NOUN_SIGNAL = /^(?:console|consola)\b/;
const BUNDLE_JOINER = /(?:\s*[+&]\s*|\s+\b(?:avec|with|com|con|et|e|y)\b\s+)/;
const PACKAGING_ONLY_PHRASE = /\b(?:case only|empty case|box only|manual only|manuel seul|notice seule|sans jeu|boite(?: originale)? (?:vide|seule))\b/;
const UNSUPPORTED_PLATFORM = /\b(?:ps3|ps4|ps5|playstation\s*[345]|xbox(?:\s*(?:one|360|series))?|pc)\b/;
const SUPPORTED_PLATFORM = /\b(?:ps1|ps2|playstation\s*(?:1|2|one)|game\s*cube|gamecube|n64|nintendo\s*64|snes|super\s+nintendo|nes|game\s*boy|gameboy|gba|gbc|3ds|nintendo\s*ds|ds|wii(?:\s*u)?|switch|mega\s*drive|master\s*system|mega[- ]?cd|saturn|dreamcast)\b/;
const HARDWARE_SIGNAL = /\b(?:console|consola|handheld)\b/;
const ACCESSORY_GOVERNED_CONSOLE = /\b(?:accessories?|accesorios?|accessoires?|acessorios?|soportes?|suportes?|supports?|stands?)\b(?:\s+(?:para|pour|for|de|do|da|of))?\s+(?:console|consola)\b/g;
const RETAINABLE_DETAIL_STATUSES = new Set([401, 402, 403, 405, 406, 408, 415, 423, 425, 429]);
const FAIRNESS_BONUS_PER_DEFERRED_RUN = 75;
const FAIRNESS_BONUS_CAP = 900;
const CONSOLE_MODEL_PATTERNS = new Map([
  ['GameCube', /^(?:nintendo\s+)?game\s*cube\b/],
  ['PS1', /^(?:playstation\s*(?:1|one)|ps1|psx)\b/],
  ['PS2', /^(?:playstation\s*2|ps2)\b/],
  ['NES', /^(?:nintendo\s+entertainment\s+system|nes)\b/],
  ['SNES', /^(?:super\s+nintendo|snes)\b/],
  ['N64', /^(?:nintendo\s*64|n64)\b/],
  ['GBA SP', /^(?:game\s*boy\s*advance\s*sp|gameboy\s*advance\s*sp|gba\s*sp)\b/],
  ['GBA', /^(?:game\s*boy\s*advance|gameboy\s*advance|gba)\b/],
  ['GBC', /^(?:game\s*boy\s*colou?r|gameboy\s*colou?r|gbc)\b/],
  ['Game Boy', /^(?:game\s*boy|gameboy)\b/],
  ['Wii U', /^(?:(?:nintendo\s+)?wii\s*u)\b/],
  ['3DS', /^(?:(?:new\s+)?nintendo\s+)?3ds\b/],
  ['DS', /^(?:nintendo\s+)?ds\b/],
  ['Wii', /^(?:nintendo\s+)?wii\b/],
  ['Switch', /^(?:nintendo\s+)?switch\b/],
  ['Mega Drive', /^(?:sega\s+)?mega\s*drive\b/],
  ['Master System', /^(?:sega\s+)?master\s*system\b/],
  ['Mega-CD', /^(?:sega\s+)?mega[\s-]*cd\b/],
  ['Saturn', /^(?:sega\s+)?saturn\b/],
  ['Dreamcast', /^(?:sega\s+)?dreamcast\b/]
]);
const MODEL_VARIANT_TAIL = /^(?:[\s\-–—+/,]*(?:slim|fat|lite|xl|ll|sp|oled|tribal|limited|edition|special|collector|red|blue|green|black|white|grey|gray|silver|gold|purple|pink|orange|yellow|clear|transparent|boxed|cib|completa?|completo|complet|nova?|novo|new|usada?|usado|used|pal|ntsc|model|scph[- ]?\d+|[a-z]{2,6}[- ]?\d{2,6}|\d+\s*gb))*[\s\-–—+/,]*$/;
const ACCESSORY_COLOR_PREFIX = /^(?:(?:\d+\s+)?(?:noir|noire|noirs|noires|gris|grise|grises|blanc|blanche|blanches|rouge|rouges|bleu|bleue|bleus|bleues|vert|verte|verts|vertes|jaune|jaunes|rose|roses|black|white|grey|gray|red|blue|green|yellow|pink|purple|orange|silver|gold)\b[\s,/-]*)+/;
const CONSOLE_CONDITION_SIGNAL = /(?:excellent(?:e)?(?: etat)?|excelente|mint|good(?: condition)?|bom(?: estado)?|bon(?: etat)?|muito bom|tres bon|otimo|novo|nova|new|used|usado|usada|teste|tested|testado|testada|fonctionne|funciona|working)/;
const CONSOLE_INCLUDED_HARDWARE_SIGNAL = /(?:boite|box|caixa|caja|cabos?|cables?|chargeur|charger|carregador|adaptateur|adapter|fonte|power supply|manettes?|controllers?|controladores?|mando|comando|joy[- ]?con|dock|base|stand)/;
const CONSOLE_DESCRIPTION_TAIL = new RegExp(
  `^[\\s\\-–—+/,]*(?:(?:en|em|in)\\s+(?:${CONSOLE_CONDITION_SIGNAL.source})|(?:avec|with|com|con|sem|sans)\\s+(?:${CONSOLE_INCLUDED_HARDWARE_SIGNAL.source})|(?:${CONSOLE_CONDITION_SIGNAL.source})\\b)`
);
const MODEL_PREFIX_GAME_TITLE = /^(?:wii\s*u?\s+(?:party|sports?|fit|play|music))\b/;

function consoleModelMatch(value) {
  for (const pattern of CONSOLE_MODEL_PATTERNS.values()) {
    const match = value.match(pattern);
    if (match) return match;
  }
  return null;
}

function startsWithConsoleModel(value) {
  return Boolean(consoleModelMatch(value));
}

function isConsoleModelOnly(value) {
  const match = consoleModelMatch(value);
  return Boolean(match && MODEL_VARIANT_TAIL.test(value.slice(match[0].length)));
}

function isColorOrPlatformOnly(value) {
  const stripped = value.replace(ACCESSORY_COLOR_PREFIX, '').trim();
  if (stripped === value) return false;
  return !stripped || isConsoleModelOnly(stripped);
}

function hasExplicitIncludedItemAfterAccessory(title, accessoryEnd) {
  const tail = title.slice(accessoryEnd);
  const joiner = tail.match(BUNDLE_JOINER);
  if (!joiner || joiner.index == null) return false;
  const included = tail.slice(joiner.index + joiner[0].length).trim();
  if (!included) return false;
  if (ACCESSORY_ONLY_SHAPE.test(included)) return false;
  if (isColorOrPlatformOnly(included)) return false;
  if (INCLUDED_GAME_SIGNAL.test(included)) return true;
  if (startsWithConsoleModel(included)) return true;
  if (INCLUDED_CONSOLE_NOUN_SIGNAL.test(included) && SUPPORTED_PLATFORM.test(included)) return true;
  return /[a-z0-9]/.test(included);
}

function isAccessoryOnlyTitle(title) {
  if (PACKAGING_ONLY_PHRASE.test(title)) return true;
  const accessoryMatch = title.match(ACCESSORY_ONLY_SHAPE);
  if (!accessoryMatch) return false;
  if (INCLUDED_GAME_SIGNAL.test(title.slice(accessoryMatch[0].length))) return false;
  return !hasExplicitIncludedItemAfterAccessory(title, accessoryMatch[0].length);
}

export function preDetailRejectReason(candidate) {
  const title = normalize(candidate?.title);
  if (!title) return 'Missing title';
  if (candidate?.triage?.category?.startsWith('zelda-') && /\b(no|not|non|pas|sans|sin|sem)\s+zelda\b/.test(title)) return 'Title explicitly negates Zelda';
  if (isAccessoryOnlyTitle(title)) return 'Obvious non-game/accessory/packaging listing';
  if (UNSUPPORTED_PLATFORM.test(title) && !SUPPORTED_PLATFORM.test(title)) return 'Explicit unsupported platform in title';
  return null;
}

function deferredRuns(candidate) {
  const value = Number(candidate?._reviewQueue?.deferredRuns ?? 0);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

export function mergeReviewQueue(...groups) {
  const merged = new Map();
  const carriedIds = new Set();
  const lastGroupIndex = groups.length - 1;

  for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
    const group = groups[groupIndex];
    if (!Array.isArray(group)) continue;
    for (const candidate of group) {
      if (!candidate?.id) continue;
      const id = String(candidate.id);
      const existing = merged.get(id);
      const preservedRuns = Math.max(deferredRuns(existing), deferredRuns(candidate));
      const next = { ...candidate };
      if (existing?._reviewQueue || candidate?._reviewQueue || preservedRuns > 0) {
        next._reviewQueue = {
          ...(existing?._reviewQueue ?? {}),
          ...(candidate?._reviewQueue ?? {}),
          deferredRuns: preservedRuns
        };
      }
      merged.set(id, next);
      if (groupIndex < lastGroupIndex) carriedIds.add(id);
    }
  }

  for (const id of carriedIds) {
    const candidate = merged.get(id);
    if (!candidate) continue;
    candidate._reviewQueue = {
      ...(candidate._reviewQueue ?? {}),
      deferredRuns: deferredRuns(candidate) + 1
    };
  }

  return [...merged.values()];
}

export function isTerminalDetailStatus(status) {
  const code = Number(status);
  return Number.isInteger(code) && code >= 400 && code < 500 && !RETAINABLE_DETAIL_STATUSES.has(code);
}

export function pendingReviewCandidates(candidates, cache = {}, errors = []) {
  const terminalIds = new Set(errors.filter((error) => error?.terminal === true && error?.id).map((error) => String(error.id)));
  const attemptedFailureIds = new Set(errors.filter((error) => error?.id).map((error) => String(error.id)));
  return (Array.isArray(candidates) ? candidates : []).flatMap((candidate) => {
    if (!candidate?.id) return [];
    const id = String(candidate.id);
    if (cache?.[id] || terminalIds.has(id)) return [];
    if (!attemptedFailureIds.has(id)) return [candidate];
    return [{
      ...candidate,
      _reviewQueue: {
        ...(candidate._reviewQueue ?? {}),
        deferredRuns: 0
      }
    }];
  });
}

function numericPrice(candidate) {
  const value = Number(candidate?.price);
  return Number.isFinite(value) && value >= 0 ? value : Number.POSITIVE_INFINITY;
}

function objectiveBase(candidate) {
  const category = String(candidate?.triage?.category ?? '');
  const platform = String(candidate?.triage?.platform ?? '');
  if (category === 'zelda-nes') return 1000;
  if (category.startsWith('zelda-')) return 900;
  if (platform === 'GameCube') return 800;
  if (platform === 'PS1' || platform === 'PS2') return 700;
  if (['NES', 'SNES', 'N64', 'Game Boy', 'GBC', 'GBA', 'GBA SP', 'DS', '3DS', 'Wii', 'Wii U', 'Switch'].includes(platform)) return 600;
  if (platform === 'Magic' || category === 'magic-bulk') return 450;
  if (['Mega Drive', 'Master System', 'Mega-CD', 'Saturn', 'Dreamcast'].includes(platform)) return 350;
  return 220;
}

function hasModelOnlyConsoleSignal(candidate) {
  const title = normalize(candidate?.title);
  const platform = String(candidate?.triage?.platform ?? '');
  const pattern = CONSOLE_MODEL_PATTERNS.get(platform);
  if (!pattern) return false;
  const match = title.match(pattern);
  if (!match) return false;
  if (MODEL_PREFIX_GAME_TITLE.test(title)) return false;
  const tail = title.slice(match[0].length);
  return MODEL_VARIANT_TAIL.test(tail) || CONSOLE_DESCRIPTION_TAIL.test(tail);
}

function hasExplicitHardwareNoun(title) {
  const withoutAccessoryGovernedConsole = title.replace(ACCESSORY_GOVERNED_CONSOLE, ' ');
  return HARDWARE_SIGNAL.test(withoutAccessoryGovernedConsole);
}

function hasHardwareSignal(candidate) {
  const title = normalize(candidate?.title);
  return hasExplicitHardwareNoun(title) || hasModelOnlyConsoleSignal(candidate);
}

export function reviewPriority(candidate) {
  let score = objectiveBase(candidate);
  const triage = candidate?.triage ?? {};
  if (triage.isBundle) score += triage.platform ? 120 : 20;
  if (triage.isConsoleLead) score += hasHardwareSignal(candidate) ? 60 : -220;
  const sourceScore = Number(triage.score ?? 0);
  if (Number.isFinite(sourceScore)) score += Math.min(Math.max(sourceScore, 0), 200) / 10;
  const price = numericPrice(candidate);
  if (Number.isFinite(price)) score += Math.max(0, 30 - Math.min(price, 150) / 5);
  return score;
}

export function reviewSelectionPriority(candidate) {
  const fairnessBonus = Math.min(deferredRuns(candidate) * FAIRNESS_BONUS_PER_DEFERRED_RUN, FAIRNESS_BONUS_CAP);
  return reviewPriority(candidate) + fairnessBonus;
}

export function selectForDetails(candidates, limit) {
  const safeLimit = Math.max(Number(limit) || 0, 0);
  return [...candidates]
    .filter((candidate) => candidate?.id && !preDetailRejectReason(candidate))
    .sort((a, b) => reviewSelectionPriority(b) - reviewSelectionPriority(a) || reviewPriority(b) - reviewPriority(a) || numericPrice(a) - numericPrice(b))
    .slice(0, safeLimit);
}
