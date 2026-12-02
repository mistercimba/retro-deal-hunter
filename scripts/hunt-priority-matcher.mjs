import { normalizeHuntPrioritiesSnapshot } from './hunt-priorities.mjs';

const PRIORITY_RANK = Object.freeze({ P1: 0, P2: 1, P3: 2, P4: 3 });
const CONFIDENCE_RANK = Object.freeze({ high: 0, medium: 1, low: 2 });
const PLATFORM_ALIASES = new Map([
  ['ps1', 'PS1'], ['playstation 1', 'PS1'], ['ps one', 'PS1'], ['psone', 'PS1'], ['sony playstation', 'PS1'],
  ['nes', 'NES'], ['nintendo entertainment system', 'NES'],
  ['snes', 'SNES'], ['super nintendo', 'SNES'], ['super nintendo entertainment system', 'SNES'],
  ['n64', 'N64'], ['nintendo 64', 'N64'],
  ['nds', 'NDS'], ['nintendo ds', 'NDS'], ['ds', 'NDS'],
  ['3ds', '3DS'], ['nintendo 3ds', '3DS']
]);

const text = (value) => String(value ?? '').trim();

export function normalizeHuntTitle(value) {
  return text(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[’']/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHuntPlatform(value) {
  const key = normalizeHuntTitle(value);
  return PLATFORM_ALIASES.get(key) ?? null;
}

function normalizeRegion(value) {
  const key = normalizeHuntTitle(value);
  if (!key) return null;
  if (['pal', 'eu', 'europe', 'eur', 'european'].includes(key)) return 'PAL';
  if ([
    'ntsc', 'ntsc u', 'us', 'usa', 'north america',
    'jpn', 'jap', 'japan', 'japanese', 'jp',
    'japao', 'japon', 'japones', 'japonesa', 'japoneses', 'japonesas',
    'japonaise', 'giapponese', 'ntsc j', 'ntscj'
  ].includes(key)) return 'NON_PAL';
  return null;
}

function maskIdentityPhrases(value, names) {
  const tokens = normalizeHuntTitle(value).split(' ').filter(Boolean);
  const covered = new Array(tokens.length).fill(false);
  const phrases = names
    .map((name) => normalizeHuntTitle(name).split(' ').filter(Boolean))
    .filter((phrase) => phrase.length > 0);

  for (const phrase of phrases) {
    for (let start = 0; start <= tokens.length - phrase.length; start += 1) {
      if (!phrase.every((token, offset) => tokens[start + offset] === token)) continue;
      for (let index = start; index < start + phrase.length; index += 1) covered[index] = true;
    }
  }

  return tokens.filter((_, index) => !covered[index]).join(' ');
}

const JAPAN_REGION_TOKENS = [
  'jp', 'jpn', 'jap', 'japan', 'japanese', 'japao', 'japon',
  'japones', 'japonesa', 'japoneses', 'japonesas', 'japonaise', 'giapponese'
];
const JAPAN_REGION_PATTERN = new RegExp(`\\b(?:${JAPAN_REGION_TOKENS.join('|')})\\b`);
const NTSC_J_PATTERN = /\bntsc(?:\s+j)?\b|\bntscj\b/;
const JAPAN_MANUFACTURING_PATTERN = /\bmade in (?:jp|jpn|jap|japan|japanese|japao|japon|japones|japonesa|japoneses|japonesas|japonaise|giapponese)\b/g;

function listingRegion(listing, title, target) {
  const fieldRegions = new Set(
    [listing?.identifiedRegion, listing?.region, listing?.marketRegion]
      .map((value) => normalizeRegion(value))
      .filter(Boolean)
  );

  const identityNames = [target?.title, ...(target?.aliases ?? [])].filter(Boolean);
  const normalizedTitle = maskIdentityPhrases(title, identityNames)
    .replace(JAPAN_MANUFACTURING_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const hasPal = normalizedTitle ? /\bpal\b/.test(normalizedTitle) : false;
  const hasNonPal = normalizedTitle
    ? NTSC_J_PATTERN.test(normalizedTitle) || JAPAN_REGION_PATTERN.test(normalizedTitle)
    : false;
  if (fieldRegions.size > 1 || (hasPal && hasNonPal)) {
    return { region: null, source: 'ambiguous-evidence' };
  }

  const titleRegion = hasNonPal ? 'NON_PAL' : hasPal ? 'PAL' : null;
  if (fieldRegions.size === 1) {
    const fieldRegion = [...fieldRegions][0];
    if (titleRegion && titleRegion !== fieldRegion) {
      return { region: null, source: 'ambiguous-evidence' };
    }
    return { region: fieldRegion, source: 'field' };
  }
  if (titleRegion) return { region: titleRegion, source: 'title' };
  return { region: null, source: null };
}

function stripConfirmedPlatformAliases(value, confirmedPlatform, candidateName) {
  const tokens = normalizeHuntTitle(value).split(' ').filter(Boolean);
  const candidateTokens = normalizeHuntTitle(candidateName).split(' ').filter(Boolean);
  if (!tokens.length || !confirmedPlatform || candidateTokens.length !== 1) return tokens.join(' ');

  const candidateToken = candidateTokens[0];
  const aliases = [...PLATFORM_ALIASES.entries()]
    .filter(([, platform]) => platform === confirmedPlatform)
    .map(([alias]) => alias.split(' ').filter(Boolean));

  for (let candidateIndex = 0; candidateIndex < tokens.length; candidateIndex += 1) {
    if (tokens[candidateIndex] !== candidateToken) continue;

    const coveredByPlatformAlias = new Array(tokens.length).fill(false);
    for (let start = 0; start < tokens.length; start += 1) {
      for (const aliasTokens of aliases) {
        const end = start + aliasTokens.length;
        if (end > tokens.length) continue;
        if (candidateIndex >= start && candidateIndex < end) continue;
        if (!aliasTokens.every((token, offset) => tokens[start + offset] === token)) continue;
        for (let index = start; index < end; index += 1) coveredByPlatformAlias[index] = true;
      }
    }

    const residual = tokens.filter((_, index) => index === candidateIndex || !coveredByPlatformAlias[index]);
    if (residual.length === 1 && residual[0] === candidateToken) return residual.join(' ');
  }

  return tokens.join(' ');
}

const ROMAN_IDENTITY_TOKENS = new Set([
  'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x',
  'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'
]);

function isLikelyYearToken(token) {
  if (!/^\d{4}$/.test(token ?? '')) return false;
  const year = Number(token);
  return year >= 1900 && year <= 2099;
}

function isIdentitySequenceToken(token) {
  if (ROMAN_IDENTITY_TOKENS.has(token)) return true;
  return /^\d+$/.test(token ?? '') && !isLikelyYearToken(token);
}

function isNumericOrRomanToken(token) {
  return ROMAN_IDENTITY_TOKENS.has(token) || /^\d+$/.test(token ?? '');
}

function hasNumericOrRomanIdentitySuffix(name) {
  const tokens = normalizeHuntTitle(name).split(' ').filter(Boolean);
  return isNumericOrRomanToken(tokens.at(-1));
}

function titlePhraseBoundaryStatus(listing, candidate, allowBaseTitleDecimalOne) {
  const listingTokens = listing.split(' ').filter(Boolean);
  const candidateTokens = candidate.split(' ').filter(Boolean);
  let foundPhrase = false;

  for (let start = 0; start <= listingTokens.length - candidateTokens.length; start += 1) {
    if (!candidateTokens.every((token, offset) => listingTokens[start + offset] === token)) continue;
    foundPhrase = true;
    const continuationToken = listingTokens[start + candidateTokens.length];
    if (continuationToken === '1' && allowBaseTitleDecimalOne) return 'safe';
    if (!isIdentitySequenceToken(continuationToken)) return 'safe';
  }

  return foundPhrase ? 'identity-continuation' : 'absent';
}

function titleMatch(listingTitle, candidateName, confirmedPlatform, allowBaseTitleDecimalOne) {
  const listing = normalizeHuntTitle(listingTitle);
  const candidate = normalizeHuntTitle(candidateName);
  if (!listing || !candidate) return null;
  if (listing === candidate) return { method: 'exact-title', confidence: 'high' };
  const candidateTokens = candidate.split(' ').filter(Boolean);
  if (candidateTokens.length === 1 && stripConfirmedPlatformAliases(listing, confirmedPlatform, candidate) === candidate) {
    return { method: 'exact-title-after-platform-alias', confidence: 'high' };
  }
  if (candidateTokens.length >= 2) {
    const phraseBoundary = titlePhraseBoundaryStatus(listing, candidate, allowBaseTitleDecimalOne);
    if (phraseBoundary === 'safe') return { method: 'title-phrase', confidence: 'high' };
    if (phraseBoundary === 'identity-continuation') return null;
  }
  if (candidateTokens.length >= 3) {
    const listingTokens = new Set(listing.split(' ').filter(Boolean));
    if (candidateTokens.every((token) => listingTokens.has(token))) {
      return { method: 'exact-token-set', confidence: 'medium' };
    }
  }
  return null;
}

function bestTitleMatch(listingTitle, target, confirmedPlatform) {
  const names = [target.title, ...target.aliases];
  const targetHasNumberedIdentity = names.some((name) => hasNumericOrRomanIdentitySuffix(name));
  const allowBaseTitleDecimalOne = !targetHasNumberedIdentity;
  let best = null;
  for (const name of names) {
    const result = titleMatch(listingTitle, name, confirmedPlatform, allowBaseTitleDecimalOne);
    if (!result) continue;
    const alias = name !== target.title;
    const ranked = { ...result, name, alias };
    if (!best || CONFIDENCE_RANK[ranked.confidence] < CONFIDENCE_RANK[best.confidence]) best = ranked;
    if (ranked.confidence === 'high' && ranked.method === 'exact-title') break;
  }
  return best;
}

function listingPlatform(listing) {
  for (const value of [listing?.identifiedPlatform, listing?.platform, listing?.console]) {
    if (!text(value)) continue;
    return normalizeHuntPlatform(value);
  }
  return null;
}

function downgradeConfidence(value) {
  return value === 'high' ? 'medium' : 'low';
}

export function createHuntPriorityMatcher(snapshot, options = {}) {
  const normalized = normalizeHuntPrioritiesSnapshot(snapshot);
  const includeManual = options.includeManual === true;
  const compiled = normalized.targets
    .filter((target) => includeManual || (target.state === 'active' && target.matchingMode === 'automatic'))
    .map((target) => ({ ...target, normalizedPlatform: normalizeHuntPlatform(target.platform) }));

  return function matchHuntPriorities(listing) {
    const platform = listingPlatform(listing);
    const title = text(listing?.title);
    if (!platform || !title) return [];
    const results = [];

    for (const target of compiled) {
      if (target.normalizedPlatform !== platform) continue;
      const targetRegion = normalizeRegion(target.region);
      const matched = bestTitleMatch(title, target, platform);
      if (!matched) continue;
      const regionEvidence = listingRegion(listing, title, target);
      if (targetRegion === 'PAL' && regionEvidence.region === 'NON_PAL') continue;

      let matchConfidence = matched.confidence;
      const reasons = ['platform-compatible', matched.method];
      if (matched.alias) reasons.push('alias');
      if (targetRegion === 'PAL') {
        if (regionEvidence.region === 'PAL') {
          reasons.push('region-compatible');
          if (regionEvidence.source === 'title') reasons.push('region-from-title');
        } else if (!regionEvidence.region) {
          reasons.push(regionEvidence.source === 'ambiguous-evidence' ? 'region-ambiguous' : 'region-unverified');
          matchConfidence = downgradeConfidence(matchConfidence);
        }
      }
      if (String(target.confidence ?? '').toLowerCase().includes('low')) {
        matchConfidence = 'low';
        reasons.push('target-low-confidence');
      }

      results.push({
        targetId: target.id,
        priority: target.priority,
        state: target.state,
        targetType: target.targetType,
        rolloutPhase: target.rolloutPhase,
        matchingMode: target.matchingMode,
        matchConfidence,
        matchReasons: reasons,
        matchedName: matched.name,
        fulfillment: target.fulfillment,
        region: target.region,
        conditions: target.conditions
      });
    }

    return results.sort((a, b) => {
      const pa = PRIORITY_RANK[a.priority] ?? 99;
      const pb = PRIORITY_RANK[b.priority] ?? 99;
      if (pa !== pb) return pa - pb;
      const ca = CONFIDENCE_RANK[a.matchConfidence] ?? 99;
      const cb = CONFIDENCE_RANK[b.matchConfidence] ?? 99;
      if (ca !== cb) return ca - cb;
      return a.targetId.localeCompare(b.targetId);
    });
  };
}
