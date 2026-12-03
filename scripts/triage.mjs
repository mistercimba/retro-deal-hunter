import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { partitionByFeedback } from './feedback-integration.mjs';
import { isNintendoVintedPlatform, resolveVintedPlatformEvidence } from './vinted-platform-evidence.mjs';

const DATA_DIR = path.resolve('data');
const LATEST_PATH = path.join(DATA_DIR, 'latest.json');
const NEW_PATH = path.join(DATA_DIR, 'new.json');
const CANDIDATES_PATH = path.join(DATA_DIR, 'candidates.json');
const NEW_CANDIDATES_PATH = path.join(DATA_DIR, 'new-candidates.json');
const REPORT_PATH = path.join(DATA_DIR, 'candidates.md');
const NEW_REPORT_PATH = path.join(DATA_DIR, 'new-candidates.md');
const FEEDBACK_PATH = path.resolve('config/feedback.json');

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function hasAny(text, terms) {
  return terms.some((term) => text.includes(term));
}

function numericPrice(item) {
  const value = Number(item.price);
  return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY;
}

function escapeTable(value) {
  return String(value ?? '—').replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function priceLabel(item) {
  if (!item.price) return '—';
  return `${item.price}${item.currency ? ` ${item.currency}` : ''}`;
}

const STRONG_NOISE = [
  'strategy guide', 'guide officiel', 'guide official', 'guia oficial', 'guia ', 'guide ',
  'magazine', 'poster', 'affiche', 'figurine', 'amiibo', 'porte-cle', 'porte cle', 'keychain',
  'key ring', 'keyring', 'portachiavi', 'llavero', 'chaveiro', 'artbook', 'soundtrack',
  'vinyle', 'vinyl', 't-shirt', 'tee shirt', 'sweatshirt', 'hoodie', 'mug', 'tasse',
  'sticker', 'autocollant', 'peluche', 'plush', 'boite vide', 'empty case', 'case only',
  'sans jeu', 'notice seule', 'manual only', 'manuel seul'
];

const ACCESSORY_TERMS = [
  'comando', 'manette', 'controller', 'joystick', 'adaptateur', 'adapter',
  'memory card', 'carte memoire', 'piece detachee', 'serial port', 'alimentation',
  'power supply', 'cable ', 'cabo ', 'coque ', 'cache serial', 'ecran ', 'screen '
];

const CONSOLE_TERMS = ['console ', 'consola ', 'console nintendo', 'system ', 'systeme '];
const BUNDLE_PATTERN = /\b(lot|lote|pack|bundle|collection|colecao|conjunto|plusieurs jeux|varios jogos|varios games|jeux? x\d+|x\d+ jeux?|\d+\s*(?:jogos|jeux|games|cartes|cards))\b/;
const GAME_PATTERN = /\b(jeu|jeux|jogo|jogos|game|games|disc|disque|disco|cartouche|cartridge)\b/;
const MAGIC_PATTERN = /\b(magic(?:\s*:\s*the gathering|\s+the gathering)?|mtg)\b/;
const MAGIC_STRONG_BULK_PATTERN = /\b(lot|lote|bulk|caixa|box|binder|pasta|centenas|hundreds|milhares|thousands)\b/;
const MAGIC_COLLECTION_PATTERN = /\b(collection|colecao|coleccion|conjunto)\b/;
const MAGIC_CARDS_PLURAL_PATTERN = /\b(cartas|cards|cartes)\b/;
const PLATFORM_SPECIFIC_ZELDA_SEARCHES = ['Zelda NES', 'Zelda GameCube', 'Zelda Game Boy', 'Zelda GBC', 'Zelda GBA'];

const PLATFORM_DEFS = [
  { platform: 'GameCube', category: 'gamecube', label: 'GameCube', searches: ['GameCube', 'Zelda GameCube', 'Console GameCube'], patterns: [/\bgame\s*cube\b/, /\bgamecube\b/] },
  { platform: 'PS1', category: 'ps1', label: 'PS1', searches: ['PS1'], patterns: [/\bps1\b/, /\bplaystation\s*(?:1|one)\b/, /\bpsx\b/] },
  { platform: 'PS2', category: 'ps2', label: 'PS2', searches: ['PS2', 'Console PS2'], patterns: [/\bps2\b/, /\bplaystation\s*2\b/] },
  { platform: 'NES', category: 'nes', label: 'NES', searches: ['NES', 'Zelda NES'], patterns: [/\bnes\b/, /nintendo entertainment system/] },
  { platform: 'SNES', category: 'snes', label: 'SNES', searches: ['SNES'], patterns: [/\bsnes\b/, /super nintendo/] },
  { platform: 'N64', category: 'n64', label: 'N64', searches: ['N64'], patterns: [/\bn64\b/, /nintendo\s*64/] },
  { platform: 'GBA SP', category: 'gba-sp', label: 'GBA SP', searches: ['GBA SP', 'GBA', 'Game Boy'], patterns: [/game\s*boy\s*advance\s*sp/, /gameboy\s*advance\s*sp/, /\bgba\s*sp\b/] },
  { platform: 'GBA', category: 'gba', label: 'GBA', searches: ['GBA', 'Game Boy', 'Zelda Game Boy', 'Zelda GBA'], patterns: [/\bgba\b/, /game\s*boy\s*advance/, /gameboy\s*advance/] },
  { platform: 'GBC', category: 'gbc', label: 'GBC', searches: ['Game Boy', 'Zelda Game Boy', 'Zelda GBC'], patterns: [/\bgbc\b/, /game\s*boy\s*colou?r/, /gameboy\s*colou?r/] },
  { platform: 'Game Boy', category: 'gameboy', label: 'Game Boy', searches: ['Game Boy', 'Zelda Game Boy'], patterns: [/\bgame\s*boy\b/, /\bgameboy\b/] },
  { platform: 'Wii U', category: 'wii-u', label: 'Wii U', searches: ['Wii U', 'Wii'], patterns: [/\bwii\s*u\b/] },
  { platform: '3DS', category: '3ds', label: '3DS', searches: ['3DS', 'DS'], patterns: [/\b3ds\b/] },
  { platform: 'DS', category: 'ds', label: 'DS', searches: ['DS'], patterns: [/\bnintendo\s*ds\b/, /\bnds\b/] },
  { platform: 'Wii', category: 'wii', label: 'Wii', searches: ['Wii'], patterns: [/\bnintendo\s*wii\b/, /\bwii\b/] },
  { platform: 'Switch', category: 'switch', label: 'Switch', searches: ['Switch'], patterns: [/\bnintendo\s*switch\b/, /\bswitch\b/] },
  { platform: 'Mega Drive', category: 'mega-drive', label: 'Mega Drive', searches: ['Sega Mega Drive'], patterns: [/\bmega\s*drive\b/, /\bgenesis\b/] },
  { platform: 'Master System', category: 'master-system', label: 'Master System', searches: ['Sega Master System'], patterns: [/\bmaster\s*system\b/] },
  { platform: 'Mega-CD', category: 'mega-cd', label: 'Mega-CD', searches: [], patterns: [/\bmega[\s-]*cd\b/, /\bsega\s*cd\b/] },
  { platform: 'Saturn', category: 'saturn', label: 'Saturn', searches: [], patterns: [/\bsega\s*saturn\b/] },
  { platform: 'Dreamcast', category: 'dreamcast', label: 'Dreamcast', searches: [], patterns: [/\bdreamcast\b/] }
];

const CHEAP_CONSOLE_MAX = new Map([
  ['PS1', 45], ['PS2', 35], ['NES', 70], ['SNES', 80], ['N64', 70], ['GameCube', 65],
  ['Wii', 35], ['Wii U', 80], ['Game Boy', 65], ['GBC', 75], ['GBA', 75], ['GBA SP', 100],
  ['DS', 45], ['3DS', 90], ['Mega Drive', 55], ['Master System', 55], ['Mega-CD', 130],
  ['Saturn', 110], ['Dreamcast', 85]
]);

function startsAsManualOnly(text) {
  return /^(notice|manual|manuel)\b/.test(text);
}

function startsAsPackagingOnly(text) {
  if (!/^(boite|box|caja|caixa)\b/.test(text)) return false;
  return !/\b(jeu|jogo|game|cartouche|cartridge|disque|disc|complet|complete|completo)\b/.test(text);
}

function looksLikeLabelOnly(text) {
  return /\betiquettes?\b/.test(text) || /\blabels?\b/.test(text);
}

function hasBundleSignal(text) {
  return BUNDLE_PATTERN.test(text) || (hasAny(text, CONSOLE_TERMS) && GAME_PATTERN.test(text));
}

function isMagicBulk(text) {
  if (!MAGIC_PATTERN.test(text)) return false;
  if (MAGIC_STRONG_BULK_PATTERN.test(text)) return true;
  return MAGIC_COLLECTION_PATTERN.test(text) && MAGIC_CARDS_PLURAL_PATTERN.test(text);
}

function obviousNoise(text) {
  if (startsAsManualOnly(text) || startsAsPackagingOnly(text) || looksLikeLabelOnly(text) || hasAny(text, STRONG_NOISE)) return true;
  if (hasAny(text, ACCESSORY_TERMS) && !GAME_PATTERN.test(text) && !BUNDLE_PATTERN.test(text)) return true;
  return false;
}

function matched(item, name) {
  return Array.isArray(item.searchMatches) && item.searchMatches.includes(name);
}

function explicitPlatform(text) {
  return resolveVintedPlatformEvidence(text).def;
}

function sourcePlatform(item) {
  for (const value of [item?.sourcePlatform, item?.sourceCategory]) {
    const resolved = resolveVintedPlatformEvidence(value);
    if (resolved.def) return resolved.def;
  }
  return null;
}

function matchedPlatform(item, title) {
  const authoritative = sourcePlatform(item);
  if (authoritative) return authoritative;
  const explicit = explicitPlatform(title);
  if (explicit) return explicit;

  for (const def of PLATFORM_DEFS) {
    if (def.searches.some((name) => matched(item, name))) return def;
  }
  return null;
}

function looksLikeConsole(title, explicit) {
  if (!explicit) return false;
  if (hasAny(title, ACCESSORY_TERMS) || GAME_PATTERN.test(title)) return false;
  if (hasAny(title, CONSOLE_TERMS)) return true;
  if (explicit.platform === 'GBA SP') return true;
  return /^(?:nintendo\s+)?(?:game\s*cube|gamecube|n64|nintendo\s*64|nes|snes|super\s+nintendo|wii(?:\s*u)?|3ds|ds|game\s*boy(?:\s*(?:color|advance(?:\s*sp)?))?|playstation\s*(?:1|2)|ps[12]|mega\s*drive|master\s*system|mega[\s-]*cd|sega\s*saturn|dreamcast)\b/.test(title);
}

function cheapConsoleLead(item, title, explicit) {
  if (!looksLikeConsole(title, explicit)) return false;
  const threshold = CHEAP_CONSOLE_MAX.get(explicit.platform);
  return threshold != null && numericPrice(item) <= threshold;
}

export function classify(item, index) {
  const title = normalize(item.title);
  const reasons = [];
  const warnings = [];

  if (!title || obviousNoise(title)) return null;
  if (/\bpsp\b/.test(title) && !PLATFORM_DEFS.some((def) => def.patterns.some((pattern) => pattern.test(title)))) return null;

  const isZelda = title.includes('zelda');
  const bundle = hasBundleSignal(title);
  const magicBulk = isMagicBulk(title);
  const titleExplicit = explicitPlatform(title);
  const authoritative = sourcePlatform(item);
  const explicit = authoritative ?? titleExplicit;
  const explicitSource = authoritative ? 'marketplace metadata' : 'title';
  const consoleLead = cheapConsoleLead(item, title, explicit);
  const consoleLike = looksLikeConsole(title, explicit);

  if (authoritative && titleExplicit && authoritative.platform !== titleExplicit.platform) {
    warnings.push(`Title suggests ${titleExplicit.platform}, but marketplace metadata says ${authoritative.platform}; marketplace metadata wins`);
  }

  let category = null;
  let label = null;
  let platform = explicit?.platform ?? null;
  let score = 0;
  let confidence = explicit ? 'high' : 'medium';

  if (isZelda && explicit && isNintendoVintedPlatform(explicit.platform)) {
    category = `zelda-${explicit.category}`;
    label = `Zelda ${explicit.label}`;
    platform = explicit.platform;
    score = platform === 'NES' ? 170 : platform === 'GameCube' ? 125 : 122;
    confidence = 'high';
    reasons.push(`${platform} is explicit in ${explicitSource}`);
    if (matched(item, 'Zelda NES') && platform !== 'NES') reasons.push(`Explicit ${platform} ${explicitSource} evidence overrides Zelda NES search inference`);
    if (matched(item, 'Zelda GameCube') && platform !== 'GameCube') reasons.push(`Explicit ${platform} ${explicitSource} evidence overrides Zelda GameCube search inference`);
  }

  const hasPlatformSpecificZeldaSearch = PLATFORM_SPECIFIC_ZELDA_SEARCHES.some((name) => matched(item, name));
  if (!category && isZelda && !explicit && hasPlatformSpecificZeldaSearch) {
    category = 'zelda-unconfirmed';
    label = 'Zelda platform unconfirmed';
    platform = null;
    score = 122;
    confidence = 'medium';
    reasons.push('Platform-specific Zelda search is discovery provenance only');
    warnings.push('Platform not explicit in marketplace metadata/title; confirm in item details');
  }

  if (!category && isZelda && matched(item, 'Zelda NES')) {
    const wrong = /\b(switch|wii|3ds|gba|gbc|game\s*boy|gameboy|game\s*cube|gamecube)\b/.test(title);
    if (platform === 'NES' || !wrong) {
      category = 'zelda-nes';
      label = 'Zelda NES';
      platform = 'NES';
      score = 170;
      reasons.push('Matched Zelda NES search');
      if (explicit?.platform === 'NES') reasons.push('NES is explicit in title');
      else warnings.push('NES inferred from Zelda NES search; confirm in details');
    }
  }

  if (!category && magicBulk && (matched(item, 'Magic Bulk') || matched(item, 'Magic Collection'))) {
    category = 'magic-bulk';
    label = 'Magic bulk / collection';
    platform = 'Magic';
    score = 145;
    confidence = 'high';
    reasons.push('Magic listing has explicit lot/collection/bulk signal');
  }

  if (!category && isZelda && matched(item, 'Zelda GameCube')) {
    const wrong = /\b(wii|3ds|gba|gbc|game\s*boy|gameboy|\bnes\b|\bsnes\b|\bn64\b|playstation|\bps[1-5]\b|xbox)\b/.test(title) && explicit?.platform !== 'GameCube';
    if (platform === 'GameCube' || !wrong) {
      category = 'zelda-gamecube';
      label = 'Zelda GameCube';
      platform = 'GameCube';
      score = 125;
      reasons.push('Matched Zelda GameCube search');
      if (explicit?.platform === 'GameCube') reasons.push('GameCube is explicit in title');
      else warnings.push('GameCube inferred from search; confirm in details');
    }
  }

  if (!category && isZelda && (matched(item, 'Zelda Game Boy') || matched(item, 'Zelda GBA') || matched(item, 'Zelda GBC'))) {
    const handheld = ['GBA', 'GBC', 'Game Boy'].includes(explicit?.platform) ? explicit : matchedPlatform(item, title);
    if (handheld && ['GBA', 'GBC', 'Game Boy'].includes(handheld.platform)) {
      category = `zelda-${handheld.category}`;
      label = `Zelda ${handheld.label}`;
      platform = handheld.platform;
      score = 122;
      reasons.push('Matched Zelda Game Boy search family');
      if (explicit) reasons.push(`${platform} is explicit in ${explicitSource}`);
      else warnings.push('Game Boy family platform inferred from search; confirm exact system');
    }
  }

  if (!category && (matched(item, 'Bundle Retro') || matched(item, 'Bundle PT')) && bundle) {
    category = 'bundle';
    label = platform ? `${platform} bundle` : 'Retro bundle';
    score = 140;
    reasons.push('Matched bundle/lot search');
    if (platform) reasons.push(`${platform} is explicit in ${explicitSource}`);
    else warnings.push('Platform not explicit in title; inspect item details/photos');
  }

  if (!category && consoleLead) {
    category = 'console-lead';
    label = `${explicit.platform} cheap console lead`;
    platform = explicit.platform;
    score = explicit.platform.startsWith('Mega') || ['Master System', 'Saturn', 'Dreamcast'].includes(explicit.platform) ? 92 : 118;
    confidence = 'high';
    reasons.push(`Standalone ${platform} is below the lead threshold`);
    warnings.push('Console lead: ask whether the seller has games, accessories or old card collections');
  }

  if (!category && consoleLike && !bundle) return null;

  if (!category) {
    const def = matchedPlatform(item, title);
    if (def && explicit?.platform === def.platform) {
      category = def.category;
      label = def.label;
      platform = def.platform;
      score = ['Mega Drive', 'Master System', 'Mega-CD', 'Saturn', 'Dreamcast'].includes(platform) ? 58 : 70;
      confidence = 'high';
      reasons.push(`${platform} is explicit in ${explicitSource}`);
      if (bundle) {
        score += 38;
        label = `${label} bundle`;
        reasons.push('Bundle/lot signal in title');
      }
    }
  }

  if (!category) return null;

  const price = numericPrice(item);
  if (price < 20) warnings.push('Very low price: verify that this is the full game/lot');
  if (hasAny(title, ['jap', 'japanese', 'japon', 'ntsc-j'])) warnings.push('Possible Japanese/NTSC-J version');
  if (hasAny(title, ['loose', 'looss', 'sem caixa', 'sans boite'])) warnings.push('May be loose/incomplete');
  if (hasAny(title, ['repro', 'reproduction', 'replica', 'fake'])) warnings.push('Possible reproduction');
  if (/\b\d+\s*(jeux|games|jogos)\s*(en|in)\s*1\b/.test(title) || title.includes('multicart')) warnings.push('Possible multicart/reproduction');

  return {
    ...item,
    triage: {
      category,
      label,
      platform,
      isBundle: bundle || category === 'bundle' || category === 'magic-bulk',
      isConsoleLead: category === 'console-lead',
      score,
      confidence,
      reasons,
      warnings,
      sourceIndex: index
    }
  };
}

export function triageItems(items) {
  return items
    .map((item, index) => classify(item, index))
    .filter(Boolean)
    .sort((a, b) => {
      if (b.triage.score !== a.triage.score) return b.triage.score - a.triage.score;
      const priceDiff = numericPrice(a) - numericPrice(b);
      if (priceDiff !== 0) return priceDiff;
      return a.triage.sourceIndex - b.triage.sourceIndex;
    });
}

function buildCandidateTable(items) {
  const lines = ['| Target | Title | Price | Condition | Confidence | Warnings | Link |', '|---|---|---:|---|---|---|---|'];
  for (const item of items) {
    lines.push(`| ${escapeTable(item.triage.label)} | ${escapeTable(item.title)} | ${escapeTable(priceLabel(item))} | ${escapeTable(item.condition)} | ${escapeTable(item.triage.confidence)} | ${escapeTable(item.triage.warnings.join('; '))} | [Open on Vinted](${item.url}) |`);
  }
  return lines;
}

function buildReport(meta, candidates) {
  const zelda = candidates.filter((item) => item.triage.category?.startsWith('zelda-'));
  const magic = candidates.filter((item) => item.triage.category === 'magic-bulk');
  const consoleLeads = candidates.filter((item) => item.triage.isConsoleLead);
  const bundles = candidates.filter((item) => item.triage.isBundle && !item.triage.category?.startsWith('zelda-') && item.triage.category !== 'magic-bulk');
  const general = candidates.filter((item) => !item.triage.isBundle && !item.triage.isConsoleLead && !item.triage.category?.startsWith('zelda-'));

  const lines = [
    '# Vinted retro candidates',
    '',
    `Generated: ${meta.generatedAt}`,
    `Raw listings: ${meta.uniqueListings}`,
    `Plausible candidates: ${candidates.length}`,
    `New plausible candidates: ${meta.newCandidateCount}`,
    '',
    '> Candidate means worth reviewing. It does not mean the listing is a deal or authentic. Magic only enters as bulk/collection; cheap standalone consoles are leads. PSP is excluded.',
    '',
    '## Priority Zelda targets',
    ''
  ];

  if (zelda.length === 0) lines.push('No priority Zelda candidates found.', '');
  else lines.push(...buildCandidateTable(zelda), '');

  lines.push('## Magic bulk / collections', '');
  if (magic.length === 0) lines.push('No Magic bulk candidates found.', '');
  else lines.push(...buildCandidateTable(magic), '');

  lines.push('## Cheap console leads', '');
  if (consoleLeads.length === 0) lines.push('No cheap console leads found.', '');
  else lines.push(...buildCandidateTable(consoleLeads), '');

  lines.push('## Bundle / console + games candidates', '');
  if (bundles.length === 0) lines.push('No bundle candidates found.', '');
  else lines.push(...buildCandidateTable(bundles.slice(0, 120)), '');

  lines.push('## General game candidates', '');
  if (general.length === 0) lines.push('No general candidates found.', '');
  else lines.push(...buildCandidateTable(general.slice(0, 200)), '');

  lines.push('## Counts by target', '');
  const counts = new Map();
  for (const item of candidates) counts.set(item.triage.label, (counts.get(item.triage.label) ?? 0) + 1);
  for (const [target, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) lines.push(`- ${target}: ${count}`);
  lines.push('');

  return lines.join('\n');
}

function buildNewReport(meta, newCandidates) {
  const lines = [
    '# New Vinted retro candidates',
    '',
    `Generated: ${meta.generatedAt}`,
    `New raw listings: ${meta.newCount}`,
    `New plausible candidates: ${newCandidates.length}`,
    '',
    '> Daily deal-hunter queue: valuable games, lots, cheap console leads and Magic bulk/collections. Sega is collected but deliberately lower-priority unless the price is exceptional.',
    ''
  ];

  if (newCandidates.length === 0) lines.push('No new plausible candidates found.', '');
  else lines.push(...buildCandidateTable(newCandidates), '');
  return lines.join('\n');
}

// Run only as a script, so the golden target test (#19) can import classify().
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const latest = JSON.parse(await fs.readFile(LATEST_PATH, 'utf8'));
  const newest = JSON.parse(await fs.readFile(NEW_PATH, 'utf8'));
  const feedback = normalizeFeedbackState(JSON.parse(await fs.readFile(FEEDBACK_PATH, 'utf8')));
  const latestFeedback = partitionByFeedback(Array.isArray(latest.items) ? latest.items : [], feedback, 'vinted');
  const newestFeedback = partitionByFeedback(Array.isArray(newest.items) ? newest.items : [], feedback, 'vinted');
  const candidates = triageItems(latestFeedback.allowed);
  const newCandidates = triageItems(newestFeedback.allowed);

  const meta = {
    ...latest.meta,
    triagedAt: new Date().toISOString(),
    candidateCount: candidates.length,
    newCandidateCount: newCandidates.length,
    feedbackSuppressedCount: latestFeedback.suppressed.length
  };

  await Promise.all([
    atomicWriteJson(CANDIDATES_PATH, { meta, items: candidates }),
    atomicWriteJson(NEW_CANDIDATES_PATH, { meta, items: newCandidates }),
    atomicWriteText(REPORT_PATH, buildReport(meta, candidates)),
    atomicWriteText(NEW_REPORT_PATH, buildNewReport(meta, newCandidates))
  ]);

  console.log(`Triage: ${candidates.length} plausible candidates across all supported platforms; ${newCandidates.length} new.`);
}
