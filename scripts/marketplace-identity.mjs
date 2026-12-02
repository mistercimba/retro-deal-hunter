export const MARKETPLACE_IDENTITY_POLICY_VERSION = 'identity-v1';

export const IDENTITY_STATUS = Object.freeze({
  CONFIRMED: 'confirmed',
  UNRESOLVED: 'unresolved',
  MISMATCH: 'mismatch'
});

const PLATFORM_RULES = [
  ['Xbox Series', /\bxbox\s+series\s+[sx]\b/i],
  ['Xbox One', /\bxbox\s+one\b/i],
  ['Xbox 360', /\bxbox\s*360\b/i],
  ['Xbox', /\bxbox\b/i],
  ['PS5', /\b(?:ps\s*5|playstation\s*5)\b/i],
  ['PS4', /\b(?:ps\s*4|playstation\s*4)\b/i],
  ['PS3', /\b(?:ps\s*3|playstation\s*3)\b/i],
  ['PS2', /\b(?:ps\s*2|playstation\s*2)\b/i],
  ['PS1', /\b(?:ps\s*1|playstation\s*1|playstation\s*one)\b/i],
  ['PSP', /\bpsp\b/i],
  ['Vita', /\b(?:ps\s*vita|playstation\s*vita|vita)\b/i],
  ['GameCube', /\b(?:game\s*cube|gamecube)\b/i],
  ['Wii U', /\bwii\s*u\b/i],
  ['Wii', /\bwii\b/i],
  ['Switch', /\b(?:nintendo\s+)?switch(?:\s+oled|\s+lite)?\b/i],
  ['3DS', /\b(?:new\s+)?(?:nintendo\s+)?3ds(?:\s+xl)?\b/i],
  ['DS', /\b(?:nintendo\s+)?ds(?:\s+lite|\s+xl)?\b/i],
  ['GBA SP', /\b(?:gba\s*sp|game\s*boy\s*advance\s*sp)\b/i],
  ['GBA', /\b(?:gba|game\s*boy\s*advance)\b/i],
  ['GBC', /\b(?:gbc|game\s*boy\s*colou?r)\b/i],
  ['Game Boy', /\bgame\s*boy\b/i],
  ['N64', /\b(?:n64|nintendo\s*64)\b/i],
  ['SNES', /\b(?:snes|super\s+nintendo(?:\s+entertainment\s+system)?)\b/i],
  ['NES', /\b(?:nes|nintendo\s+entertainment\s+system)\b/i],
  ['Dreamcast', /\bdreamcast\b/i],
  ['Saturn', /\b(?:sega\s+)?saturn\b/i],
  ['Mega-CD', /\bmega[\s-]*cd\b/i],
  ['Mega Drive', /\bmega\s*drive\b/i],
  ['Master System', /\bmaster\s*system\b/i]
];

const GENERIC_IDENTITY_TOKENS = new Set([
  'a', 'an', 'and', 'com', 'da', 'das', 'de', 'do', 'dos', 'edicao', 'edition', 'game', 'games', 'jogo', 'jogos',
  'nintendo', 'of', 'original', 'pal', 'para', 'playstation', 'sega', 'sony', 'the', 'xbox',
  'ps1', 'ps2', 'ps3', 'ps4', 'ps5', 'psp', 'vita', 'gamecube', 'cube', 'wii', 'switch', 'ds', '3ds', 'gba', 'gbc',
  'nes', 'snes', 'n64', 'console', 'consola'
]);

function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeMarketplacePlatform(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  for (const [platform, pattern] of PLATFORM_RULES) {
    if (pattern.test(raw)) return platform;
  }
  return raw;
}

export function inferExplicitMarketplacePlatform(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  for (const [platform, pattern] of PLATFORM_RULES) {
    if (pattern.test(raw)) return platform;
  }
  return null;
}

function identityTokens(value) {
  return normalizeText(value).split(' ')
    .filter((token) => token.length > 1 && !GENERIC_IDENTITY_TOKENS.has(token));
}

function tokenF1(leftValue, rightValue) {
  const left = new Set(identityTokens(leftValue));
  const right = new Set(identityTokens(rightValue));
  if (!left.size || !right.size) return null;
  let overlap = 0;
  for (const token of left) if (right.has(token)) overlap += 1;
  if (!overlap) return 0;
  const precision = overlap / right.size;
  const recall = overlap / left.size;
  return (2 * precision * recall) / (precision + recall);
}

function distinctHighConfidenceVisualIdentities(findings = []) {
  const byIdentity = new Map();
  for (const finding of findings) {
    if (!finding || !['game', 'console'].includes(String(finding.type ?? '').toLowerCase())) continue;
    const confidence = Number(finding.confidence);
    if (!Number.isFinite(confidence) || confidence < 0.85 || finding.excluded === true) continue;
    const label = String(finding.label ?? '').trim();
    if (!label) continue;
    const platform = normalizeMarketplacePlatform(finding.platform)
      ?? inferExplicitMarketplacePlatform(label);
    const key = `${String(finding.type).toLowerCase()}|${normalizeText(label)}|${normalizeText(platform)}`;
    const previous = byIdentity.get(key);
    if (!previous || confidence > previous.confidence) {
      byIdentity.set(key, {
        type: String(finding.type).toLowerCase(),
        title: label,
        platform,
        edition: String(finding.edition ?? '').trim() || null,
        region: String(finding.region ?? '').trim() || null,
        confidence
      });
    }
  }
  return [...byIdentity.values()];
}

export function summarizeMarketplaceIdentity({
  advertisedTitle = '',
  advertisedPlatform = null,
  visualFindings = [],
  isBundle = false
} = {}) {
  const explicitAdvertisedPlatform = normalizeMarketplacePlatform(advertisedPlatform)
    ?? inferExplicitMarketplacePlatform(advertisedTitle);
  const visualIdentities = distinctHighConfidenceVisualIdentities(visualFindings);

  const base = {
    policyVersion: MARKETPLACE_IDENTITY_POLICY_VERSION,
    advertisedTitle: String(advertisedTitle ?? '').trim(),
    advertisedPlatform: explicitAdvertisedPlatform,
    visualTitle: null,
    visualPlatform: null,
    visualEdition: null,
    visualRegion: null,
    visualConfidence: null,
    status: IDENTITY_STATUS.UNRESOLVED,
    reasons: []
  };

  // Multi-item photo evidence is not a single-listing identity claim. Bundle
  // reconciliation belongs to component-level parsing, not this hard gate.
  if (isBundle || visualIdentities.length !== 1) return base;

  const visual = visualIdentities[0];
  base.visualTitle = visual.title;
  base.visualPlatform = visual.platform;
  base.visualEdition = visual.edition;
  base.visualRegion = visual.region;
  base.visualConfidence = visual.confidence;

  if (explicitAdvertisedPlatform && visual.platform && explicitAdvertisedPlatform !== visual.platform) {
    base.reasons.push({
      type: 'platform-mismatch',
      advertised: explicitAdvertisedPlatform,
      visual: visual.platform
    });
  }

  const advertisedTokens = identityTokens(advertisedTitle);
  const visualTokens = identityTokens(visual.title);
  const similarity = tokenF1(advertisedTitle, visual.title);
  const advertisedHasIdentity = advertisedTokens.length >= 2;
  const visualHasIdentity = visualTokens.length >= 2;
  if (advertisedHasIdentity && visualHasIdentity && similarity !== null && similarity < 0.25) {
    base.reasons.push({
      type: 'title-mismatch',
      advertised: String(advertisedTitle ?? '').trim(),
      visual: visual.title,
      similarity: Number(similarity.toFixed(3))
    });
  }

  if (base.reasons.length) {
    base.status = IDENTITY_STATUS.MISMATCH;
    return base;
  }

  const titleConfirmed = advertisedHasIdentity && visualHasIdentity && similarity !== null && similarity >= 0.5;
  const platformConfirmed = Boolean(explicitAdvertisedPlatform && visual.platform && explicitAdvertisedPlatform === visual.platform);
  if (titleConfirmed || platformConfirmed) base.status = IDENTITY_STATUS.CONFIRMED;
  return base;
}

export function hasMarketplaceMetadataMismatch(evidence) {
  return evidence?.identityStatus === IDENTITY_STATUS.MISMATCH
    || evidence?.identity?.status === IDENTITY_STATUS.MISMATCH;
}
