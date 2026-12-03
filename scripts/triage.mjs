import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteJson, atomicWriteText } from './atomic-write.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import { partitionByFeedback } from './feedback-integration.mjs';
import { isNintendoVintedPlatform, resolveVintedPlatformEvidence } from './vinted-platform-evidence.mjs';
import { VINTED_REPORT_SECTIONS, VINTED_TRIAGE_RULES } from './targets/index.mjs';
import { PLATFORM_DEFS } from './targets/platforms.mjs';
import { hasAny, normalize, numericPrice } from './targets/vinted-text.mjs';

const DATA_DIR = path.resolve('data');
const LATEST_PATH = path.join(DATA_DIR, 'latest.json');
const NEW_PATH = path.join(DATA_DIR, 'new.json');
const CANDIDATES_PATH = path.join(DATA_DIR, 'candidates.json');
const NEW_CANDIDATES_PATH = path.join(DATA_DIR, 'new-candidates.json');
const REPORT_PATH = path.join(DATA_DIR, 'candidates.md');
const NEW_REPORT_PATH = path.join(DATA_DIR, 'new-candidates.md');
const FEEDBACK_PATH = path.resolve('config/feedback.json');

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

export function classify(item, index) {
  const title = normalize(item.title);
  const reasons = [];
  const warnings = [];

  if (!title || obviousNoise(title)) return null;
  if (/\bpsp\b/.test(title) && !PLATFORM_DEFS.some((def) => def.patterns.some((pattern) => pattern.test(title)))) return null;

  const bundle = hasBundleSignal(title);
  const titleExplicit = explicitPlatform(title);
  const authoritative = sourcePlatform(item);
  const explicit = authoritative ?? titleExplicit;
  const explicitSource = authoritative ? 'marketplace metadata' : 'title';

  if (authoritative && titleExplicit && authoritative.platform !== titleExplicit.platform) {
    warnings.push(`Title suggests ${titleExplicit.platform}, but marketplace metadata says ${authoritative.platform}; marketplace metadata wins`);
  }

  // Target rules (scripts/targets/) run in order; the first one that answers decides.
  const ctx = {
    item,
    title,
    explicit,
    explicitSource,
    platform: explicit?.platform ?? null,
    bundle,
    consoleLike: looksLikeConsole(title, explicit),
    isNintendo: isNintendoVintedPlatform,
    matched: (name) => matched(item, name),
    matchedPlatform: () => matchedPlatform(item, title),
    reasons,
    warnings
  };
  let decision = null;
  for (const rule of VINTED_TRIAGE_RULES) {
    decision = rule.apply(ctx);
    if (decision) break;
  }
  if (!decision || decision.drop) return null;

  const { category, label, platform, score } = decision;
  const confidence = decision.confidence ?? (explicit ? 'high' : 'medium');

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
      isBundle: bundle || decision.isBundle === true,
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
  const sections = VINTED_REPORT_SECTIONS.map((section) => ({ ...section, items: candidates.filter(section.matches) }));
  const ownedElsewhere = (item, flag) => VINTED_REPORT_SECTIONS.some((section) => section[flag] && section.matches(item));
  const bundles = candidates.filter((item) => item.triage.isBundle && !ownedElsewhere(item, 'excludeFromBundles'));
  const general = candidates.filter((item) => !item.triage.isBundle && !item.triage.isConsoleLead && !ownedElsewhere(item, 'excludeFromGeneral'));

  const lines = [
    '# Vinted retro candidates',
    '',
    `Generated: ${meta.generatedAt}`,
    `Raw listings: ${meta.uniqueListings}`,
    `Plausible candidates: ${candidates.length}`,
    `New plausible candidates: ${meta.newCandidateCount}`,
    '',
    '> Candidate means worth reviewing. It does not mean the listing is a deal or authentic. Magic only enters as bulk/collection; cheap standalone consoles are leads. PSP is excluded.',
    ''
  ];

  for (const section of sections) {
    lines.push(`## ${section.title}`, '');
    if (section.items.length === 0) lines.push(section.empty, '');
    else lines.push(...buildCandidateTable(section.items), '');
  }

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
