import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { atomicWriteJson } from './atomic-write.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const FAMILY_TARGETS = {
  nintendo: /\b(?:zelda|game\s*cube|gamecube|nintendo\s*64|n64|snes|nes)\b/i,
  playstation: /\b(?:playstation\s*2|ps2|playstation\s*1|ps1)\b/i,
  handheld: /\b(?:game\s*boy|gameboy|gba|nintendo\s*ds|nds|3ds|wii|sega|mega\s*drive|dreamcast|saturn)\b/i
};
const STRICT_CONTIGUOUS = /(?:^|\.\.\.\s*)(?<title>[^.]{4,160}?)\.\s*(?<condition>Usado|Novo|Recondicionado|Como novo)\.\s*(?<price>[0-9][0-9., ]*\s*€)\.\s*(?<location>[^.]{2,140}?)\.\s*Hoje\s+às\s+(?<time>(?:[01]?\d|2[0-3]):[0-5]\d)\b/giu;
const IDENTITY_STOPWORDS = new Set(['a', 'as', 'com', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'o', 'os', 'para']);

export const OLX_SERP_AGGREGATE_SHADOW_VERSION = 2;
export const OLX_AGGREGATE_IDENTITY_RESOLUTION_VERSION = 'aggregate-canonical-v1';
export const DEFAULT_AGGREGATE_SHADOW_RETENTION_DAYS = 14;
export const DEFAULT_AGGREGATE_SHADOW_MAX_ENTRIES = 1000;
export const DEFAULT_AGGREGATE_IDENTITY_WINDOW_HOURS = 7 * 24;

function normalizeText(value = '') {
  return String(value).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeIdentityText(value = '') {
  return normalizeText(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bnitendo\b/g, 'nintendo')
    .replace(/\bgame\s*boy\b/g, 'gameboy')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function identityTokens(value = '') {
  return normalizeIdentityText(value)
    .split(' ')
    .filter((token) => token && !IDENTITY_STOPWORDS.has(token));
}

function titleIdentitySimilarity(left, right) {
  const normalizedLeft = normalizeIdentityText(left);
  const normalizedRight = normalizeIdentityText(right);
  if (!normalizedLeft || !normalizedRight) return { score: 0, jaccard: 0, containment: 0, exact: false };
  if (normalizedLeft === normalizedRight) return { score: 1, jaccard: 1, containment: 1, exact: true };

  const leftTokens = new Set(identityTokens(left));
  const rightTokens = new Set(identityTokens(right));
  if (!leftTokens.size || !rightTokens.size) return { score: 0, jaccard: 0, containment: 0, exact: false };
  const shared = [...leftTokens].filter((token) => rightTokens.has(token)).length;
  const union = new Set([...leftTokens, ...rightTokens]).size;
  const jaccard = union ? shared / union : 0;
  const containment = shared / Math.min(leftTokens.size, rightTokens.size);
  const score = Math.max(jaccard, containment >= 1 && Math.min(leftTokens.size, rightTokens.size) >= 2 ? 0.9 : 0);
  return { score, jaccard, containment, exact: false };
}

function parseEuro(value) {
  const normalized = normalizeText(value)
    .replace(/\s*€\s*$/, '')
    .replace(/\s/g, '')
    .replace(/\.(?=\d{3}(?:\D|$))/g, '')
    .replace(',', '.');
  const number = Number(normalized);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function familyTargetRegex(queryFamily = '') {
  const value = normalizeText(queryFamily).toLowerCase();
  if (value.includes('nintendo')) return FAMILY_TARGETS.nintendo;
  if (value.includes('playstation')) return FAMILY_TARGETS.playstation;
  if (value.includes('handheld') || value.includes('sega') || value.includes('wii')) return FAMILY_TARGETS.handheld;
  return null;
}

function countMatches(text, regex) {
  return [...String(text).matchAll(regex)].length;
}

function leadKey({ queryFamily, title, price, location, clockTime }) {
  const material = [queryFamily, title, price, location, clockTime]
    .map((value) => normalizeText(value).toLowerCase())
    .join('|');
  return createHash('sha256').update(material).digest('hex').slice(0, 20);
}

export function parseStrictCategorySnippetLeads({
  snippet,
  aggregationUrl = null,
  queryFamily = null,
  queryKey = null,
  observedAt = new Date().toISOString()
} = {}) {
  const text = normalizeText(snippet);
  if (!text) return { leads: [], rejectedReason: 'empty-snippet' };

  const todayCount = countMatches(text, /\bHoje\s+às\s+(?:[01]?\d|2[0-3]):[0-5]\d\b/giu);
  const priceCount = countMatches(text, /\b[0-9][0-9., ]*\s*€/gu);
  if (todayCount !== 1) return { leads: [], rejectedReason: 'ambiguous-today-count', todayCount, priceCount };
  if (priceCount !== 1) return { leads: [], rejectedReason: 'ambiguous-price-count', todayCount, priceCount };

  const matches = [...text.matchAll(STRICT_CONTIGUOUS)];
  if (matches.length !== 1) {
    return {
      leads: [],
      rejectedReason: matches.length ? 'multiple-strict-matches' : 'no-strict-contiguous-match',
      todayCount,
      priceCount
    };
  }

  const match = matches[0].groups;
  const title = normalizeText(match.title);
  const condition = normalizeText(match.condition);
  const price = parseEuro(match.price);
  const location = normalizeText(match.location);
  const clockTime = normalizeText(match.time);
  if (!title || price == null || !location || !clockTime) {
    return { leads: [], rejectedReason: 'invalid-strict-fields', todayCount, priceCount };
  }

  const target = familyTargetRegex(queryFamily);
  if (target && !target.test(title)) {
    return {
      leads: [],
      rejectedReason: 'title-outside-query-family',
      todayCount,
      priceCount,
      extractedTitle: title
    };
  }

  return {
    leads: [{
      leadKey: leadKey({ queryFamily, title, price, location, clockTime }),
      confidence: 'strict-contiguous-v1',
      queryFamily,
      queryKey,
      title,
      condition,
      price,
      location,
      clockTime,
      observedAt,
      aggregationUrl,
      listingId: null,
      detailUrl: null,
      source: 'google-category-snippet'
    }],
    rejectedReason: null,
    todayCount,
    priceCount
  };
}

async function readShadowState(file) {
  try {
    return {
      exists: true,
      state: JSON.parse(await fs.readFile(file, 'utf8'))
    };
  } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, state: null };
    throw error;
  }
}

function normalizedExistingItems(state) {
  return Array.isArray(state?.items) ? state.items.filter((item) => item?.leadKey) : [];
}

export function mergeOlxAggregateShadowState(existingState, observations, {
  observedAt = new Date().toISOString(),
  retentionDays = DEFAULT_AGGREGATE_SHADOW_RETENTION_DAYS,
  maxEntries = DEFAULT_AGGREGATE_SHADOW_MAX_ENTRIES
} = {}) {
  const now = new Date(observedAt);
  if (!Number.isFinite(now.getTime())) throw new Error(`Invalid OLX aggregate shadow observedAt: ${observedAt}`);
  const safeRetentionDays = Math.max(1, Math.trunc(Number(retentionDays) || DEFAULT_AGGREGATE_SHADOW_RETENTION_DAYS));
  const safeMaxEntries = Math.max(1, Math.trunc(Number(maxEntries) || DEFAULT_AGGREGATE_SHADOW_MAX_ENTRIES));
  const cutoffMs = now.getTime() - safeRetentionDays * DAY_MS;

  const existingItems = normalizedExistingItems(existingState);
  const retainedExisting = existingItems.filter((item) => {
    const stamp = new Date(item?.lastSeenAt ?? item?.firstSeenAt ?? 0).getTime();
    return Number.isFinite(stamp) && stamp >= cutoffMs;
  });
  const expiredCount = existingItems.length - retainedExisting.length;
  const byKey = new Map(retainedExisting.map((item) => [item.leadKey, { ...item }]));
  let newCount = 0;
  let repeatCount = 0;

  for (const observation of observations ?? []) {
    if (!observation?.leadKey) continue;
    const previous = byKey.get(observation.leadKey);
    if (previous) repeatCount += 1;
    else newCount += 1;
    byKey.set(observation.leadKey, {
      leadKey: observation.leadKey,
      source: 'google-category-snippet',
      listingId: previous?.listingId ?? null,
      detailUrl: previous?.detailUrl ?? null,
      identityResolution: previous?.identityResolution ?? null,
      queryFamily: observation.queryFamily ?? previous?.queryFamily ?? null,
      queryKey: observation.queryKey ?? previous?.queryKey ?? null,
      title: observation.title ?? previous?.title ?? null,
      condition: observation.condition ?? previous?.condition ?? null,
      price: Number(observation.price) || previous?.price || null,
      location: observation.location ?? previous?.location ?? null,
      clockTime: observation.clockTime ?? previous?.clockTime ?? null,
      aggregationUrl: observation.aggregationUrl ?? previous?.aggregationUrl ?? null,
      platform: observation.platform ?? previous?.platform ?? null,
      evidenceType: observation.evidenceType ?? previous?.evidenceType ?? null,
      evidenceConfidence: observation.evidenceConfidence ?? previous?.evidenceConfidence ?? null,
      firstSeenAt: previous?.firstSeenAt ?? observedAt,
      lastSeenAt: observedAt,
      observationCount: Math.max(0, Number(previous?.observationCount) || 0) + 1
    });
  }

  const beforeCap = [...byKey.values()].sort((a, b) => {
    const timeDiff = new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime();
    return timeDiff || String(a.leadKey).localeCompare(String(b.leadKey));
  });
  const items = beforeCap.slice(0, safeMaxEntries);
  const cappedCount = Math.max(0, beforeCap.length - items.length);

  return {
    state: {
      version: OLX_SERP_AGGREGATE_SHADOW_VERSION,
      generatedAt: observedAt,
      retentionDays: safeRetentionDays,
      maxEntries: safeMaxEntries,
      items
    },
    stats: {
      newCount,
      repeatCount,
      expiredCount,
      cappedCount,
      retainedCount: items.length
    }
  };
}

function incrementCounter(target, key) {
  if (!key) return;
  target[key] = (target[key] || 0) + 1;
}

function canonicalCandidate(observation, evidenceFilter) {
  if (!observation?.listingId || !observation?.url || !observation?.title || Number(observation?.price) <= 0) return null;
  const evidence = evidenceFilter({
    title: observation.title,
    price: observation.price,
    currency: 'EUR',
    url: observation.url,
    matches: []
  });
  if (!evidence?.accepted) return null;
  return {
    ...observation,
    price: Number(observation.price),
    platform: observation.platform ?? evidence.platform ?? null,
    location: normalizeText(observation.location ?? '') || null
  };
}

function identityWindowCompatible(lead, candidate, windowHours) {
  const firstSeen = new Date(lead?.firstSeenAt ?? 0).getTime();
  const lastSeen = new Date(lead?.lastSeenAt ?? lead?.firstSeenAt ?? 0).getTime();
  const candidateSeen = new Date(candidate?.observedAt ?? 0).getTime();
  if (![firstSeen, lastSeen, candidateSeen].every(Number.isFinite)) return false;
  const beforeAllowanceMs = 24 * HOUR_MS;
  const afterAllowanceMs = windowHours * HOUR_MS;
  return candidateSeen >= firstSeen - beforeAllowanceMs && candidateSeen <= lastSeen + afterAllowanceMs;
}

function platformIdentityEvidence(lead, candidate) {
  const leadPlatform = normalizeIdentityText(lead?.platform ?? '');
  const candidatePlatform = normalizeIdentityText(candidate?.platform ?? '');
  if (leadPlatform && candidatePlatform) {
    return { compatible: leadPlatform === candidatePlatform, exact: leadPlatform === candidatePlatform, known: true };
  }
  if (leadPlatform && !candidatePlatform) return { compatible: false, exact: false, known: false };
  return { compatible: true, exact: false, known: false };
}

function locationIdentityEvidence(lead, candidate) {
  const leadLocation = normalizeIdentityText(lead?.location ?? '');
  const candidateLocation = normalizeIdentityText(candidate?.location ?? '');
  if (!leadLocation || !candidateLocation) return { compatible: true, exact: false, known: false };
  return { compatible: leadLocation === candidateLocation, exact: leadLocation === candidateLocation, known: true };
}

function scoreIdentityCandidate(lead, candidate, windowHours) {
  if (lead?.queryFamily && candidate?.queryFamily && lead.queryFamily !== candidate.queryFamily) return null;
  if (Math.abs(Number(lead?.price) - Number(candidate?.price)) > 0.009) return null;
  if (!identityWindowCompatible(lead, candidate, windowHours)) return null;

  const title = titleIdentitySimilarity(lead?.title, candidate?.title);
  if (title.score < 0.8 || title.containment < 0.8) return null;

  const platform = platformIdentityEvidence(lead, candidate);
  if (!platform.compatible) return null;
  const location = locationIdentityEvidence(lead, candidate);
  if (!location.compatible) return null;

  // A title + exact price alone is too weak for identity promotion. Require either
  // exact platform corroboration or exact location corroboration in the first shadow version.
  if (!platform.exact && !location.exact) return null;

  const candidateSeenMs = new Date(candidate.observedAt).getTime();
  const firstSeenMs = new Date(lead.firstSeenAt).getTime();
  const leadTimeMs = Math.max(0, candidateSeenMs - firstSeenMs);
  return {
    candidate,
    title,
    platform,
    location,
    leadTimeMs
  };
}

export function resolveOlxAggregateShadowIdentities(existingState, canonicalObservations, {
  evidenceFilter,
  observedAt = new Date().toISOString(),
  identityWindowHours = DEFAULT_AGGREGATE_IDENTITY_WINDOW_HOURS
} = {}) {
  if (typeof evidenceFilter !== 'function') throw new Error('Missing OLX aggregate identity evidenceFilter');
  const safeWindowHours = Math.max(1, Number(identityWindowHours) || DEFAULT_AGGREGATE_IDENTITY_WINDOW_HOURS);
  const canonicalById = new Map();
  for (const observation of canonicalObservations ?? []) {
    const candidate = canonicalCandidate(observation, evidenceFilter);
    if (candidate) canonicalById.set(candidate.listingId, candidate);
  }
  const candidates = [...canonicalById.values()];
  const items = normalizedExistingItems(existingState).map((item) => ({ ...item }));
  let resolvedCount = 0;
  let ambiguousCount = 0;
  let unresolvedCount = 0;
  const leadTimesMs = [];

  for (const item of items) {
    if (item.listingId && item.detailUrl) continue;
    const matches = candidates
      .map((candidate) => scoreIdentityCandidate(item, candidate, safeWindowHours))
      .filter(Boolean)
      .sort((a, b) => b.title.score - a.title.score || a.leadTimeMs - b.leadTimeMs || String(a.candidate.listingId).localeCompare(String(b.candidate.listingId)));

    if (matches.length === 0) {
      unresolvedCount += 1;
      continue;
    }
    if (matches.length !== 1) {
      ambiguousCount += 1;
      continue;
    }

    const match = matches[0];
    item.listingId = match.candidate.listingId;
    item.detailUrl = match.candidate.url;
    item.identityResolution = {
      version: OLX_AGGREGATE_IDENTITY_RESOLUTION_VERSION,
      status: 'resolved',
      resolvedAt: observedAt,
      canonicalObservedAt: match.candidate.observedAt ?? null,
      candidateTitle: match.candidate.title,
      candidatePrice: match.candidate.price,
      candidatePlatform: match.candidate.platform ?? null,
      candidateLocation: match.candidate.location ?? null,
      queryFamilyMatched: !item.queryFamily || !match.candidate.queryFamily || item.queryFamily === match.candidate.queryFamily,
      titleScore: Number(match.title.score.toFixed(4)),
      titleExact: match.title.exact,
      priceExact: true,
      platformExact: match.platform.exact,
      locationExact: match.location.exact,
      leadTimeMs: match.leadTimeMs
    };
    leadTimesMs.push(match.leadTimeMs);
    resolvedCount += 1;
  }

  return {
    state: {
      ...(existingState ?? {}),
      version: OLX_SERP_AGGREGATE_SHADOW_VERSION,
      generatedAt: resolvedCount > 0 ? observedAt : existingState?.generatedAt ?? observedAt,
      items
    },
    stats: {
      candidateObservationCount: candidates.length,
      consideredLeadCount: items.filter((item) => !item?.identityResolution || item.identityResolution.status !== 'resolved').length + resolvedCount,
      resolvedCount,
      ambiguousCount,
      unresolvedCount,
      leadTimesMs
    }
  };
}

export async function resolveOlxAggregateShadowState({
  statePath,
  canonicalObservations = [],
  evidenceFilter,
  observedAt = new Date().toISOString(),
  identityWindowHours = DEFAULT_AGGREGATE_IDENTITY_WINDOW_HOURS
} = {}) {
  if (!statePath) throw new Error('Missing OLX aggregate shadow statePath');
  const existing = await readShadowState(statePath);
  if (!existing.exists || !existing.state) {
    return {
      candidateObservationCount: 0,
      consideredLeadCount: 0,
      resolvedCount: 0,
      ambiguousCount: 0,
      unresolvedCount: 0,
      leadTimesMs: []
    };
  }
  const resolved = resolveOlxAggregateShadowIdentities(existing.state, canonicalObservations, {
    evidenceFilter,
    observedAt,
    identityWindowHours
  });
  if (resolved.stats.resolvedCount > 0) await atomicWriteJson(statePath, resolved.state);
  return resolved.stats;
}

export async function processOlxAggregateShadowRows({
  rows = [],
  evidenceFilter,
  observedAt = new Date().toISOString(),
  statePath,
  retentionDays = DEFAULT_AGGREGATE_SHADOW_RETENTION_DAYS,
  maxEntries = DEFAULT_AGGREGATE_SHADOW_MAX_ENTRIES
} = {}) {
  if (!statePath) throw new Error('Missing OLX aggregate shadow statePath');
  if (typeof evidenceFilter !== 'function') throw new Error('Missing OLX aggregate shadow evidenceFilter');

  const strictLeads = [];
  const accepted = [];
  const rejectionCounts = {};

  for (const row of rows) {
    const parsed = parseStrictCategorySnippetLeads({
      snippet: row?.snippet ?? '',
      aggregationUrl: row?.aggregationUrl ?? null,
      queryFamily: row?.queryFamily ?? null,
      queryKey: row?.queryKey ?? null,
      observedAt: row?.observedAt ?? observedAt
    });
    if (parsed.rejectedReason) incrementCounter(rejectionCounts, parsed.rejectedReason);

    for (const lead of parsed.leads) {
      strictLeads.push(lead);
      const evidence = evidenceFilter({
        title: lead.title,
        price: lead.price,
        currency: 'EUR',
        url: lead.aggregationUrl,
        matches: []
      });
      if (!evidence?.accepted) {
        incrementCounter(rejectionCounts, `fresh:${evidence?.reason ?? 'rejected'}`);
        continue;
      }
      accepted.push({
        ...lead,
        platform: evidence.platform ?? null,
        evidenceType: evidence.type ?? null,
        evidenceConfidence: evidence.confidence ?? null
      });
    }
  }

  const existing = await readShadowState(statePath);
  const merged = mergeOlxAggregateShadowState(existing.state, accepted, {
    observedAt,
    retentionDays,
    maxEntries
  });

  if (accepted.length > 0 || merged.stats.expiredCount > 0 || merged.stats.cappedCount > 0) {
    await atomicWriteJson(statePath, merged.state);
  }

  return {
    rawAggregateCount: rows.length,
    strictAggregateCount: strictLeads.length,
    shadowEligibleCount: accepted.length,
    newShadowCount: merged.stats.newCount,
    repeatShadowCount: merged.stats.repeatCount,
    expiredShadowCount: merged.stats.expiredCount,
    cappedShadowCount: merged.stats.cappedCount,
    retainedShadowCount: merged.stats.retainedCount,
    rejectionCounts,
    accepted
  };
}
