import { queueLane, queuePriority, retryIsEligible } from './marketplace-valuation-queue.mjs';

export const OLX_SCHEDULE_INTERVAL_HOURS = 3;
const HOUR_MS = 60 * 60 * 1000;
const SURFACED_CLASSES = new Set(['👀 Watch', '🔥 Strong Deal', '🔥 GRANDA BLAST']);
const STRONG_CLASSES = new Set(['🔥 Strong Deal', '🔥 GRANDA BLAST']);

const validTime = (value) => Number.isFinite(Date.parse(value ?? '')) ? new Date(value).toISOString() : null;
const finite = (value) => value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
const hoursBetween = (start, end) => {
  const a = Date.parse(start ?? '');
  const b = Date.parse(end ?? '');
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? Number(((b - a) / HOUR_MS).toFixed(6)) : null;
};

function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return { count: 0, p50: null, p75: null, p90: null, max: null };
  const percentile = (p) => sorted[Math.ceil((p / 100) * sorted.length) - 1];
  return { count: sorted.length, p50: percentile(50), p75: percentile(75), p90: percentile(90), max: sorted.at(-1) };
}

function knownSignals(item, listing) {
  const valuation = listing?.valuation ?? null;
  const coverage = valuation?.coverage ?? {};
  const targetCount = finite(coverage.targetCount) ?? item.bundleTargets?.length ?? 0;
  const cexCount = finite(coverage.cexExactCount) ?? finite(item.lastCexExactCount) ?? finite(item.retry?.previousCexExactCount);
  const pcCount = finite(coverage.pricechartingUsableCount) ?? finite(item.lastPricechartingUsableCount) ?? finite(item.retry?.previousPricechartingUsableCount);
  const cexSell = finite(valuation?.cex?.sellTotal ?? listing?.cexSellTotal ?? item.lastCexSellTotal);
  const ask = finite(item.askingPrice);
  return {
    cex: {
      status: listing ? (cexCount ? 'reference-found' : listing.lookups?.some((lookup) => lookup.deferred) ? 'deferred' : 'no-reference') : cexCount ? 'previous-coverage-known-value-not-persisted' : 'unknown',
      exactCount: finite(coverage.cexExactCount) ?? finite(item.lastCexExactCount) ?? cexCount,
      targetCount: finite(coverage.targetCount) ?? finite(item.lastCexTargetCount) ?? targetCount, sellEur: cexSell,
      cashEur: finite(valuation?.cex?.cashTotal ?? item.lastCexCashTotal),
      discountVsAskPct: finite(listing?.cexDiscountPct ?? item.lastCexDiscountPct ?? item.retry?.cexDiscountPct)
        ?? (cexSell && ask !== null ? Number(((1 - ask / cexSell) * 100).toFixed(1)) : null),
      allHighConfidence: coverage.cexAllHighConfidence ?? item.lastCexAllHighConfidence ?? null
    },
    pricecharting: {
      status: listing ? (listing.pricechartingDeferred ? 'deferred' : pcCount ? 'reference-found' : listing.pricechartingError ? 'error' : 'no-reference')
        : item.retry?.state === 'pricecharting-budget-deferral' ? 'deferred'
          : pcCount ? 'previous-coverage-known-value-not-persisted' : 'unknown',
      usableCount: pcCount, targetCount,
      selectedReferenceEur: finite(valuation?.pricecharting?.selectedReferenceEur ?? item.lastPricechartingReferenceEur)
    },
    bundle: {
      isBundle: Boolean(item.isBundle), targetCount,
      cexExactCount: cexCount, pricechartingUsableCount: pcCount,
      status: !item.isBundle ? 'not-a-bundle' : cexCount === targetCount && pcCount === targetCount ? 'complete' : 'partial-or-unknown'
    }
  };
}

export function buildDealRecallAudit({
  items = [], selectedItems = [], listings = [], runOutcomes = new Map(), runContext = {},
  now = new Date().toISOString(), scheduleIntervalHours = OLX_SCHEDULE_INTERVAL_HOURS
} = {}) {
  const selectedKeys = new Set(selectedItems.map((item) => item.key));
  const listingByKey = new Map(listings.map((listing) => [listing.queueKey, listing]));
  const eligible = items.filter((item) => retryIsEligible(item, now));
  const baseRankByKey = new Map([...eligible].sort(queuePriority).map((item, index) => [item.key, index + 1]));
  const records = eligible.map((item) => {
    const listing = listingByKey.get(item.key);
    const selected = selectedKeys.has(item.key);
    const ageHours = hoursBetween(item.firstQueuedAt, now);
    const runsWaited = ageHours === null ? null : Math.floor(ageHours / scheduleIntervalHours);
    const firstAttemptAt = validTime(item.retry?.firstAttemptAt);
    const signals = knownSignals(item, listing);
    const lastDealClass = listing?.dealScore?.class ?? item.lastDealClass ?? null;
    const dealScore = finite(listing?.dealScore?.score ?? item.lastDealScore);
    const alertable = lastDealClass == null ? null : SURFACED_CLASSES.has(lastDealClass);
    const attemptsBeforeRun = Math.max(0, Number(item.retry?.attempts) || 0);
    const runOutcome = runOutcomes instanceof Map ? runOutcomes.get(item.key) : runOutcomes?.[item.key];
    const deferReason = !selected ? 'queue-capacity' : [
      'cex-budget-deferral', 'pricecharting-budget-deferral', 'transient-http-error',
      'transient-exhausted', 'partial-bundle-coverage'
    ].includes(runOutcome) ? runOutcome : null;
    const zeroAttemptBudgetDeferral = selected && ['cex-budget-deferral', 'pricecharting-budget-deferral'].includes(deferReason)
      && !Number(listing?.cexHttpAttempts) && !Number(listing?.pricechartingHttpAttempts);
    const attemptedThisRun = selected && Boolean(listing) && !zeroAttemptBudgetDeferral;
    return {
      key: item.key, id: item.listingId ?? null, listingId: item.listingId ?? null, url: item.url ?? null, title: item.title ?? null,
      marketplace: item.source ?? null, platform: item.platform ?? null, category: item.sourceTriage?.category ?? item.sourceTriage?.dealType ?? null,
      ask: finite(item.askingPrice), askingPrice: finite(item.askingPrice), currency: item.currency ?? null,
      discoveryAt: validTime(item.detailTimestamp), firstQueuedAt: validTime(item.firstQueuedAt),
      firstAttemptAt: firstAttemptAt ?? (attemptedThisRun ? validTime(now) : null),
      ageHours, estimatedRunsWaited: runsWaited,
      capacityDeferralCountBeforeFirstAttempt: Math.max(0, Number(item.capacityDeferralCountBeforeFirstAttempt) || 0),
      valuationAttemptCount: attemptsBeforeRun + Number(attemptedThisRun),
      unattemptedBeforeThisRun: attemptsBeforeRun === 0,
      retryState: item.retry?.state ?? 'pending',
      runOutcome: selected ? runOutcome ?? 'unknown' : 'not-selected',
      schedulingLane: queueLane(item),
      queueLane: queueLane(item),
      baseQueueRank: baseRankByKey.get(item.key) ?? null,
      target: item.identifiedTarget ?? null,
      discoveryPriority: Math.max(0, Number(item.discoveryPriority) || 0),
      identifiedTargetPriority: Math.max(0, Number(item.identifiedTargetPriority) || 0),
      selectedThisRun: selected, deferReason, ...signals,
      bundleStatus: signals.bundle.status,
      lastDealScore: dealScore,
      lastConservativeReferenceEur: finite(listing?.valuation?.conservativeReferenceEur ?? item.lastConservativeReferenceEur),
      lastDealReasons: listing?.dealScore?.reasons ?? item.lastDealReasons ?? null,
      lastDealWarnings: listing?.dealScore?.warnings ?? item.lastDealWarnings ?? null,
      lastDealSignals: listing?.dealScore?.signals ?? item.lastDealSignals ?? null,
      lastDealAbsoluteSpreadEur: finite(listing?.dealScore?.absoluteSpreadEur ?? item.lastDealAbsoluteSpreadEur),
      alreadyAlertableWithoutCompleteValuation: alertable,
      alertableClass: lastDealClass
    };
  });

  const delayedFirst = (runs) => records.filter((record) => {
    const latency = hoursBetween(record.firstQueuedAt, record.firstAttemptAt ?? now);
    return latency !== null && latency > runs * scheduleIntervalHours;
  }).length;
  const fresh = records.filter((record) => record.unattemptedBeforeThisRun && record.estimatedRunsWaited !== null && record.estimatedRunsWaited <= 1);
  const deferred = records.filter((record) => !record.selectedThisRun);
  const neverAttemptedDeferred = records.filter((record) => record.unattemptedBeforeThisRun && !record.selectedThisRun);
  const targetText = (record) => `${record.target ?? ''} ${record.platform ?? ''} ${record.title ?? ''}`.toLowerCase();
  const isStrategicHighPriority = (record) =>
    /\bzelda\b|gamecube|game cube|\bps\s*[12]\b|playstation\s*[12]/.test(targetText(record));
  const selectedCount = records.length - deferred.length;
  const retrySelectedCount = records.filter((record) => record.selectedThisRun && !record.unattemptedBeforeThisRun).length;
  const metrics = {
    eligible_total: records.length, selected_total: selectedCount, deferred_total: deferred.length,
    fresh_unattempted_total: fresh.length,
    fresh_unattempted_selected: fresh.filter((record) => record.selectedThisRun).length,
    fresh_unattempted_deferred_by_capacity: fresh.filter((record) => record.deferReason === 'queue-capacity').length,
    never_attempted_deferred_total: neverAttemptedDeferred.length,
    never_attempted_deferred_zeldas: neverAttemptedDeferred.filter((record) => /\bzelda\b/.test(targetText(record))).length,
    never_attempted_deferred_gamecube: neverAttemptedDeferred.filter((record) => /gamecube|game cube/.test(targetText(record))).length,
    never_attempted_deferred_ps1_ps2: neverAttemptedDeferred.filter((record) => /\bps\s*[12]\b|playstation\s*[12]/.test(targetText(record))).length,
    never_attempted_deferred_bundles: neverAttemptedDeferred.filter((record) => record.bundle.isBundle).length,
    never_attempted_deferred_high_priority: neverAttemptedDeferred.filter(isStrategicHighPriority).length,
    never_attempted_deferred_max_capacity_deferrals: Math.max(0,
      ...neverAttemptedDeferred.map((record) => record.capacityDeferralCountBeforeFirstAttempt)),
    strategic_high_priority_deferred_gt_1_run: deferred.filter((record) =>
      isStrategicHighPriority(record) && record.estimatedRunsWaited > 1).length,
    first_valuation_gt_1_run: delayedFirst(1), first_valuation_gt_2_runs: delayedFirst(2),
    cex_deferred: records.filter((record) => record.deferReason === 'cex-budget-deferral').length,
    pricecharting_deferred: records.filter((record) => record.deferReason === 'pricecharting-budget-deferral').length,
    bundle_deferred: records.filter((record) => record.deferReason === 'partial-bundle-coverage').length,
    eligible_retry_state_cex_deferred: records.filter((record) => record.retryState === 'cex-budget-deferral').length,
    eligible_retry_state_pricecharting_deferred: records.filter((record) => record.retryState === 'pricecharting-budget-deferral').length,
    eligible_retry_state_partial_bundle: records.filter((record) => record.retryState === 'partial-bundle-coverage').length,
    pc_only_incomplete_but_already_alertable: records.filter((record) => record.pricecharting.status === 'deferred' && record.cex.sellEur !== null && record.alreadyAlertableWithoutCompleteValuation === true).length,
    retry_selected_total: retrySelectedCount,
    retry_selected_share: selectedCount ? Number((retrySelectedCount / selectedCount).toFixed(4)) : null
  };
  const latencyDistributionsHours = {
    discovery_to_queue: distribution(records.map((record) => hoursBetween(record.discoveryAt, record.firstQueuedAt))),
    queue_to_first_valuation_attempt: distribution(records.map((record) => hoursBetween(record.firstQueuedAt, record.firstAttemptAt))),
    discovery_to_first_reference_found: { status: 'unknown', count: null, p50: null, p75: null, p90: null, max: null },
    discovery_to_shortlist_watch_or_better: { status: 'unknown', count: null, p50: null, p75: null, p90: null, max: null }
  };
  const topDeferred = deferred.sort((a, b) => queuePriority(items.find((item) => item.key === a.key), items.find((item) => item.key === b.key))).slice(0, 20);
  const topNeverAttemptedDeferred = [...neverAttemptedDeferred].sort((a, b) => queuePriority(
    items.find((item) => item.key === a.key), items.find((item) => item.key === b.key))).slice(0, 20);
  // Selected work has a post-run outcome; only unselected work still derives
  // its current state from the persisted pre-run retry state.
  const pcBacklog = records.filter((record) => record.selectedThisRun
    ? record.runOutcome === 'pricecharting-budget-deferral'
    : record.retryState === 'pricecharting-budget-deferral');
  const bucket = (rows, value, boundaries) => Object.fromEntries(boundaries.map(([label, test]) =>
    [label, rows.filter((row) => test(value(row))).length]));
  const itemByKey = new Map(items.map((item) => [item.key, item]));
  const pcDebtCategory = (record) => {
    if (SURFACED_CLASSES.has(record.alertableClass)) return 'PC only required for valuation completeness';
    if (record.alertableClass === 'Pass') return 'already classified Pass / low-opportunity PC debt';
    const item = itemByKey.get(record.key);
    const evaluatedWithoutUsableReference = validTime(item?.lastValuationAt) !== null
      && finite(item?.lastConservativeReferenceEur) === null
      && record.cex.sellEur === null && record.pricecharting.selectedReferenceEur === null;
    return evaluatedWithoutUsableReference
      ? 'PC required for deal detection'
      : 'unknown due insufficient persisted evidence';
  };
  const pcPass = pcBacklog.filter((record) => record.alertableClass === 'Pass');
  const passFlags = (record) => {
    const text = [...(record.lastDealReasons ?? []), ...(record.lastDealWarnings ?? [])].join(' ').toLowerCase();
    const signals = record.lastDealSignals ?? {};
    return {
      tinySpread: signals.tinyAbsoluteSpread === true || /absolute spread is below 5/.test(text),
      discOnly: signals.opticalDiscOnly === true || /disc-only|optical-media listing/.test(text),
      foreign: signals.foreignLanguageEdition === true || /explicit fr\/de\/it edition/.test(text),
      unknownCondition: signals.inferredCondition === 'Unknown' || /condition is inferred as unknown/.test(text),
      fakeRisk: signals.explicitFakeRisk === true
    };
  };
  const strategicTarget = (record) => ['Zelda NES', 'other Zelda', 'GameCube']
    .includes(record.lastDealSignals?.targetPriority);
  const watchThreshold = (record) => record.lastDealSignals?.identificationConfidence === 'low' ? 20
    : ['high', 'medium', 'unknown'].includes(record.lastDealSignals?.identificationConfidence) ? 30 : null;
  const remainingPcBonus = (record) => {
    const count = record.pricecharting.usableCount;
    const target = record.pricecharting.targetCount;
    if (count === null || target <= 0 || count > target) return null;
    if (count === 0) return 6;
    if (count < target) return 5;
    const confidence = record.lastDealSignals?.pricechartingMatchConfidence;
    if (confidence === 'high') return 0;
    if (confidence === 'medium/mixed') return 1;
    if (confidence === 'unknown') return 2;
    return null;
  };
  const passReasons = (record) => [...(record.lastDealReasons ?? []), ...(record.lastDealWarnings ?? [])];
  const passAuditBucket = (record) => {
    const flags = passFlags(record);
    const threshold = watchThreshold(record);
    const pcBonus = remainingPcBonus(record);
    const signal = record.lastDealSignals;
    const evidenceComplete = record.lastDealScore !== null
      && record.askingPrice !== null
      && record.lastConservativeReferenceEur !== null
      && record.cex.targetCount > 0 && record.cex.exactCount === record.cex.targetCount
      && record.cex.allHighConfidence !== null
      && threshold !== null && pcBonus !== null
      && typeof signal?.tinyAbsoluteSpread === 'boolean'
      && typeof signal?.opticalDiscOnly === 'boolean'
      && typeof signal?.foreignLanguageEdition === 'boolean'
      && typeof signal?.explicitFakeRisk === 'boolean'
      && passReasons(record).length > 0;
    if (!evidenceComplete) return 'UNKNOWN_PASS';
    // PC is capped by the CeX reference and cannot undo listing-text guards.
    // Only its remaining coverage/confidence contribution can raise the score.
    if (strategicTarget(record)) return 'BORDERLINE_PASS';
    if (flags.tinySpread || flags.discOnly || flags.foreign) return 'SAFE_PASS';
    if (record.lastDealScore + pcBonus >= threshold) return 'BORDERLINE_PASS';
    return 'SAFE_PASS';
  };
  const passRow = (record) => ({
    ...record,
    watchThreshold: watchThreshold(record),
    distanceToWatchThreshold: watchThreshold(record) === null || record.lastDealScore === null
      ? null : Math.max(0, watchThreshold(record) - record.lastDealScore),
    maxPotentialScore: record.lastDealScore === null || remainingPcBonus(record) === null
      ? null : record.lastDealScore + remainingPcBonus(record),
    remainingPricechartingBonus: remainingPcBonus(record),
    currentPassReasons: passReasons(record),
    auditBucket: passAuditBucket(record)
  });
  const pcPassRows = pcPass.map(passRow);
  const passMetrics = {
    pc_pass_total: pcPassRows.length,
    pc_pass_score_0_19: pcPassRows.filter((r) => r.lastDealScore >= 0 && r.lastDealScore <= 19).length,
    pc_pass_score_20_24: pcPassRows.filter((r) => r.lastDealScore >= 20 && r.lastDealScore <= 24).length,
    pc_pass_score_25_29: pcPassRows.filter((r) => r.lastDealScore >= 25 && r.lastDealScore <= 29).length,
    pc_pass_with_full_cex_coverage: pcPassRows.filter((r) => r.cex.targetCount > 0 && r.cex.exactCount === r.cex.targetCount).length,
    pc_pass_with_cex_cash_below_ask: pcPassRows.filter((r) => r.cex.cashEur !== null && r.askingPrice !== null && r.cex.cashEur < r.askingPrice).length,
    pc_pass_tiny_absolute_spread: pcPassRows.filter((r) => passFlags(r).tinySpread).length,
    pc_pass_disc_only_or_foreign_penalty: pcPassRows.filter((r) => passFlags(r).discOnly || passFlags(r).foreign).length,
    pc_pass_unknown_condition_only_penalty: pcPassRows.filter((r) => {
      const f = passFlags(r);
      return f.unknownCondition && !f.tinySpread && !f.discOnly && !f.foreign && !f.fakeRisk
        && r.watchThreshold !== null && r.lastDealScore < r.watchThreshold
        && r.lastDealScore + 5 >= r.watchThreshold;
    }).length,
    pc_pass_high_priority_targets: pcPassRows.filter(strategicTarget).length,
    pc_pass_age_gt_6_runs: pcPassRows.filter((r) => r.ageHours > 6 * scheduleIntervalHours).length
  };
  const pricechartingDebt = {
    metrics: {
      pc_backlog_total: pcBacklog.length,
      pc_backlog_with_known_cex_reference: pcBacklog.filter((r) => r.cex.sellEur !== null).length,
      pc_backlog_with_full_cex_coverage: pcBacklog.filter((r) => r.cex.targetCount > 0 && r.cex.exactCount === r.cex.targetCount).length,
      pc_backlog_without_cex_reference: pcBacklog.filter((r) => r.cex.sellEur === null).length,
      pc_backlog_already_watch_or_better: pcBacklog.filter((r) => SURFACED_CLASSES.has(r.alertableClass)).length,
      pc_backlog_already_strong_or_better: pcBacklog.filter((r) => STRONG_CLASSES.has(r.alertableClass)).length,
      pc_backlog_already_granda_blast: pcBacklog.filter((r) => r.alertableClass === '🔥 GRANDA BLAST').length,
      pc_backlog_already_pass_low_opportunity: pcBacklog.filter((r) => pcDebtCategory(r) === 'already classified Pass / low-opportunity PC debt').length,
      pc_backlog_cex_discount_ge_35: pcBacklog.filter((r) => r.cex.discountVsAskPct >= 35).length,
      pc_backlog_cex_discount_ge_50: pcBacklog.filter((r) => r.cex.discountVsAskPct >= 50).length,
      pc_backlog_cex_discount_ge_70: pcBacklog.filter((r) => r.cex.discountVsAskPct >= 70).length,
      pc_backlog_age_gt_1_run: pcBacklog.filter((r) => r.ageHours > scheduleIntervalHours).length,
      pc_backlog_age_gt_2_runs: pcBacklog.filter((r) => r.ageHours > 2 * scheduleIntervalHours).length,
      pc_backlog_age_gt_6_runs: pcBacklog.filter((r) => r.ageHours > 6 * scheduleIntervalHours).length,
      ...passMetrics
    },
    categories: Object.fromEntries(['PC required for deal detection', 'PC only required for valuation completeness',
      'already classified Pass / low-opportunity PC debt', 'unknown due insufficient persisted evidence']
      .map((name) => [name, pcBacklog.filter((row) => pcDebtCategory(row) === name).length])),
    buckets: {
      age_runs: bucket(pcBacklog, (r) => r.estimatedRunsWaited, [['0-1', (v) => v != null && v <= 1], ['2-6', (v) => v >= 2 && v <= 6], ['7+', (v) => v >= 7], ['unknown', (v) => v == null]]),
      attempts: bucket(pcBacklog, (r) => r.valuationAttemptCount, [['0', (v) => v === 0], ['1', (v) => v === 1], ['2-3', (v) => v >= 2 && v <= 3], ['4+', (v) => v >= 4]]),
      target_priority: bucket(pcBacklog, (r) => r.identifiedTargetPriority, [['0', (v) => v === 0], ['1-4', (v) => v >= 1 && v <= 4], ['5+', (v) => v >= 5]]),
      cex_discount_pct: bucket(pcBacklog, (r) => r.cex.discountVsAskPct, [['<35', (v) => v != null && v < 35], ['35-49', (v) => v >= 35 && v < 50], ['50-69', (v) => v >= 50 && v < 70], ['70+', (v) => v >= 70], ['unknown', (v) => v == null]])
    },
    top20ByEconomicOpportunity: [...pcBacklog].sort((a, b) =>
      (b.cex.discountVsAskPct ?? -Infinity) - (a.cex.discountVsAskPct ?? -Infinity)
      || (b.ageHours ?? -Infinity) - (a.ageHours ?? -Infinity)).slice(0, 20).map((row) => ({ ...row, debtCategory: pcDebtCategory(row) })),
    passAudit: {
      buckets: Object.fromEntries(['SAFE_PASS', 'BORDERLINE_PASS', 'UNKNOWN_PASS']
        .map((name) => [name, pcPassRows.filter((row) => row.auditBucket === name).length])),
      items: pcPassRows,
      top20Borderline: pcPassRows.filter((row) => row.auditBucket === 'BORDERLINE_PASS').sort((a, b) =>
        (b.lastDealScore ?? -Infinity) - (a.lastDealScore ?? -Infinity)
        || (b.cex.discountVsAskPct ?? -Infinity) - (a.cex.discountVsAskPct ?? -Infinity)
        || ((b.cex.cashEur ?? -Infinity) - (b.askingPrice ?? 0)) - ((a.cex.cashEur ?? -Infinity) - (a.askingPrice ?? 0))
        || b.identifiedTargetPriority - a.identifiedTargetPriority
        || (b.ageHours ?? -Infinity) - (a.ageHours ?? -Infinity)).slice(0, 20)
    }
  };
  return {
    version: 6, generatedAt: validTime(now), scheduleIntervalHours,
    runContext: {
      githubEventName: runContext.githubEventName ?? null,
      cexHttpBudget: finite(runContext.cexHttpBudget),
      pricechartingBudget: finite(runContext.pricechartingBudget),
      queueCapacity: finite(runContext.queueCapacity),
      queueSelection: runContext.queueSelection ?? null
    },
    reconciliation: {
      eligibleMatchesQueueSelection: runContext.queueSelection?.eligibleCount == null ? null : records.length === Number(runContext.queueSelection.eligibleCount),
      selectedMatchesQueueSelection: runContext.queueSelection?.selectedCount == null ? null : selectedCount === Number(runContext.queueSelection.selectedCount),
      deferredMatchesQueueSelection: runContext.queueSelection?.deferredByQueueCapacity == null ? null : deferred.length === Number(runContext.queueSelection.deferredByQueueCapacity)
    },
    methodology: {
      estimatedRunsWaited: 'floor(queue age / 3-hour OLX scheduled cadence); dispatch history is not persisted, so this is an estimate.',
      discoveryAt: 'detailTimestamp is the earliest persisted discovery proxy; true initial discovery is not separately persisted.',
      firstReferenceFound: 'unknown: historical first-ever reference timestamps are not persisted; current-run lookup timestamps are deliberately not used as a substitute.',
      shortlistLatency: 'unknown: the first time a listing became Watch-or-better is not persisted.',
      nulls: 'null means the required timestamp or value is not reliably persisted.'
    },
    metrics, latencyDistributionsHours, pricechartingDebt, records, topDeferred, topNeverAttemptedDeferred
  };
}

export function buildDealRecallAuditMarkdown(audit) {
  const m = audit.metrics;
  const display = (value) => value == null ? '—' : typeof value === 'number' ? Number(value.toFixed(2)) : value;
  const lines = ['# Deal recall / time-to-deal audit', '', `Generated: ${audit.generatedAt}`,
    `Trigger: ${audit.runContext.githubEventName ?? 'unknown'}`,
    `Budgets/capacity: CeX ${audit.runContext.cexHttpBudget ?? 'unknown'}; PriceCharting ${audit.runContext.pricechartingBudget ?? 'unknown'}; queue ${audit.runContext.queueCapacity ?? 'unknown'}`,
    `Queue selection: eligible ${audit.runContext.queueSelection?.eligibleCount ?? 'unknown'}; selected ${audit.runContext.queueSelection?.selectedCount ?? 'unknown'}; deferred ${audit.runContext.queueSelection?.deferredByQueueCapacity ?? 'unknown'}`,
    `Reconciled: eligible ${audit.reconciliation.eligibleMatchesQueueSelection ?? 'unknown'}; selected ${audit.reconciliation.selectedMatchesQueueSelection ?? 'unknown'}; deferred ${audit.reconciliation.deferredMatchesQueueSelection ?? 'unknown'}`,
    '', '## Run metrics', ''];
  for (const [key, value] of Object.entries(m)) lines.push(`- **${key}:** ${value ?? 'unknown'}`);
  lines.push('', '## Latency distributions (hours)', '', '| Path | count | p50 | p75 | p90 | max |', '|---|---:|---:|---:|---:|---:|');
  for (const [key, value] of Object.entries(audit.latencyDistributionsHours)) lines.push(`| ${key} | ${display(value.count)} | ${display(value.p50)} | ${display(value.p75)} | ${display(value.p90)} | ${display(value.max)} |`);
  lines.push('', '## PriceCharting backlog / debt', '');
  for (const [key, value] of Object.entries(audit.pricechartingDebt.metrics)) lines.push(`- **${key}:** ${value}`);
  lines.push('', '### Pass audit buckets', '', '> Observability only. These buckets do not participate in scheduling, retries, scoring, or shortlisting.',
    '', ...Object.entries(audit.pricechartingDebt.passAudit.buckets).map(([key, value]) => `- **${key}:** ${value}`));
  const passHeaders = '| bucket | listing id / title / platform | ask | age / runs | attempts | priority | score | conservative ref | CeX sell | CeX cash | CeX discount | CeX coverage/confidence | PC ref | Watch threshold / distance | max score (+PC) | current Pass reasons |';
  const passRule = '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|';
  const passLine = (row) => `| ${row.auditBucket} | ${row.listingId ?? '—'} / ${String(row.title ?? '—').replace(/\|/g, '\\|')} / ${row.platform ?? '—'} | ${row.askingPrice ?? '—'} | ${display(row.ageHours)}h / ${row.estimatedRunsWaited ?? '—'} | ${row.valuationAttemptCount} | ${row.identifiedTargetPriority} | ${row.lastDealScore ?? '—'} | ${row.lastConservativeReferenceEur ?? '—'} | ${row.cex.sellEur ?? '—'} | ${row.cex.cashEur ?? '—'} | ${row.cex.discountVsAskPct ?? '—'} | ${row.cex.exactCount ?? '—'}/${row.cex.targetCount ?? '—'} / ${row.cex.allHighConfidence ?? '—'} | ${row.pricecharting.selectedReferenceEur ?? '—'} | ${row.watchThreshold ?? '—'} / ${row.distanceToWatchThreshold ?? '—'} | ${row.maxPotentialScore ?? '—'} (+${row.remainingPricechartingBonus ?? '—'}) | ${row.currentPassReasons.length ? row.currentPassReasons.join(' ').replace(/\|/g, '\\|') : '—'} |`;
  lines.push('', '### Every PriceCharting-backlog Pass', '', passHeaders, passRule,
    ...audit.pricechartingDebt.passAudit.items.map(passLine));
  lines.push('', '### Top 20 BORDERLINE_PASS', '', '> Audit ordering only: highest score, strongest CeX economics, highest target priority, then oldest.', '', passHeaders, passRule,
    ...audit.pricechartingDebt.passAudit.top20Borderline.map(passLine));
  lines.push('', '### Debt classification', '', ...Object.entries(audit.pricechartingDebt.categories).map(([key, value]) => `- **${key}:** ${value}`));
  for (const [name, values] of Object.entries(audit.pricechartingDebt.buckets)) lines.push('', `### ${name.replaceAll('_', ' ')} buckets`, '', ...Object.entries(values).map(([key, value]) => `- **${key}:** ${value}`));
  lines.push('', '### Top 20 PriceCharting debt by economic opportunity', '', '> Audit ordering only: strongest known CeX discount first, then oldest. This does not affect scheduling.', '', '| age h | runs waited | attempts | target priority | ask | last CeX sell | last CeX cash | CeX discount | last deal class | PC status | classification | title |', '|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|');
  for (const row of audit.pricechartingDebt.top20ByEconomicOpportunity) lines.push(`| ${display(row.ageHours)} | ${row.estimatedRunsWaited ?? '—'} | ${row.valuationAttemptCount} | ${row.identifiedTargetPriority} | ${row.askingPrice ?? '—'} | ${row.cex.sellEur ?? '—'} | ${row.cex.cashEur ?? '—'} | ${row.cex.discountVsAskPct ?? '—'} | ${row.alertableClass ?? '—'} | ${row.pricecharting.status} | ${row.debtCategory} | ${String(row.title ?? '—').replace(/\|/g, '\\|')} |`);
  lines.push('', '## Top 20 never-attempted deferred listings (base queue priority)', '',
    '> Measurement only. Every row was never attempted before this run and was not selected this run. Ordering uses the shared queuePriority comparator.', '',
    '| id | title | platform | ask | target | identified target priority | discovery priority | bundle status | first queued | capacity deferrals | queue lane | base queue rank | defer reason |',
    '|---|---|---|---:|---|---:|---:|---|---|---:|---|---:|---|');
  for (const row of audit.topNeverAttemptedDeferred) lines.push(`| ${row.id ?? '—'} | ${String(row.title ?? '—').replace(/\|/g, '\\|')} | ${row.platform ?? '—'} | ${row.ask ?? '—'} | ${row.target ?? '—'} | ${row.identifiedTargetPriority} | ${row.discoveryPriority} | ${row.bundleStatus} | ${row.firstQueuedAt ?? '—'} | ${row.capacityDeferralCountBeforeFirstAttempt} | ${row.queueLane} | ${row.baseQueueRank ?? '—'} | ${row.deferReason} |`);
  lines.push('', '## Top 20 deferred listings (base queue priority)', '', '> Ordered with the shared queuePriority comparator. Scheduling lane is shown separately because lane quotas, lane-local ordering, and age-based spillover also affect actual dispatch order.', '', '| age h | runs waited | lane | priority | attempts | ask | known CeX / PC signal | defer reason | title |', '|---:|---:|---|---:|---:|---:|---|---|---|');
  for (const row of audit.topDeferred) lines.push(`| ${display(row.ageHours)} | ${row.estimatedRunsWaited ?? '—'} | ${row.schedulingLane} | ${row.identifiedTargetPriority} | ${row.valuationAttemptCount} | ${row.askingPrice ?? '—'} ${row.currency ?? ''} | CeX ${row.cex.sellEur ?? row.cex.status}; PC ${row.pricecharting.selectedReferenceEur ?? row.pricecharting.status} | ${row.deferReason} | ${String(row.title ?? '—').replace(/\|/g, '\\|')} |`);
  lines.push('', '## Data limitations', '', ...Object.values(audit.methodology).map((value) => `- ${value}`), '');
  return lines.join('\n');
}
