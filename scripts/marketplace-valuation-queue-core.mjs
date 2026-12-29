import { createHash } from 'node:crypto';

import { componentExpectedProductKind, listingExpectedProductKind, normalize } from './cex-match.mjs';
import { listingFeedbackKey, shouldSuppressListing } from './feedback-state.mjs';
import { VALUATION_REPORT_POLICY_VERSION } from './valuation-report-policy.mjs';
import { olxEvidenceFingerprint } from './olx-listing-evidence.mjs';
import { parseListingSemantics } from './semantic-listing-parser.mjs';
import { canonicalValuationTargets } from './marketplace-valuation-targets.mjs';
export { canonicalValuationTargets } from './marketplace-valuation-targets.mjs';

export const MARKETPLACE_VALUATION_QUEUE_VERSION = 5;
export const MAX_TRANSIENT_RETRIES = 4;
export const TRANSIENT_RETRY_BASE_MS = 15 * 60 * 1000;
export const TRANSIENT_EXHAUSTED_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const MAX_PARTIAL_NO_PROGRESS_ATTEMPTS = 3;
export const PARTIAL_RETRY_BASE_MS = 60 * 60 * 1000;
export const MARKETPLACE_VALUATION_OBSERVATION_VERSION = 'valuation-observation-v2';
export const HISTORICAL_SNAPSHOT_TOMBSTONE_VERSION = 1;
// GitHub refuses files over 100 MiB, so finished valuations cannot be kept in full for ever.
export const FULL_SNAPSHOT_RETENTION_DAYS = 30;
export const SNAPSHOT_RETENTION_DAYS = 180;

export const TERMINAL_VALUATION_STATES = new Set([
  'fully-valued',
  'deliberately-unknown',
  'unsafe-or-unmatchable',
  'suppressed-by-feedback',
  'confirmed-unavailable'
]);

// PriceCharting is intentionally absent. PR 6 retires network valuation debt;
// only CeX capacity, transport failures and genuinely partial CeX bundles retry.
export const RETRY_VALUATION_STATES = new Set([
  'cex-budget-deferral',
  'transient-http-error',
  'transient-exhausted',
  'partial-bundle-coverage',
  'pending'
]);

const iso = (value, fallback) => Number.isFinite(Date.parse(value ?? ''))
  ? new Date(value).toISOString()
  : fallback;
const money = (value) => value !== null && value !== '' && Number.isFinite(Number(value))
  ? Number(value)
  : null;

// Deal Recall reads only this small identity/timing projection from history.
// Current snapshots remain full-fidelity; this projection is used exclusively
// when an observation becomes historical.
export function compactHistoricalSnapshot(snapshot = {}) {
  const listing = snapshot?.listing ?? {};
  return {
    historicalSnapshotVersion: HISTORICAL_SNAPSHOT_TOMBSTONE_VERSION,
    state: snapshot.state ?? null,
    finalizedAt: snapshot.finalizedAt ?? null,
    observationVersion: snapshot.observationVersion ?? null,
    valuationReportPolicyVersion: snapshot.valuationReportPolicyVersion ?? null,
    observationFingerprint: snapshot.observationFingerprint ?? null,
    dealTiming: snapshot.dealTiming ?? null,
    listing: {
      source: listing.source ?? null,
      id: listing.id ?? null,
      listingId: listing.listingId ?? null,
      url: listing.url ?? null,
      title: listing.title ?? null,
      platform: listing.platform ?? null,
      price: listing.price ?? null,
      currency: listing.currency ?? null,
      sourceTriage: listing.sourceTriage ? {
        category: listing.sourceTriage.category ?? null,
        dealType: listing.sourceTriage.dealType ?? null,
        identifiedTarget: listing.sourceTriage.identifiedTarget ?? null
      } : null,
      isBundle: Boolean(listing.isBundle),
      dealScore: listing.dealScore ? { class: listing.dealScore.class ?? null } : null,
      queueKey: listing.queueKey ?? null
    }
  };
}

export const isCompactSnapshot = (snapshot) => snapshot?.historicalSnapshotVersion != null;

const DAY_MS = 24 * 60 * 60 * 1000;
const daysSince = (value, now) => (Date.parse(now) - Date.parse(value ?? '')) / DAY_MS;

/** Bound the finished valuations (`snapshots`) and their history.
 * Only a fully valued listing under the current policy feeds the report, so only that one is kept in
 * full, and for as long as the searches still find it (plus FULL_SNAPSHOT_RETENTION_DAYS). The others
 * keep the identity and fingerprint that stop the same listing from being valued again. After
 * SNAPSHOT_RETENTION_DAYS unseen the record goes away. An unreadable date never removes anything. */
export function retainSnapshots(queue, now = new Date().toISOString()) {
  for (const [key, snapshot] of Object.entries(queue.snapshots)) {
    const unseenDays = daysSince(snapshot?.lastSeenAt ?? snapshot?.finalizedAt, now);
    if (unseenDays > SNAPSHOT_RETENTION_DAYS) {
      delete queue.snapshots[key];
      continue;
    }
    if (isCompactSnapshot(snapshot)) continue;
    const inReport = snapshot?.state === 'fully-valued'
      && snapshot.valuationReportPolicyVersion === VALUATION_REPORT_POLICY_VERSION;
    if (inReport && !(unseenDays > FULL_SNAPSHOT_RETENTION_DAYS)) continue;
    queue.snapshots[key] = {
      ...compactHistoricalSnapshot(snapshot),
      ...(snapshot?.lastSeenAt && { lastSeenAt: snapshot.lastSeenAt })
    };
  }
  for (const [key, entries] of Object.entries(queue.snapshotHistory)) {
    const kept = entries.filter((entry) => !(daysSince(entry?.finalizedAt, now) > SNAPSHOT_RETENTION_DAYS));
    if (kept.length) queue.snapshotHistory[key] = kept;
    else delete queue.snapshotHistory[key];
  }
  return queue;
}

function observationFingerprintForItem(item, bundleTargets, valuationReportPolicyVersion) {
  const observation = {
    version: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
    valuationReportPolicyVersion,
    normalizedTitle: item.normalizedTitle ?? normalize(item.title),
    offeredDescription: String(item.offeredDescription ?? '').trim(),
    platform: item.platform ?? null,
    askingPrice: money(item.askingPrice),
    currency: item.currency ?? 'EUR',
    availability: item.availability ?? null,
    bundleTargets,
    bundleParse: item.bundleParse ?? null,
    feedbackStatus: item.feedbackStatus ?? null,
    evidenceFingerprint: item.evidenceFingerprint ?? null
  };
  return createHash('sha256').update(JSON.stringify(observation)).digest('hex');
}

const targetsDiffer = (left, right) => JSON.stringify(left ?? []) !== JSON.stringify(right ?? []);

function freshRetryState(retry = {}) {
  return {
    ...retry,
    state: 'pending',
    attempts: 0,
    reasonAttempts: {},
    firstAttemptAt: null,
    lastAttemptAt: null,
    lastRetryAt: null,
    nextEligibleRetryAt: null,
    partialNoProgressAttempts: 0,
    previousCexExactCount: 0,
    coverageVectorEstablished: true
  };
}

function migrateOfferedDescription(item) {
  const existing = String(item?.offeredDescription ?? '').trim();
  if (item?.source !== 'olx' || item?.observationVersion === MARKETPLACE_VALUATION_OBSERVATION_VERSION) return existing;
  const rawDescription = String(item?.listingEvidence?.description ?? existing).trim();
  if (!rawDescription) return existing;
  const parsed = parseListingSemantics({ title: item?.title ?? '', description: rawDescription });
  return parsed.hasWantedContext ? String(parsed.offeredDescription ?? '').trim() : (existing || rawDescription);
}

function normalizeRetry(retry = {}, { targetRepaired = false } = {}) {
  if (targetRepaired) return freshRetryState(retry);

  const attempts = Math.max(0, Number(retry.attempts) || 0);
  const reasonAttempts = { ...(retry.reasonAttempts ?? {}) };
  const retiredPricechartingDebt = retry.state === 'pricecharting-budget-deferral';
  delete reasonAttempts['pricecharting-budget-deferral'];
  if (!Object.keys(reasonAttempts).length && attempts && retry.state && !retiredPricechartingDebt) {
    reasonAttempts[retry.state] = attempts;
  }

  return {
    ...retry,
    state: retiredPricechartingDebt ? 'pending' : retry.state ?? 'pending',
    attempts,
    reasonAttempts,
    firstAttemptAt: retry.firstAttemptAt ?? retry.lastAttemptAt ?? null,
    lastRetryAt: retry.lastRetryAt ?? (attempts > 1 ? retry.lastAttemptAt ?? null : null),
    nextEligibleRetryAt: retiredPricechartingDebt ? null : retry.nextEligibleRetryAt ?? null,
    previousCexExactCount: retry.previousCexExactCount == null
      ? null
      : Math.max(0, Number(retry.previousCexExactCount) || 0),
    coverageVectorEstablished: retry.coverageVectorEstablished
      ?? (retry.previousCexExactCount != null),
    // Explicitly drop PriceCharting retry bookkeeping from normalized state.
    previousPricechartingUsableCount: undefined
  };
}

export function normalizeMarketplaceValuationQueue(queue = {}) {
  const items = { ...(queue?.items ?? {}) };
  const snapshots = { ...(queue?.snapshots ?? {}) };
  const snapshotHistory = Object.fromEntries(Object.entries(queue?.snapshotHistory ?? {}).map(([key, entries]) => [key, (Array.isArray(entries) ? entries : []).map(compactHistoricalSnapshot)]));
  const repairedKeys = new Set();
  let retiredPricechartingDeferrals = 0;

  if (Number(queue?.version) < 2) {
    for (const [key, item] of Object.entries(items)) {
      if (item?.source !== 'olx') continue;
      const safePriority = Math.max(0, Number(item?.identifiedTargetPriority) || 0);
      items[key] = { ...item, targetPriority: safePriority, identifiedTargetPriority: safePriority };
    }
  }

  for (const [key, item] of Object.entries(items)) {
    const retry = item?.retry ?? {};
    if (retry.state === 'pricecharting-budget-deferral') retiredPricechartingDeferrals += 1;

    let productKindMigrated = false;
    const migratedTargets = (item?.bundleTargets ?? []).map((target) => {
      if (target.expectedProductKind != null) return target;
      const expectedProductKind = item.isBundle
        ? componentExpectedProductKind(target.query, target.platform ?? item.platform)
        : listingExpectedProductKind(item);
      if (expectedProductKind != null) productKindMigrated = true;
      return { ...target, expectedProductKind };
    });
    const bundleTargets = canonicalValuationTargets(item, migratedTargets);
    const targetRepaired = targetsDiffer(migratedTargets, bundleTargets);
    if (targetRepaired) repairedKeys.add(key);

    const policyMigrated = item.valuationReportPolicyVersion !== VALUATION_REPORT_POLICY_VERSION;
    const valuationReportPolicyVersion = productKindMigrated || policyMigrated
      ? VALUATION_REPORT_POLICY_VERSION
      : item.valuationReportPolicyVersion;
    const offeredDescription = migrateOfferedDescription(item);
    const observationVersionMigrated = item.observationVersion !== MARKETPLACE_VALUATION_OBSERVATION_VERSION;
    const descriptionMigrated = offeredDescription !== String(item.offeredDescription ?? '').trim();
    const migratedObservation = {
      ...item,
      offeredDescription,
      observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
      valuationReportPolicyVersion
    };
    const observationFingerprint = productKindMigrated || policyMigrated || observationVersionMigrated || descriptionMigrated || targetRepaired
      ? observationFingerprintForItem(migratedObservation, bundleTargets, valuationReportPolicyVersion)
      : item.observationFingerprint;

    const normalizedRetry = normalizeRetry(retry, { targetRepaired });
    delete normalizedRetry.previousPricechartingUsableCount;

    items[key] = {
      ...item,
      offeredDescription,
      observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
      bundleTargets,
      valuationReportPolicyVersion,
      observationFingerprint,
      capacityDeferralCountBeforeFirstAttempt:
        Math.max(0, Number(item.capacityDeferralCountBeforeFirstAttempt) || 0),
      retry: normalizedRetry
    };
  }

  // A corrupted terminal non-bundle that persisted multiple logical targets is
  // reopened and repaired, exactly as before the scheduler simplification.
  for (const [key, snapshot] of Object.entries(snapshots)) {
    const listing = snapshot?.listing;
    if (!listing || listing.isBundle || !Array.isArray(listing.lookups) || listing.lookups.length <= 1) continue;
    const bundleTargets = canonicalValuationTargets(listing, listing.lookups);
    const reopened = {
      key,
      source: listing.source,
      listingId: listing.id ?? listing.listingId,
      url: listing.url,
      normalizedTitle: normalize(listing.title),
      title: listing.title,
      offeredDescription: String(listing.description ?? '').trim(),
      platform: listing.platform,
      askingPrice: money(listing.price),
      currency: listing.currency ?? 'EUR',
      detailTimestamp: snapshot.finalizedAt,
      availability: listing.availability ?? null,
      bundleTargets,
      bundleParse: null,
      isBundle: false,
      targetPriority: Number(listing.sourceTriage?.identifiedTargetPriority ?? listing.sourceTriage?.score) || 0,
      sourceTriage: listing.sourceTriage,
      observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
      valuationReportPolicyVersion: snapshot.valuationReportPolicyVersion ?? VALUATION_REPORT_POLICY_VERSION,
      firstQueuedAt: snapshot.retry?.firstAttemptAt ?? snapshot.finalizedAt,
      lastSeenAt: snapshot.finalizedAt,
      capacityDeferralCountBeforeFirstAttempt: 0,
      retry: freshRetryState(snapshot.retry)
    };
    reopened.observationFingerprint = observationFingerprintForItem(
      reopened,
      bundleTargets,
      reopened.valuationReportPolicyVersion
    );
    items[key] = reopened;
    snapshotHistory[key] = [...(snapshotHistory[key] ?? []), compactHistoricalSnapshot(snapshot)];
    delete snapshots[key];
    repairedKeys.add(key);
  }

  const normalized = {
    ...queue,
    version: MARKETPLACE_VALUATION_QUEUE_VERSION,
    items,
    snapshots,
    snapshotHistory,
    normalizationMetrics: {
      ...(queue?.normalizationMetrics ?? {}),
      nonBundleTargetRepairs: repairedKeys.size,
      retiredPricechartingDeferrals
    }
  };
  Object.defineProperty(normalized, 'repairedNonBundleTargetKeys', {
    value: repairedKeys,
    enumerable: false
  });
  return normalized;
}

function targetPriority(source, raw) {
  const identified = source === 'vinted'
    ? raw?.candidate?.identifiedTargetPriority ?? raw?.candidate?.triage?.identifiedTargetPriority
    : raw?.identifiedTargetPriority;
  return Math.max(0, Number(identified) || 0);
}

export function queuedListing(
  source,
  raw,
  listing,
  targets,
  feedback,
  now = new Date().toISOString(),
  valuationReportPolicyVersion = VALUATION_REPORT_POLICY_VERSION
) {
  const key = listingFeedbackKey(source, listing.id);
  const detailTimestamp = source === 'vinted'
    ? raw?.detail?.enrichedAt ?? raw?.detail?.fetchedAt ?? raw?.candidate?.fetchedAt
    : raw?.fetchedAt ?? raw?.detailFetchedAt;
  const bundleTargets = canonicalValuationTargets(listing, targets).map(({ query, platform, quantity, expectedProductKind }) => ({
    query,
    platform,
    quantity: quantity ?? 1,
    expectedProductKind: expectedProductKind ?? null
  }));
  const observation = {
    version: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
    valuationReportPolicyVersion,
    normalizedTitle: normalize(listing.title),
    offeredDescription: String(listing.description ?? '').trim(),
    platform: listing.platform ?? null,
    askingPrice: money(listing.price),
    currency: listing.currency ?? 'EUR',
    availability: source === 'vinted' ? raw?.detail?.availability ?? null : raw?.availability ?? null,
    bundleTargets,
    bundleParse: listing.bundleParse ?? null,
    feedbackStatus: feedback?.listings?.[key]?.status ?? null,
    evidenceFingerprint: source === 'olx' && raw?.listingEvidence
      ? olxEvidenceFingerprint(raw.listingEvidence)
      : null
  };
  const observationFingerprint = createHash('sha256').update(JSON.stringify(observation)).digest('hex');

  return {
    key,
    source,
    listingId: listing.id,
    url: listing.url,
    normalizedTitle: observation.normalizedTitle,
    title: listing.title,
    offeredDescription: observation.offeredDescription,
    platform: listing.platform,
    askingPrice: money(listing.price),
    currency: listing.currency ?? 'EUR',
    detailTimestamp: iso(detailTimestamp, now),
    availability: observation.availability,
    bundleTargets,
    bundleParse: observation.bundleParse,
    isBundle: Boolean(listing.isBundle),
    targetPriority: targetPriority(source, raw),
    discoveryPriority: Number(source === 'vinted' ? raw?.candidate?.discoveryPriority : raw?.discoveryPriority) || 0,
    identifiedTarget: source === 'vinted'
      ? raw?.candidate?.identifiedTarget ?? listing.platform
      : raw?.identifiedTarget ?? listing.platform,
    identificationConfidence: source === 'vinted'
      ? raw?.candidate?.identificationConfidence ?? null
      : raw?.identificationConfidence ?? null,
    identifiedTargetPriority: targetPriority(source, raw),
    matchedQueryEvidence: source === 'vinted'
      ? raw?.candidate?.matchedQueryEvidence ?? []
      : raw?.matchedQueryEvidence ?? [],
    ...(source === 'olx' && raw?.listingEvidence && {
      listingEvidence: raw.listingEvidence,
      evidenceFingerprint: observation.evidenceFingerprint
    }),
    feedbackStatus: observation.feedbackStatus,
    observationVersion: MARKETPLACE_VALUATION_OBSERVATION_VERSION,
    valuationReportPolicyVersion,
    observationFingerprint,
    sourceTriage: listing.sourceTriage,
    capacityDeferralCountBeforeFirstAttempt: 0,
    firstQueuedAt: now,
    lastSeenAt: now,
    retry: {
      state: 'pending',
      attempts: 0,
      reasonAttempts: {},
      firstAttemptAt: null,
      lastAttemptAt: null,
      lastRetryAt: null,
      nextEligibleRetryAt: null,
      previousCexExactCount: 0,
      coverageVectorEstablished: true
    }
  };
}

export function mergeQueue(queue, discoveries, now = new Date().toISOString()) {
  const normalized = normalizeMarketplaceValuationQueue(queue);
  const items = normalized.items;
  const snapshots = normalized.snapshots;
  const snapshotHistory = normalized.snapshotHistory;
  const currentRunPriorityKeys = new Set(normalized.repairedNonBundleTargetKeys ?? []);

  for (const discovered of discoveries) {
    const snapshot = snapshots[discovered.key];
    if (snapshot?.observationFingerprint === discovered.observationFingerprint) {
      snapshots[discovered.key] = { ...snapshot, lastSeenAt: now };
      continue;
    }
    if (snapshot) {
      snapshotHistory[discovered.key] = [...(snapshotHistory[discovered.key] ?? []), compactHistoricalSnapshot(snapshot)];
      delete snapshots[discovered.key];
    }

    const old = items[discovered.key];
    if (!old || old.observationFingerprint !== discovered.observationFingerprint) {
      currentRunPriorityKeys.add(discovered.key);
    }
    items[discovered.key] = old ? {
      ...old,
      ...discovered,
      firstQueuedAt: old.firstQueuedAt,
      capacityDeferralCountBeforeFirstAttempt:
        Math.max(0, Number(old.capacityDeferralCountBeforeFirstAttempt) || 0),
      retry: old.observationFingerprint === discovered.observationFingerprint
        ? old.retry ?? discovered.retry
        : discovered.retry,
      lastSeenAt: now
    } : discovered;
  }

  const merged = retainSnapshots({
    version: MARKETPLACE_VALUATION_QUEUE_VERSION,
    updatedAt: now,
    items,
    snapshots,
    snapshotHistory,
    normalizationMetrics: normalized.normalizationMetrics
  }, now);
  Object.defineProperty(merged, 'currentRunPriorityKeys', {
    value: currentRunPriorityKeys,
    enumerable: false
  });
  return merged;
}

export function queuePriority(a, b) {
  return (Number(b?.targetPriority) || 0) - (Number(a?.targetPriority) || 0)
    || (a?.askingPrice ?? Infinity) - (b?.askingPrice ?? Infinity)
    || Number(b?.bundleTargets?.length ?? 0) - Number(a?.bundleTargets?.length ?? 0)
    || Date.parse(a?.retry?.lastAttemptAt ?? a?.firstQueuedAt ?? 0)
      - Date.parse(b?.retry?.lastAttemptAt ?? b?.firstQueuedAt ?? 0)
    || (Number(b?.retry?.previousCexExactCount) || 0) - (Number(a?.retry?.previousCexExactCount) || 0)
    || String(a?.key ?? '').localeCompare(String(b?.key ?? ''));
}

export function retryIsEligible(item, now = new Date().toISOString()) {
  const eligible = Date.parse(item?.retry?.nextEligibleRetryAt ?? '');
  return !Number.isFinite(eligible) || eligible <= Date.parse(now);
}

const age = (item) => Date.parse(item?.retry?.lastAttemptAt ?? item?.firstQueuedAt ?? 0);

export function selectEligibleQueueItems(items, capacity, now = new Date().toISOString()) {
  return selectEligibleQueueWork(items, capacity, now).items;
}

export function selectEligibleQueueWork(
  items,
  capacity,
  now = new Date().toISOString(),
  currentRunPriorityKeys = new Set()
) {
  const limit = Math.max(0, Math.floor(Number(capacity) || 0));
  const eligible = items.filter((item) => retryIsEligible(item, now));
  const priorityKeys = currentRunPriorityKeys instanceof Set
    ? currentRunPriorityKeys
    : new Set(currentRunPriorityKeys ?? []);
  const isPendingFirstAttempt = (item) => (item.retry?.state ?? 'pending') === 'pending'
    && !item.retry?.attempts;

  const currentRunPriority = eligible
    .filter((item) => isPendingFirstAttempt(item) && priorityKeys.has(item.key))
    .sort(queuePriority);
  const olderNeverAttempted = eligible
    .filter((item) => isPendingFirstAttempt(item) && !priorityKeys.has(item.key))
    .sort(queuePriority);
  const cexDeferred = eligible
    .filter((item) => item.retry?.state === 'cex-budget-deferral')
    .sort((a, b) => age(a) - age(b) || queuePriority(a, b));
  const transient = eligible
    .filter((item) => ['transient-http-error', 'transient-exhausted'].includes(item.retry?.state))
    .sort((a, b) => age(a) - age(b) || queuePriority(a, b));
  const partial = eligible
    .filter((item) => item.retry?.state === 'partial-bundle-coverage')
    .sort((a, b) => age(a) - age(b) || queuePriority(a, b));

  const lanes = [
    { share: 0.4, items: olderNeverAttempted },
    { share: 0.25, items: cexDeferred },
    { share: 0.2, items: transient },
    { share: 0.15, items: partial }
  ];
  const chosen = [];
  const keys = new Set();

  for (const item of currentRunPriority.slice(0, limit)) {
    chosen.push(item);
    keys.add(item.key);
  }

  for (const lane of lanes) {
    const quota = Math.min(lane.items.length, Math.floor(limit * lane.share));
    for (const item of lane.items.slice(0, quota)) {
      if (chosen.length >= limit) break;
      if (!keys.has(item.key)) {
        chosen.push(item);
        keys.add(item.key);
      }
    }
  }

  // Ensure every populated lane gets a chance when capacity remains.
  for (const lane of lanes) {
    if (chosen.length >= limit) break;
    if (lane.items.some((candidate) => keys.has(candidate.key))) continue;
    const item = lane.items.find((candidate) => !keys.has(candidate.key));
    if (item) {
      chosen.push(item);
      keys.add(item.key);
    }
  }

  // Work-conserving fallback. Legacy pc-deferral items normalized to a generic
  // pending retry can use genuinely spare capacity, but receive no dedicated
  // lane or reservation.
  const remaining = eligible
    .filter((item) => !keys.has(item.key))
    .sort((a, b) => Number(Boolean(a.retry?.attempts)) - Number(Boolean(b.retry?.attempts))
      || age(a) - age(b)
      || queuePriority(a, b));
  for (const item of remaining) {
    if (chosen.length >= limit) break;
    chosen.push(item);
    keys.add(item.key);
  }

  const byRetryState = {};
  const bySource = {};
  for (const item of chosen) {
    const state = item.retry?.state ?? 'pending';
    byRetryState[state] = Number(byRetryState[state] || 0) + 1;
    bySource[item.source ?? 'unknown'] = Number(bySource[item.source ?? 'unknown'] || 0) + 1;
  }
  const currentRunPrioritySelected = chosen
    .filter((item) => priorityKeys.has(item.key) && isPendingFirstAttempt(item)).length;
  const neverAttemptedSelected = chosen.filter(isPendingFirstAttempt).length;
  const retrySelectedTotal = chosen.length - neverAttemptedSelected;

  return {
    items: chosen,
    eligibleItems: eligible,
    metrics: {
      eligibleCount: eligible.length,
      selectedCount: chosen.length,
      currentRunPriorityEligible: currentRunPriority.length,
      currentRunPrioritySelected,
      currentRunPriorityDeferred: currentRunPriority.length - currentRunPrioritySelected,
      neverAttemptedSelected,
      olderNeverAttemptedSelected: neverAttemptedSelected - currentRunPrioritySelected,
      retrySelectedTotal,
      retrySelectedShare: chosen.length ? retrySelectedTotal / chosen.length : 0,
      byRetryState,
      bySource,
      deferredByQueueCapacity: Math.max(0, eligible.length - chosen.length),
      pricechartingRetryEligible: 0,
      pricechartingRetrySelected: 0,
      pricechartingRetryReservedCapacity: 0,
      pricechartingRetryReservedSelected: 0,
      pricechartingRetryOverflowSelected: 0,
      pricechartingRetryDeferredBySchedulingCap: 0
    }
  };
}

export function recordCapacityDeferrals(queue, eligibleItems, selectedItems) {
  const selectedKeys = new Set(selectedItems.map((item) => item.key));
  for (const eligible of eligibleItems) {
    const item = queue.items[eligible.key];
    if (!item || Number(item.retry?.attempts) !== 0 || selectedKeys.has(item.key)) continue;
    item.capacityDeferralCountBeforeFirstAttempt =
      Math.max(0, Number(item.capacityDeferralCountBeforeFirstAttempt) || 0) + 1;
  }
}

export function queueLane(item) {
  if (item.retry?.state === 'cex-budget-deferral') return 'cex-budget-deferral';
  if (['transient-http-error', 'transient-exhausted'].includes(item.retry?.state)) return 'transient';
  if (item.retry?.state === 'partial-bundle-coverage') return 'partial-bundle-coverage';
  if ((item.retry?.state ?? 'pending') === 'pending' && !item.retry?.attempts) return 'never-attempted';
  if ((item.retry?.state ?? 'pending') === 'pending') return 'pending-retry';
  return 'other';
}

function roundRobinCexLookupWork(items) {
  const lanes = new Map();
  for (const item of items) {
    const lane = queueLane(item);
    if (!lanes.has(lane)) lanes.set(lane, []);
    lanes.get(lane).push({ item, targets: canonicalValuationTargets(item, item.bundleTargets), index: 0 });
  }
  const ordered = [];
  while ([...lanes.values()].some((entries) => entries.length)) {
    for (const entries of lanes.values()) {
      const entry = entries.shift();
      if (!entry) continue;
      const target = entry.targets[entry.index];
      if (target) ordered.push({ item: entry.item, target });
      entry.index += 1;
      if (entry.index < entry.targets.length) entries.push(entry);
    }
  }
  return ordered;
}

export function fairCexLookupWork(items, currentRunPriorityKeys = new Set()) {
  const priorityKeys = currentRunPriorityKeys instanceof Set
    ? currentRunPriorityKeys
    : new Set(currentRunPriorityKeys ?? []);
  const isCurrentRunFirstEvaluation = (item) => priorityKeys.has(item.key)
    && (item.retry?.state ?? 'pending') === 'pending'
    && !item.retry?.attempts;
  const currentRun = items.filter(isCurrentRunFirstEvaluation);
  const remaining = items.filter((item) => !isCurrentRunFirstEvaluation(item));
  return [...roundRobinCexLookupWork(currentRun), ...roundRobinCexLookupWork(remaining)];
}

export function listingFromQueue(item) {
  return {
    source: item.source,
    id: item.listingId,
    url: item.url,
    title: item.title,
    description: item.offeredDescription,
    platform: item.platform,
    price: item.askingPrice,
    currency: item.currency,
    isBundle: item.isBundle,
    sourceTriage: item.sourceTriage,
    bundleParse: item.bundleParse ?? null,
    queueKey: item.key,
    availability: item.availability
  };
}

export function terminalBeforeLookup(item, feedback) {
  if (shouldSuppressListing(feedback, item.source, item.listingId)) return 'suppressed-by-feedback';
  const availability = normalize(item.availability);
  if (availability && /outofstock|out of stock|sold|vendid|unavailable|indisponivel/.test(availability)) {
    return 'confirmed-unavailable';
  }
  if (!item.bundleTargets?.length) return 'deliberately-unknown';
  return null;
}

export function outcomeFor(listing) {
  const lookups = listing.lookups ?? [];
  if (lookups.some((lookup) => lookup.deferred)) return 'cex-budget-deferral';
  if (lookups.some((lookup) => lookup.error)) return 'transient-http-error';

  const coverage = listing.valuation?.coverage ?? {};
  // PriceCharting coverage is no longer a retry prerequisite. A bundle retries
  // only while CeX component coverage itself is partial.
  if (listing.isBundle && Number(coverage.cexExactCount || 0) < Number(coverage.targetCount || 0)) {
    return 'partial-bundle-coverage';
  }
  if (listing.valuation?.conservativeReferenceEur != null) return 'fully-valued';
  return 'deliberately-unknown';
}

export function recordOutcome(queue, item, listing, state, now = new Date().toISOString()) {
  const attemptedState = state;
  const priorReasonAttempts = item.retry?.reasonAttempts ?? {};
  const reasonCount = Number(priorReasonAttempts[state] || 0) + 1;
  const budgetOnlyWithoutAttempt = state === 'cex-budget-deferral'
    && Number(listing?.cexHttpAttempts || 0) === 0;
  const valuation = listing?.valuation;
  const coverage = valuation?.coverage;
  const pcReferences = valuation?.pricecharting?.references ?? [];
  const observed = {
    lastValuationAt: now,
    lastDealScore: money(listing?.dealScore?.score),
    lastDealClass: listing?.dealScore?.class ?? null,
    lastDealReasons: Array.isArray(listing?.dealScore?.reasons) ? listing.dealScore.reasons : null,
    lastDealWarnings: Array.isArray(listing?.dealScore?.warnings) ? listing.dealScore.warnings : null,
    lastDealSignals: listing?.dealScore?.signals && typeof listing.dealScore.signals === 'object'
      ? listing.dealScore.signals
      : null,
    lastDealAbsoluteSpreadEur: money(listing?.dealScore?.absoluteSpreadEur),
    lastConservativeReferenceEur: money(valuation?.conservativeReferenceEur),
    lastConservativeReferenceSource: valuation?.conservativeReferenceSource ?? null,
    lastCexSellTotal: money(valuation?.cex?.sellTotal),
    lastCexCashTotal: money(valuation?.cex?.cashTotal),
    lastCexVoucherTotal: money(valuation?.cex?.voucherTotal),
    lastCexDiscountPct: money(listing?.cexDiscountPct),
    lastCexExactCount: coverage?.cexExactCount == null
      ? null
      : Math.max(0, Number(coverage.cexExactCount) || 0),
    lastCexTargetCount: coverage?.targetCount == null
      ? null
      : Math.max(0, Number(coverage.targetCount) || 0),
    lastCexAllHighConfidence: typeof coverage?.cexAllHighConfidence === 'boolean'
      ? coverage.cexAllHighConfidence
      : null,
    // PriceCharting remains observable, just not retry-driving.
    lastPricechartingReferenceEur: money(valuation?.pricecharting?.selectedReferenceEur),
    lastPricechartingUsableCount: coverage?.pricechartingUsableCount == null
      ? null
      : Math.max(0, Number(coverage.pricechartingUsableCount) || 0),
    lastPricechartingTargetCount: coverage?.targetCount == null
      ? null
      : Math.max(0, Number(coverage.targetCount) || 0),
    lastPricechartingMatchConfidence: pcReferences.length
      ? (pcReferences.every((reference) => reference?.matchConfidence === 'high') ? 'high' : 'medium')
      : null
  };
  const valuationObservation = budgetOnlyWithoutAttempt
    ? Object.fromEntries(Object.entries(observed)
      .filter(([key, value]) => key !== 'lastValuationAt' && value !== null))
    : observed;

  if (state === 'transient-http-error' && reasonCount >= MAX_TRANSIENT_RETRIES) {
    state = 'transient-exhausted';
  }

  const currentCexExactCount = Math.max(0, Number(coverage?.cexExactCount) || 0);
  const coverageVectorEstablished = item.retry?.coverageVectorEstablished
    ?? (item.retry?.previousCexExactCount != null);
  const previousCexExactCount = Math.max(0, Number(item.retry?.previousCexExactCount) || 0);
  const coverageImproved = !coverageVectorEstablished || currentCexExactCount > previousCexExactCount;
  const partialNoProgressAttempts = attemptedState === 'partial-bundle-coverage'
    ? (coverageImproved ? 0 : Number(item.retry?.partialNoProgressAttempts || 0) + 1)
    : Number(item.retry?.partialNoProgressAttempts || 0);

  if (attemptedState === 'partial-bundle-coverage'
      && partialNoProgressAttempts >= MAX_PARTIAL_NO_PROGRESS_ATTEMPTS) {
    state = 'deliberately-unknown';
    listing = {
      ...(listing ?? listingFromQueue(item)),
      terminalReason: 'partial-bundle-coverage-no-progress'
    };
  }

  const nextRetryBase = {
    ...item.retry,
    attempts: Number(item.retry?.attempts || 0) + Number(!budgetOnlyWithoutAttempt),
    reasonAttempts: budgetOnlyWithoutAttempt
      ? priorReasonAttempts
      : { ...priorReasonAttempts, [attemptedState]: reasonCount },
    firstAttemptAt: budgetOnlyWithoutAttempt
      ? item.retry?.firstAttemptAt ?? null
      : item.retry?.firstAttemptAt ?? now,
    lastAttemptAt: budgetOnlyWithoutAttempt ? item.retry?.lastAttemptAt ?? null : now,
    lastRetryAt: budgetOnlyWithoutAttempt
      ? item.retry?.lastRetryAt ?? null
      : item.retry?.attempts ? now : null,
    cexDiscountPct: listing?.cexDiscountPct ?? item.retry?.cexDiscountPct ?? null,
    partialNoProgressAttempts,
    coverageVectorEstablished: attemptedState === 'partial-bundle-coverage'
      ? true
      : coverageVectorEstablished,
    previousCexExactCount: attemptedState === 'partial-bundle-coverage'
      ? currentCexExactCount
      : previousCexExactCount
  };
  delete nextRetryBase.previousPricechartingUsableCount;

  if (TERMINAL_VALUATION_STATES.has(state)) {
    queue.snapshots[item.key] = {
      state,
      finalizedAt: now,
      observationVersion: item.observationVersion,
      valuationReportPolicyVersion: item.valuationReportPolicyVersion,
      observationFingerprint: item.observationFingerprint,
      listing: listing ?? listingFromQueue(item),
      valuation: listing?.valuation ?? null,
      retry: { ...nextRetryBase, nextEligibleRetryAt: null }
    };
    delete queue.items[item.key];
    return;
  }

  queue.items[item.key] = {
    ...item,
    ...valuationObservation,
    retry: {
      ...nextRetryBase,
      state,
      lastConsideredAt: now,
      selectionCount: Number(item.retry?.selectionCount || 0) + 1,
      nextEligibleRetryAt: state === 'transient-exhausted'
        ? new Date(Date.parse(now) + TRANSIENT_EXHAUSTED_COOLDOWN_MS).toISOString()
        : state === 'transient-http-error'
          ? new Date(Date.parse(now) + TRANSIENT_RETRY_BASE_MS * (2 ** (reasonCount - 1))).toISOString()
          : state === 'partial-bundle-coverage' && partialNoProgressAttempts
            ? new Date(Date.parse(now) + PARTIAL_RETRY_BASE_MS * (2 ** (partialNoProgressAttempts - 1))).toISOString()
            : null
    }
  };
}
