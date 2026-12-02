import {
  cexCameraVariantCompatibility,
  cexEditionFlags,
  cexGameEditionCompatibility,
  cexVariantSignals
} from './cex-variant-signals.mjs';

export const CEX_MATCHER_POLICY_VERSION = 'm23';

export const PRODUCT_KINDS = Object.freeze({
  GAME: 'game',
  HARDWARE: 'hardware',
  ACCESSORY: 'accessory'
});

const HARDWARE_MODEL_ALIASES = new Map([
  ['PS1', [['ps1', 'playstation', 'playstation 1', 'sony playstation']]],
  ['PS2', [
    ['ps2-slim', 'ps2 slim', 'playstation 2 slim', 'sony playstation 2 slim'],
    ['ps2-fat', 'ps2 fat', 'playstation 2 fat', 'sony playstation 2 fat', 'ps2 original', 'playstation 2 original'],
    ['ps2', 'playstation 2', 'sony playstation 2']
  ]],
  ['NES', [['nes', 'nintendo entertainment system']]],
  ['SNES', [['snes', 'super nintendo', 'super nintendo entertainment system']]],
  ['N64', [['n64', 'nintendo 64']]],
  ['GameCube', [['gamecube', 'nintendo gamecube']]],
  ['Wii', [['wii', 'nintendo wii']]],
  ['Wii U', [['wii u', 'nintendo wii u']]],
  ['Switch', [
    ['switch-lite', 'switch lite', 'nintendo switch lite'],
    ['switch-oled', 'switch oled', 'nintendo switch oled'],
    ['switch', 'switch', 'nintendo switch']
  ]],
  ['Game Boy', [['game-boy', 'game boy', 'nintendo game boy']]],
  ['GBC', [['gbc', 'game boy color', 'nintendo game boy color']]],
  ['GBA', [['gba', 'game boy advance', 'nintendo game boy advance']]],
  ['GBA SP', [['gba-sp', 'gba sp', 'game boy advance sp', 'nintendo game boy advance sp']]],
  ['DS', [['ds', 'nintendo ds']]],
  ['3DS', [
    ['new-3ds-xl', 'new 3ds xl', 'new nintendo 3ds xl'],
    ['3ds-xl', '3ds xl', 'nintendo 3ds xl'],
    ['2ds-xl', '2ds xl', 'nintendo 2ds xl', 'new nintendo 2ds xl'],
    ['2ds', '2ds', 'nintendo 2ds'],
    ['3ds', '3ds', 'nintendo 3ds']
  ]]
]);

export function hardwareModelIdentity(value, platform, exact = false) {
  const text = normalize(value);
  for (const model of HARDWARE_MODEL_ALIASES.get(platform) ?? []) {
    const [id, ...namedAliases] = model;
    const aliases = [id, ...namedAliases];
    if (aliases.some((alias) => exact ? text === alias : new RegExp(`\\b${alias.replace(/ /g, '\\s+')}\\b`).test(text))) return id;
  }
  return null;
}

function hardwareModelsCompatible(wanted, result) {
  return !wanted || !result || wanted === result;
}

function hardwareResidual(value, platform) {
  let text = normalize(value);
  const aliases = (HARDWARE_MODEL_ALIASES.get(platform) ?? [])
    .flatMap(([id, ...names]) => [id, ...names])
    .map(normalize)
    .sort((a, b) => b.length - a.length);
  for (const alias of aliases) {
    if (alias) text = text.replace(new RegExp(`\\b${alias.replace(/ /g, '\\s+')}\\b`, 'g'), ' ');
  }
  return tokens(text)
    .filter((token) => ![
      'nintendo', 'sony', 'new', 'xl', 'oled', 'lite', 'slim', 'fat', 'original', 'ed',
      'console', 'consola'
    ].includes(token))
    .join(' ');
}

function hardwareResidualCompatible(query, candidate, platform) {
  const wanted = hardwareResidual(query, platform);
  const result = hardwareResidual(candidate, platform);
  if (!wanted && !result) return true;
  if (!wanted || !result) return false;
  return tokenF1(wanted, result) >= 0.35;
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'de', 'da', 'das', 'do', 'dos', 'e', 'edition', 'edicao', 'game', 'jogo',
  'of', 'official', 'para', 'the', 'with', 'sem', 'camara', 'camera', 'com', 'caixa', 'box',
  'original', 'pal'
]);

const PLATFORM_CATEGORY_HINTS = new Map([
  ['PS1', ['playstation games', 'playstation jogos', 'playstation1', 'ps1']],
  ['PS2', ['playstation2', 'playstation 2', 'ps2']],
  ['Master System', ['master system games', 'master system jogos', 'master system']],
  ['Mega Drive', ['mega drive games', 'mega drive jogos', 'mega drive']],
  ['Saturn', ['sega saturn jogos']],
  ['NES', ['nes games', 'nes jogos', 'nintendo entertainment system']],
  ['Zelda NES', ['nes games', 'nes jogos', 'nintendo entertainment system']],
  ['SNES', ['snes', 'super nintendo', 'super nes']],
  ['N64', ['nintendo 64', 'n64']],
  ['GameCube', ['gamecube', 'game cube']],
  ['Wii', ['wii games', 'wii jogos']],
  ['Wii U', ['wii u']],
  ['Switch', ['switch']],
  ['Game Boy', ['game boy games', 'gameboy games', 'game boy jogos', 'gameboy jogos']],
  ['GBC', ['game boy color', 'gameboy color']],
  ['GBA', ['game boy advance', 'gameboy advance', 'gba jogos']],
  ['GBA SP', ['game boy advance', 'gameboy advance']],
  ['DS', ['nintendo ds', 'ds games', 'ds jogos', 'nintendo ds jogos', 'ds consolas']],
  ['3DS', ['3ds']]
]);

const PLATFORM_TITLE_NOISE = new Map([
  ['PS1', ['playstation', 'ps1', 'sony']],
  ['PS2', ['playstation', 'ps2', 'sony']],
  ['NES', ['nes', 'nintendo', 'entertainment', 'system']],
  ['Zelda NES', ['nes', 'nintendo', 'entertainment', 'system']],
  ['SNES', ['snes', 'nintendo']],
  ['N64', ['n64', 'nintendo']],
  ['GameCube', ['gamecube', 'cube', 'nintendo']],
  ['Wii', ['wii', 'nintendo']],
  ['Wii U', ['wii', 'nintendo']],
  ['Switch', ['switch', 'nintendo']],
  ['Game Boy', ['gameboy', 'boy', 'nintendo']],
  ['GBC', ['gameboy', 'boy', 'color', 'gbc', 'nintendo']],
  ['GBA', ['gameboy', 'boy', 'advance', 'gba', 'nintendo']],
  ['GBA SP', ['gameboy', 'boy', 'advance', 'gba', 'sp', 'nintendo']],
  ['DS', ['ds', 'nintendo']],
  ['3DS', ['3ds', 'nintendo']]
]);

export function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .replace(/eye\s*toy/g, 'eyetoy')
    .replace(/player'?s\s+choice/g, 'players choice')
    .replace(/steel\s*book/g, 'steelbook')
    .replace(/[^a-z0-9]+/g, ' ')
    // Bounded surface aliases observed in the live CeX Portugal catalog. Keep
    // these lexical only: no translated/franchise aliases that could collapse
    // distinct games into one identity.
    .replace(/\band1 streetball\b/g, 'and 1 streetball')
    .replace(/\bfc([0-9]{2})\b/g, 'fc $1')
    .replace(/\bfifa 2020\b/g, 'fifa 20')
    .replace(/\bzombie u\b/g, 'zombiu')
    .replace(/\bzombi u\b/g, 'zombiu')
    .replace(/\bzumbiu\b/g, 'zombiu')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value, platform = null) {
  const platformNoise = new Set(PLATFORM_TITLE_NOISE.get(platform) || []);
  const normalizedTokens = normalize(value).split(' ');
  const eaSportsFcIdentity = normalizedTokens.includes('fc')
    && normalizedTokens.some((token) => /^\d{2}$/.test(token));
  return normalizedTokens.filter((token) =>
    (token.length > 1 || /^\d+$/.test(token))
    && !STOPWORDS.has(token)
    && !(eaSportsFcIdentity && ['ea', 'sports'].includes(token))
    && !platformNoise.has(token));
}

const ROMAN_SEQUENCE_PATTERN = /^(?:i|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv|xvi|xvii|xviii|xix|xx)$/;

function romanSequenceValue(token) {
  const values = { i: 1, v: 5, x: 10 };
  let total = 0;
  let previous = 0;
  for (const char of [...token].reverse()) {
    const current = values[char] ?? 0;
    total += current < previous ? -current : current;
    previous = current;
  }
  return total || null;
}

function collapseDuplicateNumberAliases(markers) {
  const collapsed = [];
  for (const marker of markers) {
    const previous = collapsed.at(-1);
    const adjacentCrossFormatAlias = previous
      && marker.index === previous.index + 1
      && marker.format !== previous.format
      && marker.value === previous.value;
    if (!adjacentCrossFormatAlias) collapsed.push(marker);
  }
  return collapsed;
}

function gameNumberingMarkers(value, platform = null) {
  const aliases = (HARDWARE_MODEL_ALIASES.get(platform) ?? [])
    .flatMap(([id, ...names]) => [id, ...names])
    .map(normalize)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  // The observed [platform, release year] annotation is metadata, not an
  // installment. Keep arbitrary years/numbers and mismatched platform labels.
  const identityText = String(value ?? '').replace(/\[([^\[\],]+),\s*(?:19|20)[0-9]{2}\s*\]/g,
    (annotation, label) => aliases.includes(normalize(label)) ? `[${label}]` : annotation);
  let text = normalize(identityText);
  for (const alias of aliases) {
    text = text.replace(new RegExp(`\\b${alias.replace(/ /g, '\\s+')}\\b`, 'g'), ' ');
  }
  const meaningfulTokens = text.replace(/\s+/g, ' ').trim().split(' ')
    .filter((token) => token && !STOPWORDS.has(token));
  const markers = meaningfulTokens.map((token, index) => {
    if (/^\d+$/.test(token)) return { raw: token, value: Number(token), format: 'arabic', index };
    if (ROMAN_SEQUENCE_PATTERN.test(token)) {
      return { raw: token, value: romanSequenceValue(token), format: 'roman', index };
    }
    return null;
  }).filter(Boolean);
  return collapseDuplicateNumberAliases(markers);
}

function numberingMarkerEquivalent(left, right) {
  if (left.format === right.format) return left.value === right.value;
  const roman = left.format === 'roman' ? left : right;
  // Multi-character Roman numerals are unambiguous enough to bridge common
  // CeX naming differences such as Resident Evil 4 <-> Resident Evil IV.
  // Single-letter I/V/X remain conservative because they can be title letters.
  return roman.raw.length > 1 && left.value === right.value;
}

function gameNumberingCompatibility(query, candidate, platform = null) {
  const wanted = gameNumberingMarkers(query, platform);
  const result = gameNumberingMarkers(candidate, platform);
  if (!wanted.length && !result.length) return { exact: true, wanted: [], result: [] };
  const exact = wanted.length === result.length
    && wanted.every((marker, index) => numberingMarkerEquivalent(marker, result[index]));
  return {
    exact,
    wanted: wanted.map((marker) => marker.raw),
    result: result.map((marker) => marker.raw)
  };
}

function hasEquivalentCrossFormatNumbering(query, candidate, platform = null) {
  const wanted = gameNumberingMarkers(query, platform);
  const result = gameNumberingMarkers(candidate, platform);
  return wanted.length > 0
    && wanted.length === result.length
    && wanted.every((marker, index) => numberingMarkerEquivalent(marker, result[index]))
    && wanted.some((marker, index) => marker.format !== result[index]?.format);
}

function tokenF1(a, b, platform = null) {
  const left = new Set(tokens(a, platform));
  const right = new Set(tokens(b, platform));
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  if (!intersection) return 0;
  const precision = intersection / right.size;
  const recall = intersection / left.size;
  return (2 * precision * recall) / (precision + recall);
}

function titleSimilarityTokens(value, platform = null) {
  return tokens(value, platform).map((token) => {
    if (/^\d+$/.test(token)) return `#${Number(token)}`;
    if (token.length > 1 && ROMAN_SEQUENCE_PATTERN.test(token)) return `#${romanSequenceValue(token)}`;
    return token;
  });
}

function titleTokenF1(a, b, platform = null) {
  const left = new Set(titleSimilarityTokens(a, platform));
  const right = new Set(titleSimilarityTokens(b, platform));
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const token of left) if (right.has(token)) intersection += 1;
  if (!intersection) return 0;
  const precision = intersection / right.size;
  const recall = intersection / left.size;
  return (2 * precision * recall) / (precision + recall);
}

function coherenceTokens(value, platform = null) {
  return new Set(titleSimilarityTokens(value, platform));
}

// MEDIUM similarity is only trustworthy when the difference is additive: one
// normalized identity must be contained in the other. If both sides introduce
// different words, shared franchise tokens alone are not enough to establish the
// same product. HIGH matches keep their existing tolerance. Numeric aliases such
// as 4 <-> IV are canonicalized here so #161's legitimate equivalence survives.
function mediumTitleIdentityCoherent(query, candidate, platform, titleScore) {
  if (titleScore < 0.52 || titleScore >= 0.72) return true;
  const left = coherenceTokens(query, platform);
  const right = coherenceTokens(candidate, platform);
  if (!left.size || !right.size) return false;
  const leftSubset = [...left].every((token) => right.has(token));
  const rightSubset = [...right].every((token) => left.has(token));
  return leftSubset || rightSubset;
}

function platformMatchesCategory(platform, category) {
  const text = normalize(category);
  if (!platform || !text) return false;
  if (platform === 'DS' && text.includes('3ds')) return false;
  if (platform === 'Wii' && text.includes('wii u')) return false;
  if (platform === 'Game Boy' && (text.includes('game boy advance') || text.includes('game boy color'))) return false;
  return (PLATFORM_CATEGORY_HINTS.get(platform) || []).some((hint) => text.includes(normalize(hint)));
}

// CeX category metadata is a stronger product-kind signal than franchise words in
// a result title. Keep this deliberately category-only: themed hardware and
// controllers commonly repeat the complete game name.
export function cexCategoryProductKind(category) {
  const text = normalize(category);
  if (!text) return null;
  // Some older CeX console categories are just the hardware family name (for
  // example "Game Boy Color"), while software categories append "Jogos".
  if (/^(?:game ?boy(?: color| advance)?|gba sp)$/.test(text)) return PRODUCT_KINDS.HARDWARE;
  // These two Portugal categories are explicitly allowlisted by the CeX game
  // scout and contain software despite not including the usual "Jogos" label.
  if (/^(?:playstation2|gamecube) raridades$/.test(text)) return PRODUCT_KINDS.GAME;
  if (/\b(jogos?|games?|software)\b/.test(text)) return PRODUCT_KINDS.GAME;
  if (/\b(acessorios?|accessories|comandos?|controllers?|perifericos?)\b/.test(text)) return PRODUCT_KINDS.ACCESSORY;
  if (/\b(consolas?|systems?|hardware)\b/.test(text)) return PRODUCT_KINDS.HARDWARE;
  return null;
}

export function componentExpectedProductKind(query, platform = null) {
  const text = normalize(query);
  if (!text) return null;
  if (/\b(comando|controller|manette|memory card|cartao de memoria|cable|cabo|charger|chargeur|carregador|acessorio)\b/.test(text)) {
    return PRODUCT_KINDS.ACCESSORY;
  }
  if (/\b(console|consola|system|slim|fat)\b/.test(text)) return PRODUCT_KINDS.HARDWARE;
  const platformText = normalize(platform);
  if (hardwareModelIdentity(text, platform, true)) return PRODUCT_KINDS.HARDWARE;
  if (platformText && (text === platformText || text === `nintendo ${platformText}` || text === `playstation ${platformText}`)) {
    return PRODUCT_KINDS.HARDWARE;
  }
  // Parsed component lines with specific remaining identity are game targets;
  // generic/no-identity fragments remain deliberately unknown.
  const identity = tokens(query, platform);
  return identity.length ? PRODUCT_KINDS.GAME : null;
}

export function listingExpectedProductKind(listing) {
  if (!listing || listing.isBundle) return null;
  const triage = listing.sourceTriage ?? {};
  if (listing.source === 'olx') {
    if (triage.dealType === 'Console lead') return PRODUCT_KINDS.HARDWARE;
    if (triage.dealType === 'Single') return PRODUCT_KINDS.GAME;
    return null;
  }
  if (listing.source === 'vinted') {
    if (triage.isConsoleLead || triage.category === 'console-lead') return PRODUCT_KINDS.HARDWARE;
    if (!triage.isBundle && listing.platform && (triage.category || triage.isConsoleLead === false)) return PRODUCT_KINDS.GAME;
  }
  return null;
}

function categoryProductKind(box) {
  return cexCategoryProductKind(`${box?.categoryName ?? ''} ${box?.categoryFriendlyName ?? ''}`);
}

function productKindCompatible(expectedProductKind, candidateProductKind) {
  if (!expectedProductKind) return true;
  return candidateProductKind === expectedProductKind;
}

export function editionTerms(value) {
  return cexEditionFlags(value);
}

function neutralVariantCompatibility() {
  return { exact: true, baselineOnly: false, missing: [], unexpected: [] };
}

function scoreBox(query, platform, box, expectedProductKind = null) {
  let titleScore = titleTokenF1(query, box?.boxName, platform);
  const productKind = categoryProductKind(box);
  const wantedHardwareModel = expectedProductKind === PRODUCT_KINDS.HARDWARE
    ? hardwareModelIdentity(query, platform) : null;
  const resultHardwareModel = expectedProductKind === PRODUCT_KINDS.HARDWARE
    ? hardwareModelIdentity(box?.boxName, platform) : null;
  const hardwareModelMatch = hardwareModelsCompatible(wantedHardwareModel, resultHardwareModel)
    && (!wantedHardwareModel || !resultHardwareModel
      || hardwareResidualCompatible(query, box?.boxName, platform));
  if (wantedHardwareModel && wantedHardwareModel === resultHardwareModel) titleScore = Math.max(titleScore, 0.8);
  const platformMatch = platformMatchesCategory(platform, `${box?.categoryName ?? ''} ${box?.categoryFriendlyName ?? ''}`);
  const gameVariantApplicable = productKind === PRODUCT_KINDS.GAME
    && ![PRODUCT_KINDS.HARDWARE, PRODUCT_KINDS.ACCESSORY].includes(expectedProductKind);
  const mediumIdentityCoherent = gameVariantApplicable
    ? mediumTitleIdentityCoherent(query, box?.boxName, platform, titleScore)
    : true;
  const edition = gameVariantApplicable
    ? cexGameEditionCompatibility(query, box?.boxName)
    : neutralVariantCompatibility();
  const camera = gameVariantApplicable
    ? cexCameraVariantCompatibility(query, box?.boxName)
    : { exact: true, wanted: 'unspecified', result: 'unspecified', reason: null };
  const numbering = gameVariantApplicable
    ? gameNumberingCompatibility(query, box?.boxName, platform)
    : { exact: true, wanted: [], result: [] };
  const variantExact = edition.exact && camera.exact && numbering.exact;
  let score = titleScore * 100 + (platformMatch ? 30 : 0);

  if (gameVariantApplicable) {
    const wantedEdition = cexEditionFlags(query);
    const resultEdition = cexEditionFlags(box?.boxName);
    for (const key of Object.keys(wantedEdition)) {
      if (wantedEdition[key] && resultEdition[key]) score += 8;
      else if (wantedEdition[key] && !resultEdition[key]) score -= key === 'steel' ? 4 : 20;
    }
    if (!camera.exact) score -= 20;
    if (!numbering.exact) score -= 40;
    if (!mediumIdentityCoherent) score -= 30;
  }

  const nq = normalize(query);
  const nb = normalize(box?.boxName);
  if (nq && nb && (nq === nb || nb.includes(nq) || nq.includes(nb))) score += 15;
  const variantSignals = box?.variantSignals ?? cexVariantSignals({
    boxName: box?.boxName,
    productKind,
    hardwareModel: resultHardwareModel
  });
  return {
    score, titleScore, platformMatch, edition, camera, numbering, mediumIdentityCoherent,
    variantExact, variantSignals, productKind,
    productKindMatch: productKindCompatible(expectedProductKind, productKind), hardwareModelMatch
  };
}

function numeric(value) {
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function compactBox(box, scored) {
  return {
    boxId: box?.boxId ?? null,
    boxName: box?.boxName ?? null,
    categoryName: box?.categoryName ?? box?.categoryFriendlyName ?? null,
    sellPrice: numeric(box?.sellPrice),
    cashPrice: numeric(box?.cashPriceCalculated ?? box?.cashPrice),
    exchangePrice: numeric(box?.exchangePriceCalculated ?? box?.exchangePrice),
    availability: box?.availability ?? null,
    stores: Array.isArray(box?.stores) ? box.stores : [],
    score: Number(scored.score.toFixed(1)),
    titleScore: Number(scored.titleScore.toFixed(3)),
    platformMatch: scored.platformMatch,
    productKind: scored.productKind,
    productKindMatch: scored.productKindMatch,
    hardwareModelMatch: scored.hardwareModelMatch,
    mediumIdentityCoherent: scored.mediumIdentityCoherent,
    editionExact: scored.edition.exact,
    baselineOnly: scored.edition.baselineOnly,
    missingEditionTerms: scored.edition.missing,
    unexpectedEditionTerms: scored.edition.unexpected ?? [],
    cameraVariantExact: scored.camera.exact,
    cameraVariantReason: scored.camera.reason,
    numberingExact: scored.numbering.exact,
    wantedNumbering: scored.numbering.wanted,
    resultNumbering: scored.numbering.result,
    variantSignals: scored.variantSignals,
    url: box?.boxId ? `https://pt.webuy.com/product-detail?id=${encodeURIComponent(box.boxId)}` : null
  };
}

export function pickMatch(query, platform, boxes, expectedProductKind = null) {
  const ranked = (Array.isArray(boxes) ? boxes : [])
    .map((box) => ({ box, scored: scoreBox(query, platform, box, expectedProductKind) }))
    .sort((a, b) => b.scored.score - a.scored.score);

  // A platform/category match alone is not enough. Require actual title evidence so
  // a game listing such as "720º – Game Boy Color" cannot match a Game Boy Color console.
  // Structured edition/camera/numbering variants are hard identity constraints for game products.
  // MEDIUM game matches must also be additive/coherent rather than merely share franchise words.
  const exactCandidates = ranked.filter(({ scored }) => scored.platformMatch
    && scored.productKindMatch
    && scored.hardwareModelMatch
    && scored.variantExact
    && scored.mediumIdentityCoherent
    && scored.titleScore >= 0.35);
  const bestExact = exactCandidates[0];
  const baseline = ranked.find(({ scored }) => scored.platformMatch
    && scored.productKindMatch
    && scored.hardwareModelMatch
    && scored.camera.exact
    && scored.numbering.exact
    && scored.mediumIdentityCoherent
    && scored.edition.baselineOnly
    && scored.titleScore >= 0.45);

  if (!bestExact) {
    return {
      confidence: 'none',
      match: null,
      baseline: baseline ? compactBox(baseline.box, baseline.scored) : null,
      alternatives: ranked.slice(0, 4).map(({ box, scored }) => compactBox(box, scored))
    };
  }

  const { titleScore } = bestExact.scored;
  const crossFormatNumberingAlias = hasEquivalentCrossFormatNumbering(query, bestExact.box?.boxName, platform);
  let confidence = 'low';
  if (titleScore >= 0.72 && !crossFormatNumberingAlias) confidence = 'high';
  else if (titleScore >= 0.52) confidence = 'medium';

  return {
    confidence,
    match: compactBox(bestExact.box, bestExact.scored),
    baseline: baseline ? compactBox(baseline.box, baseline.scored) : null,
    alternatives: ranked
      .filter(({ box }) => box?.boxId !== bestExact.box?.boxId)
      .slice(0, 4)
      .map(({ box, scored }) => compactBox(box, scored))
  };
}

