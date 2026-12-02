import { createHash } from 'node:crypto';
import { SUPPORTED_TITLE_PLATFORM, UNSUPPORTED_TITLE_PLATFORM } from './olx-quality-filter.mjs';
import {
  STRATEGIC_DISCOVERY_QUALIFICATION_VERSION,
  verifiedStrategicDiscoveryEvidence
} from './olx-discovery-evidence.mjs';

export const OLX_REVIEW_QUEUE_VERSION = 1;
export const OLX_DETAIL_RETRY_POLICY_VERSION = 1;
export const DEFAULT_EXHAUSTED_RETRY_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

const AGING_PER_RUN = 35;
const MAX_AGING_BONUS = 350;
const DEFAULT_PRIORITY_SHARE = 0.8;
const DEFAULT_AUDIT_LIMIT = 1;
const STRATEGIC_LANE_MAX = 12;
const STRATEGIC_LANE_SHARE = 0.20;
const STRATEGIC_MIN_PRIORITY = 120;
const STRATEGIC_MIN_SCORE = 40;
const RETRYABLE_STATUSES = new Set([401, 402, 403, 405, 406, 408, 415, 423, 425, 429]);
const MAX_RETRY_ATTEMPTS = 8;
const MAX_RETRY_DELAY_MS = 24 * 60 * 60 * 1000;
const RETRY_BASE_DELAY_MS = 5 * 60 * 1000;

export function normalizeOlxReviewQueue(value) {
  const entries = value?.version === OLX_REVIEW_QUEUE_VERSION && value.entries && typeof value.entries === 'object'
    ? value.entries
    : {};
  return {
    version: OLX_REVIEW_QUEUE_VERSION,
    migrations: {
      persistedCandidates: value?.migrations?.persistedCandidates === true,
      persistedCandidatesAt: value?.migrations?.persistedCandidatesAt ?? null
    },
    entries: { ...entries }
  };
}

function mergeMatches(previous = [], discovered = []) {
  const matches = new Map();
  for (const match of [...previous, ...discovered]) {
    if (!match?.query) continue;
    const old = matches.get(match.query);
    matches.set(match.query, {
      label: match.label || old?.label || 'Other',
      query: match.query,
      priority: Math.max(Number(old?.priority) || 0, Number(match.priority) || 0)
    });
  }
  return [...matches.values()];
}

function normalizedFingerprintText(value) {
  return value == null ? '' : String(value).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt');
}

export function olxObservationFingerprint(card) {
  const stableObservation = [
    normalizedFingerprintText(card?.url),
    normalizedFingerprintText(card?.title),
    Number.isFinite(card?.price) ? String(card.price) : '',
    normalizedFingerprintText(card?.currency).toUpperCase()
  ];
  return createHash('sha256').update(JSON.stringify(stableObservation)).digest('hex');
}

function explicitRetryRequestToken(...sources) {
  for (const source of sources) {
    for (const state of [source, source?.feedback, source?.operatorState]) {
      const token = state?.retryRequestToken ?? state?.retryRequestedAt;
      if (token != null && String(token).trim()) return String(token);
      // Legacy boolean overrides are supported, but their stable token makes
      // them an edge rather than an unlimited supply of retry cycles.
      if (state?.retryRequested === true || state?.forceRetry === true) return 'legacy-boolean-request';
    }
  }
  return null;
}

export function mergeOlxDiscoveries(queueValue, discoveries, discoveredAt = new Date().toISOString(), options = {}) {
  const queue = normalizeOlxReviewQueue(queueValue);
  const policyVersion = options.detailPolicyVersion ?? options.detailParserVersion
    ?? options.retryPolicyVersion ?? OLX_DETAIL_RETRY_POLICY_VERSION;
  const configuredCooldown = Number(options.exhaustedRetryCooldownMs ?? options.retryExhaustedCooldownMs);
  const cooldownMs = Number.isFinite(configuredCooldown) && configuredCooldown >= 0
    ? configuredCooldown : DEFAULT_EXHAUSTED_RETRY_COOLDOWN_MS;
  const discoveredById = new Map(discoveries.filter((item) => item?.id).map((item) => [String(item.id), item]));
  const retryRequests = options.retryRequests ?? {};
  const ids = new Set([...discoveredById.keys(), ...Object.keys(retryRequests)]);
  for (const id of ids) {
    const item = discoveredById.get(id) ?? { id };
    if (!item?.id) continue;
    const old = queue.entries[id];
    if (!old && !discoveredById.has(id)) continue;
    const mergedCard = {
      url: item.url || old?.url,
      title: item.title || old?.title,
      price: Number.isFinite(item.price) ? item.price : old?.price,
      currency: item.currency || old?.currency,
      publicationSignal: item.publicationSignal || old?.publicationSignal
    };
    const observationFingerprint = olxObservationFingerprint(mergedCard);
    // Recompute from persisted card fields so fingerprint-schema changes (such
    // as removing relative publication text) do not look like card changes.
    const previousFingerprint = old ? olxObservationFingerprint(old) : null;
    const observationChanged = previousFingerprint != null && previousFingerprint !== observationFingerprint;
    const policyChanged = old?.detailPolicyVersion != null && old.detailPolicyVersion !== policyVersion;
    const exhaustedAt = Date.parse(old?.retryExhaustedAt || old?.lastFailure?.failedAt || '');
    const cooldownExpired = Number.isFinite(exhaustedAt)
      && Date.parse(discoveredAt) - exhaustedAt >= cooldownMs;
    const retryRequestToken = explicitRetryRequestToken(item, retryRequests[id]);
    const hasNewRetryRequest = retryRequestToken != null
      && retryRequestToken !== old?.consumedRetryRequestToken;
    const reactivated = old?.retryExhausted === true
      && (observationChanged || policyChanged || cooldownExpired || hasNewRetryRequest);
    queue.entries[id] = {
      ...old,
      id,
      url: mergedCard.url,
      // Card observations are useful before detail and are refreshed whenever
      // OLX shows the listing again. Missing fields never erase older evidence.
      title: mergedCard.title,
      price: mergedCard.price,
      currency: mergedCard.currency,
      category: item.category || old?.category,
      location: item.location || old?.location,
      publicationSignal: mergedCard.publicationSignal,
      observationFingerprint,
      detailPolicyVersion: policyVersion,
      searchMatches: mergeMatches(old?.searchMatches, item.matches ?? item.searchMatches),
      firstDiscoveredAt: old?.firstDiscoveredAt || discoveredAt,
      lastDiscoveredAt: discoveredAt,
      retryCount: reactivated ? 0 : Number(old?.retryCount) || 0,
      retryExhausted: reactivated ? false : old?.retryExhausted,
      nextEligibleRetryAt: reactivated ? null : old?.nextEligibleRetryAt,
      lastFailure: reactivated ? null : old?.lastFailure,
      retryExhaustedAt: reactivated ? null : old?.retryExhaustedAt,
      consumedRetryRequestToken: hasNewRetryRequest ? retryRequestToken : old?.consumedRetryRequestToken,
      deferredRuns: Number(old?.deferredRuns) || 0
    };
  }
  return queue;
}

export function bootstrapOlxReviewQueue(queueValue, candidateOutput, migratedAt = new Date().toISOString()) {
  const queue = normalizeOlxReviewQueue(queueValue);
  if (queue.migrations.persistedCandidates) return queue;

  const fallbackDiscoveredAt = candidateOutput?.meta?.generatedAt || migratedAt;
  const backlog = (Array.isArray(candidateOutput?.items) ? candidateOutput.items : [])
    .filter((item) => item?.deferred === true || item?.verdict === 'DEFERRED' || item?.platform === 'Unconfirmed')
    .map((item) => ({
      id: item.id,
      url: item.url,
      matches: (item.searchMatches ?? []).map((match) => ({
        ...match,
        priority: Number(match.priority) || Number(item.priority) || 0
      }))
    }));

  const migrated = mergeOlxDiscoveries(queue, backlog, fallbackDiscoveredAt);
  migrated.migrations.persistedCandidates = true;
  migrated.migrations.persistedCandidatesAt = migratedAt;
  return migrated;
}

function cardSignals(entry) {
  const matches = entry?.searchMatches ?? [];
  const text = `${entry?.title || ''} ${entry?.category || ''}`.toLowerCase();
  const bundle = /\b(lote|lot|bundle|pack|cole[cç][aã]o|conjunto|\d+\s*(?:jogos|games))\b/i.test(text);
  const consoleWithGames = /\b(consola|console)\b/i.test(text) && /\b(jogos|games)\b/i.test(text);
  const rareTarget = /\b(zelda|earthbound|chrono trigger|castlevania|metroid)\b/i.test(text);
  const price = Number(entry?.price);
  const priceScore = Number.isFinite(price) && price > 0
    ? price <= 30 ? 35 : price <= 60 ? 22 : price <= 120 ? 5 : price <= 250 ? -25 : -60
    : 0;
  const accessory = /(?:\b(comando|controller|cabo|adaptador|carregador|charger|case|caixa vazia|manual)\b|\bacess[oó]rios?(?=\s|$))/i.test(text);
  const wanted = /\b(compro|procuro|wanted|buying|troco por)\b/i.test(text);
  const catalogue = /\b(cat[aá]logo|lista (?:com|de) pre[cç]os|ver lista|desde|a partir de|v[aá]rios pre[cç]os|vend(?:a|ido) [aà] unidade|pre[cç]o por (?:unidade|jogo)|cada jogo)\b/i.test(text);
  const clone = /\b(repro|r[eé]plica|clone|clon|bootleg|multicart|game stick|r36s)\b/i.test(text);
  const unsupported = UNSUPPORTED_TITLE_PLATFORM.test(text) && !SUPPORTED_TITLE_PLATFORM.test(text);
  const queryConfidence = matches.reduce((best, match) => {
    const terms = (String(match.query || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])
      .filter((term) => term.length > 2);
    if (!terms.length || !entry?.title) return Math.max(best, 0);
    return Math.max(best, terms.filter((term) => text.includes(term)).length / terms.length);
  }, 0);
  const sourceConfidence = (entry?.title ? 8 : 0) + (Number.isFinite(price) ? 6 : 0) + Math.round(queryConfidence * 5);
  const score = sourceConfidence + (rareTarget ? 75 : 0) + (bundle ? 28 : 0)
    + (consoleWithGames ? 18 : 0) + priceScore - (accessory ? 75 : 0) - (wanted ? 120 : 0)
    - (catalogue ? 55 : 0) - (clone ? 100 : 0) - (unsupported ? 80 : 0);
  return { accessory, catalogue, clone, consoleWithGames, rareTarget, score, text, unsupported, wanted };
}

export function olxQueueScore(entry) {
  return cardSignals(entry).score;
}

// These rules deliberately require positive card evidence. Missing titles and
// other unfamiliar card shapes are uncertainty, not proof that an ad is noise.
export function terminalOlxCardReason(entry) {
  if (!entry?.id || (entry.url != null && !/^https?:\/\//i.test(String(entry.url)))) return 'malformed-card';
  if ((Object.hasOwn(entry, 'title') && entry.title != null && typeof entry.title !== 'string')
    || (Object.hasOwn(entry, 'price') && entry.price != null && !Number.isFinite(entry.price))) return 'malformed-card';
  if (!entry.title?.trim()) return null;

  const signals = cardSignals(entry);
  if (signals.wanted && !/\b(vendo|vende-se|para venda)\b/i.test(signals.text)) return 'wanted-only';
  if (signals.catalogue) return 'per-item-catalogue';
  if (signals.accessory && !signals.consoleWithGames
    && !/\b(jogo|game|consola|console)\b/i.test(signals.text.replace(/\bcase\b/gi, ''))) return 'standalone-accessory';
  if (signals.unsupported) return 'unsupported-platform';
  return null;
}

export function olxQueueTier(entry) {
  if (terminalOlxCardReason(entry)) return 0;
  const signals = cardSignals(entry);
  const hasCardEvidence = Boolean(entry?.title?.trim()) && Number.isFinite(entry?.price);
  if (hasCardEvidence && signals.score >= 60) return 1;
  const deferredRuns = Number(entry?.deferredRuns) || 0;
  if (!entry?.title?.trim() && deferredRuns > 0) return 3;
  if (signals.clone || signals.accessory || signals.catalogue || signals.unsupported || signals.wanted) return 4;
  return 2;
}

export function olxStrategicDiscoveryEvidence(entry) {
  return verifiedStrategicDiscoveryEvidence(entry, {
    tier: olxQueueTier(entry),
    score: olxQueueScore(entry),
    minimumPriority: STRATEGIC_MIN_PRIORITY,
    minimumScore: STRATEGIC_MIN_SCORE
  });
}

export function needsFirstDetailSelection(entry) {
  // detailSelectedAt is written on every first detail selection. The remaining
  // state handles legacy/retry rows where that timestamp was not yet persisted,
  // and prevents a reset retryCount from turning an attempted listing fresh.
  return !entry?.detailSelectedAt
    && !(Number(entry?.retryCount) > 0)
    && !entry?.lastFailure
    && !entry?.nextEligibleRetryAt
    && !entry?.retryExhausted
    && !entry?.retryExhaustedAt;
}

export function refreshOlxStrategicQualifications(queue, now = Date.now()) {
  const qualifiedAt = new Date(now).toISOString();
  for (const entry of Object.values(queue?.entries ?? {})) {
    const qualifies = needsFirstDetailSelection(entry)
      && Boolean(olxStrategicDiscoveryEvidence(entry));
    const currentPolicy = Number(entry.strategicQualificationVersion)
      === STRATEGIC_DISCOVERY_QUALIFICATION_VERSION;
    const hasTimestamp = Number.isFinite(Date.parse(entry.strategicQualifiedSince));
    if (qualifies) {
      if (!currentPolicy || !hasTimestamp) entry.strategicQualifiedSince = qualifiedAt;
      entry.strategicQualificationVersion = STRATEGIC_DISCOVERY_QUALIFICATION_VERSION;
    } else {
      delete entry.strategicQualifiedSince;
      delete entry.strategicQualificationVersion;
    }
  }
  return queue;
}

function strategicAntiComparator(a, b) {
  return String(a.strategicQualifiedSince).localeCompare(String(b.strategicQualifiedSince))
    || String(a.firstDiscoveredAt).localeCompare(String(b.firstDiscoveredAt))
    || String(a.id).localeCompare(String(b.id));
}

function strategicFreshComparator(a, b) {
  const priorityA = Number(olxStrategicDiscoveryEvidence(a)?.priority) || 0;
  const priorityB = Number(olxStrategicDiscoveryEvidence(b)?.priority) || 0;
  return priorityB - priorityA
    || olxQueueScore(b) - olxQueueScore(a)
    || String(a.firstDiscoveredAt).localeCompare(String(b.firstDiscoveredAt))
    || String(a.id).localeCompare(String(b.id));
}

export function selectOlxQueueEntries(queue, limit, now = Date.now(), options = {}) {
  const requested = Math.max(0, Math.trunc(Number(limit) || 0));
  const configuredShare = Number(options.priorityShare);
  const configuredAuditLimit = Number(options.auditLimit);
  const priorityShare = Math.min(1, Math.max(0.51,
    Number.isFinite(configuredShare) ? configuredShare : DEFAULT_PRIORITY_SHARE));
  const auditLimit = Math.max(0, Math.trunc(
    Number.isFinite(configuredAuditLimit) ? configuredAuditLimit : DEFAULT_AUDIT_LIMIT));
  refreshOlxStrategicQualifications(queue, now);

  const tiers = [[], [], [], [], []];
  const eligible = Object.values(queue?.entries ?? {})
    .filter((entry) => !entry?.retryExhausted)
    .filter((entry) => !entry?.nextEligibleRetryAt || Date.parse(entry.nextEligibleRetryAt) <= now);
  for (const entry of eligible) tiers[olxQueueTier(entry)].push(entry);

  const compare = (tier) => (a, b) => {
    // Waiting time is only comparable within a semantic quality tier. It gives
    // deferred opportunities progress without letting audit noise cross tiers.
    const usesAging = tier === 1 || tier >= 3;
    const agingA = usesAging ? Math.min((Number(a.deferredRuns) || 0) * AGING_PER_RUN, MAX_AGING_BONUS) : 0;
    const agingB = usesAging ? Math.min((Number(b.deferredRuns) || 0) * AGING_PER_RUN, MAX_AGING_BONUS) : 0;
    return (olxQueueScore(b) + agingB) - (olxQueueScore(a) + agingA)
      || String(a.firstDiscoveredAt).localeCompare(String(b.firstDiscoveredAt))
      || String(a.id).localeCompare(String(b.id));
  };
  for (let tier = 1; tier <= 4; tier += 1) tiers[tier].sort(compare(tier));

  // Keep the existing Tier-3/4 fairness reservation exact, then compose the
  // Tier-2 share inside the primary capacity without changing its score order.
  const fairnessCapacity = requested - Math.ceil(requested * priorityShare);
  const fairness = [...tiers[3], ...tiers[4].slice(0, auditLimit)].slice(0, fairnessCapacity);
  const primaryCapacity = requested - fairness.length;
  const qualified = tiers[2].filter((entry) => needsFirstDetailSelection(entry)
    && olxStrategicDiscoveryEvidence(entry));

  // When Tier 1 would consume every requested detail slot, give one slot to
  // verified strategic Tier 2 work if an eligible candidate exists. This is
  // demand-driven: with no qualified candidate the full capacity stays with
  // Tier 1. The normal Tier-2 lane calculation remains unchanged otherwise.
  const saturatedStrategicSlot = primaryCapacity > 0
    && tiers[1].length >= primaryCapacity
    && qualified.length > 0
    ? 1 : 0;
  const tier1Selected = tiers[1].slice(0, primaryCapacity - saturatedStrategicSlot);
  const tier2Capacity = Math.max(0, primaryCapacity - tier1Selected.length);
  const strategicLaneCapacity = Math.max(saturatedStrategicSlot, Math.min(STRATEGIC_LANE_MAX,
    Math.floor(tier2Capacity * STRATEGIC_LANE_SHARE)));
  const anti = qualified
    .filter((entry) => (Number(entry.deferredRuns) || 0) > 0)
    .sort(strategicAntiComparator);
  const fresh = qualified
    .filter((entry) => (Number(entry.deferredRuns) || 0) <= 0)
    .sort(strategicFreshComparator);
  const antiQuota = saturatedStrategicSlot === 1
    ? Math.min(1, anti.length)
    : Math.floor(strategicLaneCapacity / 2);
  const freshQuota = strategicLaneCapacity - antiQuota;
  const strategic = [...anti.slice(0, antiQuota), ...fresh.slice(0, freshQuota)];
  const selectedStrategicIds = new Set(strategic.map((entry) => String(entry.id)));

  // Nominal sublanes backfill each other before any capacity returns to ordinary
  // Tier 2. Anti FIFO gets first claim on unused fresh capacity; if it is empty,
  // fresh strategic work gets the unused anti capacity.
  const backfill = (candidates) => {
    for (const entry of candidates) {
      if (strategic.length >= strategicLaneCapacity) break;
      if (selectedStrategicIds.has(String(entry.id))) continue;
      strategic.push(entry);
      selectedStrategicIds.add(String(entry.id));
    }
  };
  backfill(anti);
  backfill(fresh);

  const ordinaryTier2 = tiers[2].filter((entry) => !selectedStrategicIds.has(String(entry.id)));
  const primary = [
    ...tier1Selected,
    ...strategic,
    ...ordinaryTier2.slice(0, Math.max(0, tier2Capacity - strategic.length))
  ];
  const selected = [...primary, ...fairness];
  if (selected.length < requested) {
    const remainingFairness = [...tiers[3], ...tiers[4].slice(0, auditLimit)]
      .filter((entry) => !selected.includes(entry));
    selected.push(...remainingFairness.slice(0, requested - selected.length));
  }

  // Optional, immutable diagnostics expose the selector's outcome without
  // annotating queue entries or influencing the selected list.
  if (typeof options.onSelectionDecision === 'function') {
    const reservedId = saturatedStrategicSlot === 1 ? strategic[0]?.id : null;
    const tier1Ids = new Set(tier1Selected.map((entry) => String(entry.id)));
    const strategicIds = new Set(strategic.map((entry) => String(entry.id)));
    const ordinaryTier2Ids = new Set(ordinaryTier2
      .slice(0, Math.max(0, tier2Capacity - strategic.length))
      .map((entry) => String(entry.id)));
    const selectedReasons = Object.freeze(selected.map((entry) => {
      const id = String(entry.id);
      let reason;
      if (reservedId != null && id === String(reservedId)) reason = 'tier2_reserved_slot';
      else if (tier1Ids.has(id)) reason = 'tier1_capacity';
      else if (strategicIds.has(id)) reason = 'tier2_strategic_lane';
      else if (ordinaryTier2Ids.has(id)) reason = 'tier2_capacity';
      else if (olxQueueTier(entry) === 3) reason = 'tier3_fairness';
      else if (olxQueueTier(entry) === 4) reason = 'tier4_audit';
      else reason = 'other_capacity';
      return Object.freeze({ id, reason });
    }));
    const decision = Object.freeze({
      requested,
      primaryCapacity,
      tier1Eligible: tiers[1].length,
      tier1Selected: tier1Selected.length,
      strategicEligible: qualified.length,
      reservedTier2Slot: saturatedStrategicSlot === 1,
      selected: selectedReasons
    });
    // Diagnostic failures must never change a scheduling decision.
    try {
      options.onSelectionDecision(decision);
    } catch {}
  }

  return selected;
}

export function isTerminalOlxDisappearance(error) {
  const status = Number(error?.status);
  return Number.isInteger(status) && status >= 400 && status < 500 && !RETRYABLE_STATUSES.has(status);
}

export function finishOlxQueueRun(queue, { selectedIds = [], successfulIds = [], failures = [], suppressedIds = [], now = Date.now() } = {}) {
  const selected = new Set(selectedIds.map(String));
  const remove = new Set([...successfulIds, ...suppressedIds].map(String));
  const failureById = new Map(failures.filter((failure) => failure?.id).map((failure) => [String(failure.id), failure]));
  for (const [id, failure] of failureById) {
    if (isTerminalOlxDisappearance(failure)) remove.add(id);
  }
  for (const id of remove) delete queue.entries[id];
  for (const [id, entry] of Object.entries(queue.entries)) {
    if (failureById.has(id)) {
      const failure = failureById.get(id);
      const attemptCount = Math.min((Number(entry.retryCount) || 0) + 1, MAX_RETRY_ATTEMPTS);
      entry.retryCount = attemptCount;
      entry.retryExhausted = attemptCount >= MAX_RETRY_ATTEMPTS;
      if (entry.retryExhausted && !entry.retryExhaustedAt) entry.retryExhaustedAt = new Date(now).toISOString();
      const delay = Math.min(RETRY_BASE_DELAY_MS * (2 ** (attemptCount - 1)), MAX_RETRY_DELAY_MS);
      entry.nextEligibleRetryAt = new Date(now + delay).toISOString();
      entry.lastFailure = {
        status: Number.isFinite(Number(failure.status)) ? Number(failure.status) : null,
        error: String(failure.error || 'OLX detail request failed').slice(0, 500),
        attemptCount,
        failedAt: new Date(now).toISOString(),
        nextEligibleRetryAt: entry.nextEligibleRetryAt
      };
    } else if (!selected.has(id)) {
      entry.deferredRuns = (Number(entry.deferredRuns) || 0) + 1;
    }
  }
  return queue;
}
