const PLATFORM_DEFS = [
  { platform: 'GameCube', category: 'gamecube', label: 'GameCube', family: 'gamecube', signals: [[/\bgame\s*cube\b/i, 120], [/\bgamecube\b/i, 120]] },
  { platform: 'PS1', category: 'ps1', label: 'PS1', family: 'playstation-1', signals: [[/\bplaystation\s*(?:1|one)\b/i, 120], [/\bps1\b/i, 100], [/\bpsx\b/i, 90]] },
  { platform: 'PS2', category: 'ps2', label: 'PS2', family: 'playstation-2', signals: [[/\bplaystation\s*2\b/i, 120], [/\bps2\b/i, 100]] },
  { platform: 'NES', category: 'nes', label: 'NES', family: 'nes', signals: [[/\bnintendo\s+entertainment\s+system\b/i, 130], [/\bnes\b/i, 60]] },
  { platform: 'SNES', category: 'snes', label: 'SNES', family: 'snes', signals: [[/\bsuper\s+nintendo\b/i, 120], [/\bsnes\b/i, 100]] },
  { platform: 'N64', category: 'n64', label: 'N64', family: 'n64', signals: [[/\bnintendo\s*64\b/i, 120], [/\bn64\b/i, 100]] },
  { platform: 'GBA SP', category: 'gba-sp', label: 'GBA SP', family: 'game-boy', signals: [[/\bgame\s*boy\s*advance\s*sp\b/i, 140], [/\bgameboy\s*advance\s*sp\b/i, 140], [/\bgba\s*sp\b/i, 125]] },
  { platform: 'GBA', category: 'gba', label: 'GBA', family: 'game-boy', signals: [[/\bgame\s*boy\s*advance\b/i, 130], [/\bgameboy\s*advance\b/i, 130], [/\bgba\b/i, 105]] },
  { platform: 'GBC', category: 'gbc', label: 'GBC', family: 'game-boy', signals: [[/\bgame\s*boy\s*colou?r\b/i, 130], [/\bgameboy\s*colou?r\b/i, 130], [/\bgbc\b/i, 105]] },
  { platform: 'Game Boy', category: 'gameboy', label: 'Game Boy', family: 'game-boy', signals: [[/\bgame\s*boy\b/i, 85], [/\bgameboy\b/i, 85]] },
  { platform: 'Wii U', category: 'wii-u', label: 'Wii U', family: 'wii', signals: [[/\bwii\s*u\b/i, 130]] },
  { platform: '3DS', category: '3ds', label: '3DS', family: 'ds', signals: [[/\bnintendo\s*3ds\b/i, 125], [/\b3ds\b/i, 110]] },
  { platform: 'DS', category: 'ds', label: 'DS', family: 'ds', signals: [[/\bnintendo\s*ds\b/i, 120], [/\bnds\b/i, 100]] },
  { platform: 'Wii', category: 'wii', label: 'Wii', family: 'wii', signals: [[/\bnintendo\s*wii\b/i, 115], [/\bwii\b/i, 100]] },
  { platform: 'Switch', category: 'switch', label: 'Switch', family: 'switch', signals: [[/\bnintendo\s*switch\b/i, 125], [/\bswitch\b/i, 100]] },
  { platform: 'Mega Drive', category: 'mega-drive', label: 'Mega Drive', family: 'mega-drive', signals: [[/\bmega\s*drive\b/i, 120], [/\bgenesis\b/i, 100]] },
  { platform: 'Master System', category: 'master-system', label: 'Master System', family: 'master-system', signals: [[/\bmaster\s*system\b/i, 120]] },
  { platform: 'Mega-CD', category: 'mega-cd', label: 'Mega-CD', family: 'mega-cd', signals: [[/\bmega[\s-]*cd\b/i, 120], [/\bsega\s*cd\b/i, 120]] },
  { platform: 'Saturn', category: 'saturn', label: 'Saturn', family: 'saturn', signals: [[/\bsega\s*saturn\b/i, 120], [/\bsaturn\b/i, 90]] },
  { platform: 'Dreamcast', category: 'dreamcast', label: 'Dreamcast', family: 'dreamcast', signals: [[/\bdreamcast\b/i, 120]] }
];

const PLATFORM_BY_NAME = new Map(PLATFORM_DEFS.map((def) => [def.platform, def]));
const NINTENDO_PLATFORMS = new Set([
  'GameCube', 'NES', 'SNES', 'N64', 'GBA SP', 'GBA', 'GBC', 'Game Boy',
  'Wii U', '3DS', 'DS', 'Wii', 'Switch'
]);

function normalize(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function strongestHitForDef(text, def) {
  let best = null;
  for (const [pattern, strength] of def.signals) {
    const match = text.match(pattern);
    if (!match || match.index == null) continue;
    const hit = { def, strength, length: match[0].length, index: match.index, text: match[0] };
    if (!best || hit.strength > best.strength || (hit.strength === best.strength && hit.length > best.length)) best = hit;
  }
  return best;
}

export function resolveVintedPlatformEvidence(value) {
  const text = normalize(value);
  if (!text) return { def: null, ambiguous: false, matches: [] };

  const matches = PLATFORM_DEFS
    .map((def) => strongestHitForDef(text, def))
    .filter(Boolean)
    .sort((a, b) => b.strength - a.strength || b.length - a.length || b.index - a.index);

  if (!matches.length) return { def: null, ambiguous: false, matches: [] };
  const top = matches[0];
  const competitor = matches.find((hit) => hit.def.family !== top.def.family && hit.strength >= top.strength - 25);
  if (competitor) return { def: null, ambiguous: true, matches };
  return { def: top.def, ambiguous: false, matches };
}

export function vintedPlatformDef(platform) {
  return PLATFORM_BY_NAME.get(String(platform ?? '')) ?? null;
}

export function isNintendoVintedPlatform(platform) {
  return NINTENDO_PLATFORMS.has(String(platform ?? ''));
}

function correctedCategory(triage, def) {
  const category = String(triage?.category ?? '');
  if (category.startsWith('zelda-') && isNintendoVintedPlatform(def.platform)) return `zelda-${def.category}`;
  if (category === 'bundle' || category === 'magic-bulk' || category === 'console-lead') return category;
  return def.category;
}

function correctedLabel(triage, def) {
  const category = String(triage?.category ?? '');
  if (category.startsWith('zelda-') && isNintendoVintedPlatform(def.platform)) return `Zelda ${def.label}`;
  if (category === 'bundle') return `${def.label} bundle`;
  if (category === 'console-lead') return `${def.label} cheap console lead`;
  if (category === 'magic-bulk') return triage?.label ?? 'Magic bulk / collection';
  return def.label;
}

export function correctVintedTriagePlatform(triage, def, { source = 'title' } = {}) {
  if (!triage || !def) return triage;
  const before = String(triage.platform ?? '');
  const after = def.platform;
  const warnings = (Array.isArray(triage.warnings) ? triage.warnings : [])
    .filter((warning) => !/platform inferred from search|inferred from .*search|confirm exact system/i.test(String(warning)));
  const reasons = Array.isArray(triage.reasons) ? [...triage.reasons] : [];
  const reason = before && before !== after
    ? `Platform corrected from ${before} to ${after} using ${source} evidence`
    : `${after} is explicit in ${source} evidence`;
  if (!reasons.includes(reason)) reasons.push(reason);

  return {
    ...triage,
    category: correctedCategory(triage, def),
    label: correctedLabel(triage, def),
    platform: after,
    confidence: 'high',
    reasons,
    warnings
  };
}

export function correctVintedCandidatePlatformFromTitle(candidate) {
  if (!candidate?.triage) return candidate;
  const resolved = resolveVintedPlatformEvidence(candidate.title);
  if (!resolved.def) return candidate;
  const corrected = correctVintedTriagePlatform(candidate.triage, resolved.def, { source: 'title' });
  if (corrected === candidate.triage) return candidate;
  return { ...candidate, triage: corrected };
}

export function resolveVintedVisualPlatform(components) {
  const defs = [];
  for (const component of Array.isArray(components) ? components : []) {
    if (Number(component?.confidence ?? 0) < 0.85) continue;
    const resolved = resolveVintedPlatformEvidence(component?.label ?? component?.title ?? '');
    if (resolved.def) defs.push(resolved.def);
  }
  if (!defs.length) return null;
  const unique = new Map(defs.map((def) => [def.platform, def]));
  return unique.size === 1 ? [...unique.values()][0] : null;
}

export { PLATFORM_DEFS as VINTED_PLATFORM_EVIDENCE_DEFS };
