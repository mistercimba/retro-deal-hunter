const clean = (value) => String(value ?? '').trim();

const PLATFORM_PATTERNS = [
  ['PS1', /\b(?:playstation\s*(?:1|one)|ps1|psx)\b/i],
  ['PS2', /\b(?:playstation\s*2|ps2)\b/i],
  ['GameCube', /\b(?:game\s*cube|gamecube|ngc)\b/i],
  ['NES', /\b(?:nintendo\s+entertainment\s+system|nes)\b/i],
  ['SNES', /\b(?:super\s+nintendo|snes)\b/i],
  ['N64', /\b(?:nintendo\s*64|n64)\b/i],
  ['GBC', /\b(?:game\s*boy\s*colou?r|gameboy\s*colou?r|gbc)\b/i],
  ['GBA', /\b(?:game\s*boy\s*advance(?:\s*sp)?|gameboy\s*advance(?:\s*sp)?|gba(?:\s*sp)?)\b/i],
  ['Game Boy', /\b(?:game\s*boy|gameboy)\b/i],
  ['3DS', /\b(?:nintendo\s*3ds|3ds)\b/i],
  ['DS', /\b(?:nintendo\s*ds|nds|ds)\b/i],
  ['Wii U', /\b(?:nintendo\s*wii\s*u|wii\s*u)\b/i],
  ['Wii', /\b(?:nintendo\s*wii|wii)\b/i],
  ['Switch', /\b(?:nintendo\s*switch|switch)\b/i]
];

const NEW = /\b(?:sealed|factory\s+sealed|unopened|never\s+opened|nunca\s+abert[oa]|lacrad[oa]|selad[oa]|por\s+abrir|new\s+and\s+sealed)\b/i;
const CIB = /\b(?:cib|complete\s+in\s+box|complet[oa]\s+(?:com\s+)?caixa\s+e\s+manual|caixa\s+e\s+manual|box\s+and\s+manual|with\s+box\s+and\s+manual)\b/i;
const BOXED_NO_MANUAL = /\b(?:sem\s+manual\s*,?\s*caixa|caixa\s+sem\s+manual|box(?:ed)?\s+no\s+manual|without\s+manual)\b/i;
const LOOSE = /\b(?:loose|cart(?:ridge)?\s+only|cartridge\s+only|disc\s+only|disk\s+only|sem\s+caixa|sem\s+box|sem\s+estojo|s[oó]\s+cartucho|apenas\s+cartucho|s[oó]\s+disco|apenas\s+disco)\b/i;
const MEDIA_ABSENT = /\b(?:s[oó]\s+caixa|apenas\s+caixa|caixa\s+vazia|empty\s+box|box\s+only|case\s+only|sem\s+disco|sem\s+disc|sem\s+cartucho|no\s+disc|no\s+cartridge)\b/i;

export function inferComponentPlatform(value, fallback = null) {
  const text = clean(value);
  for (const [platform, pattern] of PLATFORM_PATTERNS) if (pattern.test(text)) return platform;
  return clean(fallback) || null;
}

export function inferComponentCondition(value = '') {
  const text = clean(value);
  if (MEDIA_ABSENT.test(text)) return {
    completeness: 'PackagingOnly', mediaCondition: 'absent', condition: 'Unknown', confidence: 'high'
  };
  if (NEW.test(text)) return {
    completeness: 'New', mediaCondition: 'present', condition: 'New', confidence: 'high'
  };
  if (CIB.test(text)) return {
    completeness: 'CIB', mediaCondition: 'present', condition: 'CIB', confidence: 'high'
  };
  if (BOXED_NO_MANUAL.test(text)) return {
    completeness: 'BoxedNoManual', mediaCondition: 'present', condition: 'BoxedNoManual', confidence: 'high'
  };
  if (LOOSE.test(text)) return {
    completeness: 'Loose', mediaCondition: 'present', condition: 'Loose', confidence: 'high'
  };
  return {
    completeness: 'Unknown', mediaCondition: 'unknown', condition: 'Unknown', confidence: 'low'
  };
}

export function stripComponentConditionSuffix(value = '') {
  let text = clean(value);
  const suffixes = [NEW, CIB, BOXED_NO_MANUAL, LOOSE, MEDIA_ABSENT];
  for (const pattern of suffixes) {
    text = text.replace(new RegExp(`(?:\\s*[-–—,()/|:]?\\s*)${pattern.source}(?:\\s*)$`, 'i'), '').trim();
  }
  return text.replace(/\s+/g, ' ').trim();
}

export function normalizeComponentEvidence(component = {}, fallbackPlatform = null) {
  const rawTitle = clean(component.title ?? component.label ?? component.query);
  if (!rawTitle) return null;
  const inferred = inferComponentCondition(rawTitle);
  const explicitCompleteness = clean(component.completeness);
  const explicitMediaCondition = clean(component.mediaCondition);
  const explicitCondition = clean(component.condition);
  const completeness = explicitCompleteness || inferred.completeness;
  const mediaCondition = explicitMediaCondition || inferred.mediaCondition;
  const condition = explicitCondition || (['New', 'CIB', 'BoxedNoManual', 'Loose'].includes(completeness) ? completeness : inferred.condition);
  const title = stripComponentConditionSuffix(rawTitle) || rawTitle;
  return {
    ...component,
    title,
    platform: inferComponentPlatform(component.platform ?? rawTitle, fallbackPlatform),
    completeness,
    mediaCondition,
    condition,
    confidence: clean(component.confidence) || inferred.confidence,
    quantity: Math.max(1, Number(component.quantity) || 1)
  };
}

export function componentConditionForTarget(target = {}, listingCondition = 'Unknown') {
  const explicit = clean(target.condition ?? target.completeness);
  if (['New', 'CIB', 'BoxedNoManual', 'Loose'].includes(explicit)) return explicit;
  if (target.mediaCondition === 'absent' || explicit === 'PackagingOnly') return 'Unknown';
  return listingCondition;
}

export function componentIsPackagingOnly(target = {}) {
  return target.mediaCondition === 'absent' || target.completeness === 'PackagingOnly';
}
