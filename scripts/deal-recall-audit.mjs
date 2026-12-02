import * as core from './deal-recall-audit-core.mjs';
import { DEAL_RECALL_TIMING_V1_DEPLOYED_AT, normalizeDealTiming, timingHoursBetween, validTimingIso } from './deal-recall-timing.mjs';

export const OLX_SCHEDULE_INTERVAL_HOURS = 2;
export { buildDealRecallAuditMarkdown as buildDealRecallAuditMarkdownCore } from './deal-recall-audit-core.mjs';

const STRATEGIC_RE = /\bzelda\b|game\s*cube|gamecube|\bps\s*[12]\b|playstation\s*[12]/i;

function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return { count: 0, p50: null, p75: null, p90: null, max: null };
  const percentile = (p) => sorted[Math.ceil((p / 100) * sorted.length) - 1];
  return { count: sorted.length, p50: percentile(50), p75: percentile(75), p90: percentile(90), max: sorted.at(-1) };
}

function timingStrata(record, item) {
  const targetText = `${record.target ?? ''} ${record.platform ?? ''} ${record.title ?? ''}`.toLowerCase();
  const result = ['All eligible'];
  const zelda = /\bzelda\b/.test(targetText);
  const zeldaNes = zelda && /\bnes\b|nintendo entertainment system/.test(targetText);
  if (zeldaNes) result.push('Zelda NES');
  if (zelda) result.push('Zelda');
  if (/game\s*cube|gamecube/.test(targetText)) result.push('GameCube');
  if (/\bps\s*[12]\b|playstation\s*[12]/.test(targetText)) result.push('PS1/PS2');
  if (item?.isBundle || record?.bundle?.isBundle) result.push('Bundles');
  if (STRATEGIC_RE.test(targetText) || item?.isBundle || record?.bundle?.isBundle) result.push('High Priority');
  return [...new Set(result)];
}

function timingRecord(record, item) {
  const timing = normalizeDealTiming(item?.dealTiming);
  if (!timing) return { ...record, dealTiming: null, timingComplete: false, timingStrata: [] };
  const enriched = {
    ...record,
    dealTiming: timing,
    firstDirectObservedAt: timing.firstDirectObservedAt,
    detailSelectedAt: timing.detailSelectedAt,
    detailFetchedAt: timing.detailFetchedAt,
    firstReferenceFoundAt: timing.firstReferenceFoundAt,
    firstDecisionAt: timing.firstDecisionAt,
    firstWatchOrBetterAt: timing.firstWatchOrBetterAt,
    firstStrongAt: timing.firstStrongAt,
    firstBlastAt: timing.firstBlastAt,
    detailDeferredRunsBeforeSelection: timing.detailDeferredRunsBeforeSelection,
    t0ToT1Hours: timingHoursBetween(timing.firstDirectObservedAt, timing.detailSelectedAt),
    t1ToT2Hours: timingHoursBetween(timing.detailSelectedAt, timing.detailFetchedAt),
    t2ToT3Hours: timingHoursBetween(timing.detailFetchedAt, timing.firstReferenceFoundAt),
    t3ToT4Hours: timingHoursBetween(timing.firstReferenceFoundAt, timing.firstDecisionAt),
    t0ToT4Hours: timingHoursBetween(timing.firstDirectObservedAt, timing.firstDecisionAt)
  };
  enriched.timingComplete = [
    enriched.firstDirectObservedAt,
    enriched.detailSelectedAt,
    enriched.detailFetchedAt,
    enriched.firstReferenceFoundAt,
    enriched.firstDecisionAt
  ].every(Boolean);
  enriched.timingStrata = timingStrata(enriched, item);
  return enriched;
}

function timingRecordFromSnapshot(entry) {
  const snapshot = entry?.snapshot ?? entry;
  const listing = snapshot?.listing ?? {};
  const timing = normalizeDealTiming(snapshot?.dealTiming);
  if (!timing) return null;
  const key = entry?.key ?? listing.queueKey
    ?? (listing.source && (listing.id ?? listing.listingId) ? `${listing.source}:${listing.id ?? listing.listingId}` : null);
  const record = {
    key,
    id: listing.id ?? listing.listingId ?? null,
    listingId: listing.id ?? listing.listingId ?? null,
    url: listing.url ?? null,
    title: listing.title ?? null,
    marketplace: listing.source ?? null,
    platform: listing.platform ?? null,
    category: listing.sourceTriage?.category ?? listing.sourceTriage?.dealType ?? null,
    ask: listing.price ?? null,
    askingPrice: listing.price ?? null,
    currency: listing.currency ?? null,
    target: listing.sourceTriage?.identifiedTarget ?? listing.platform ?? null,
    bundle: { isBundle: Boolean(listing.isBundle) },
    alertableClass: listing.dealScore?.class ?? null,
    deferReason: null,
    source: 'persisted-snapshot'
  };
  return timingRecord(record, { dealTiming: timing, isBundle: Boolean(listing.isBundle) });
}

function timelineIdentity(row) {
  return [
    row?.key ?? row?.listingId ?? 'unknown',
    validTimingIso(row?.firstDirectObservedAt) ?? ''
  ].join('|');
}

function isPostDeployTiming(row) {
  const firstObserved = Date.parse(row?.firstDirectObservedAt ?? '');
  const deployedAt = Date.parse(DEAL_RECALL_TIMING_V1_DEPLOYED_AT);
  return Number.isFinite(firstObserved) && Number.isFinite(deployedAt) && firstObserved >= deployedAt;
}

function earliestTimingIso(...values) {
  const candidates = values
    .map((value) => validTimingIso(value))
    .filter(Boolean)
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return candidates[0] ?? null;
}

function deferredRunsForFirstSelection(rows, detailSelectedAt) {
  if (!detailSelectedAt) return null;
  const values = rows
    .filter((row) => validTimingIso(row?.detailSelectedAt) === detailSelectedAt)
    .map((row) => Number(row?.detailDeferredRunsBeforeSelection))
    .filter((value) => Number.isInteger(value) && value >= 0);
  return values.length ? Math.min(...values) : null;
}

function coalesceTimingRows(left, right) {
  const firstDirectObservedAt = validTimingIso(left?.firstDirectObservedAt)
    ?? validTimingIso(right?.firstDirectObservedAt);
  const detailSelectedAt = earliestTimingIso(left?.detailSelectedAt, right?.detailSelectedAt);
  const detailFetchedAt = earliestTimingIso(left?.detailFetchedAt, right?.detailFetchedAt);
  const firstReferenceFoundAt = earliestTimingIso(left?.firstReferenceFoundAt, right?.firstReferenceFoundAt);
  const firstDecisionAt = earliestTimingIso(left?.firstDecisionAt, right?.firstDecisionAt);
  const firstWatchOrBetterAt = earliestTimingIso(left?.firstWatchOrBetterAt, right?.firstWatchOrBetterAt);
  const firstStrongAt = earliestTimingIso(left?.firstStrongAt, right?.firstStrongAt);
  const firstBlastAt = earliestTimingIso(left?.firstBlastAt, right?.firstBlastAt);
  const detailDeferredRunsBeforeSelection = deferredRunsForFirstSelection(
    [left, right], detailSelectedAt
  );
  const timing = normalizeDealTiming({
    version: left?.dealTiming?.version ?? right?.dealTiming?.version,
    firstDirectObservedAt,
    detailSelectedAt,
    detailFetchedAt,
    firstReferenceFoundAt,
    firstDecisionAt,
    firstWatchOrBetterAt,
    firstStrongAt,
    firstBlastAt,
    detailDeferredRunsBeforeSelection
  });
  if (!timing) return left;

  const representative = [left, right].find(
    (row) => validTimingIso(row?.firstDecisionAt) === firstDecisionAt
  ) ?? left;
  const coalesced = {
    ...representative,
    dealTiming: timing,
    firstDirectObservedAt: timing.firstDirectObservedAt,
    detailSelectedAt: timing.detailSelectedAt,
    detailFetchedAt: timing.detailFetchedAt,
    firstReferenceFoundAt: timing.firstReferenceFoundAt,
    firstDecisionAt: timing.firstDecisionAt,
    firstWatchOrBetterAt: timing.firstWatchOrBetterAt,
    firstStrongAt: timing.firstStrongAt,
    firstBlastAt: timing.firstBlastAt,
    detailDeferredRunsBeforeSelection: timing.detailDeferredRunsBeforeSelection,
    t0ToT1Hours: timingHoursBetween(timing.firstDirectObservedAt, timing.detailSelectedAt),
    t1ToT2Hours: timingHoursBetween(timing.detailSelectedAt, timing.detailFetchedAt),
    t2ToT3Hours: timingHoursBetween(timing.detailFetchedAt, timing.firstReferenceFoundAt),
    t3ToT4Hours: timingHoursBetween(timing.firstReferenceFoundAt, timing.firstDecisionAt),
    t0ToT4Hours: timingHoursBetween(timing.firstDirectObservedAt, timing.firstDecisionAt),
    timingStrata: [...new Set([...(left?.timingStrata ?? []), ...(right?.timingStrata ?? [])])]
  };
  coalesced.timingComplete = [
    coalesced.firstDirectObservedAt,
    coalesced.detailSelectedAt,
    coalesced.detailFetchedAt,
    coalesced.firstReferenceFoundAt,
    coalesced.firstDecisionAt
  ].every(Boolean);
  return coalesced;
}

function dedupeTimingRows(rows) {
  const unique = new Map();
  for (const row of rows) {
    if (!row?.dealTiming) continue;
    const key = timelineIdentity(row);
    const old = unique.get(key);
    unique.set(key, old ? coalesceTimingRows(old, row) : row);
  }
  return [...unique.values()];
}

function stratumSummary(rows, name) {
  const members = rows.filter((row) => row.timingStrata.includes(name));
  const selected = members.filter((row) => row.detailSelectedAt);
  const sameRun = selected.filter((row) => row.detailDeferredRunsBeforeSelection === 0);
  const complete = members.filter((row) => row.timingComplete);
  return {
    count: members.length,
    completeTimelines: complete.length,
    sameRunDetailSelectionRate: selected.length ? Number((sameRun.length / selected.length).toFixed(4)) : null,
    sameRunSelected: sameRun.length,
    selectedWithTiming: selected.length,
    t0_to_t1: distribution(members.map((row) => row.t0ToT1Hours)),
    t1_to_t2: distribution(members.map((row) => row.t1ToT2Hours)),
    t2_to_t3: distribution(members.map((row) => row.t2ToT3Hours)),
    t3_to_t4: distribution(members.map((row) => row.t3ToT4Hours)),
    t0_to_t4: distribution(members.map((row) => row.t0ToT4Hours))
  };
}

export function buildDealRecallAudit({
  items = [], selectedItems = [], listings = [], historicalSnapshots = null, runOutcomes = new Map(), runContext = {},
  now = new Date().toISOString(), scheduleIntervalHours = OLX_SCHEDULE_INTERVAL_HOURS
} = {}) {
  const audit = core.buildDealRecallAudit({
    items, selectedItems, listings, runOutcomes, runContext, now, scheduleIntervalHours
  });
  const itemByKey = new Map(items.map((item) => [item.key, item]));
  const records = audit.records.map((record) => timingRecord(record, itemByKey.get(record.key)));
  const currentKnownTimings = records.filter((record) => record.dealTiming);
  const persistedHistory = Array.isArray(historicalSnapshots)
    ? historicalSnapshots
    : Array.isArray(items?.dealTimingHistory) ? items.dealTimingHistory : [];
  const persistedKnownTimings = persistedHistory.map(timingRecordFromSnapshot).filter(Boolean);
  const knownTimings = dedupeTimingRows([...currentKnownTimings, ...persistedKnownTimings]);
  // Version-1 can recover an old, trustworthy Direct firstDiscoveredAt when a legacy
  // queue entry is first selected after deployment. Keep that historical evidence for
  // diagnostics, but the rigorous latency sample and maturity gate must contain only
  // lifecycles whose T0 itself began after the timing instrumentation was deployed.
  const instrumented = knownTimings.filter(isPostDeployTiming);
  const excludedPreDeploy = knownTimings.filter((record) => !isPostDeployTiming(record));
  const currentInstrumented = currentKnownTimings.filter(isPostDeployTiming);
  const persistedInstrumented = persistedKnownTimings.filter(isPostDeployTiming);
  const complete = instrumented.filter((record) => record.timingComplete);
  const stratumNames = ['All eligible', 'High Priority', 'Zelda NES', 'Zelda', 'GameCube', 'PS1/PS2', 'Bundles'];
  const strata = Object.fromEntries(stratumNames.map((name) => [name, stratumSummary(instrumented, name)]));
  const strategicSameRunViolations = instrumented
    .filter((record) => record.timingStrata.includes('High Priority')
      && Number(record.detailDeferredRunsBeforeSelection) > 0)
    .sort((a, b) => Number(b.detailDeferredRunsBeforeSelection) - Number(a.detailDeferredRunsBeforeSelection)
      || Number(b.t0ToT1Hours ?? -Infinity) - Number(a.t0ToT1Hours ?? -Infinity))
    .map((record) => ({
      key: record.key,
      listingId: record.listingId,
      title: record.title,
      platform: record.platform,
      strata: record.timingStrata.filter((name) => name !== 'All eligible'),
      firstDirectObservedAt: record.firstDirectObservedAt,
      detailSelectedAt: record.detailSelectedAt,
      waitHours: record.t0ToT1Hours,
      runsMissed: record.detailDeferredRunsBeforeSelection,
      finalDecision: record.alertableClass ?? null,
      deferReason: record.deferReason ?? 'detail-queue-capacity',
      url: record.url
    }));

  const latencyDistributionsHours = {
    ...audit.latencyDistributionsHours,
    t0_to_t1_detail_selection: distribution(instrumented.map((record) => record.t0ToT1Hours)),
    t1_to_t2_detail_fetch: distribution(instrumented.map((record) => record.t1ToT2Hours)),
    t2_to_t3_first_reference: distribution(instrumented.map((record) => record.t2ToT3Hours)),
    t3_to_t4_final_decision: distribution(instrumented.map((record) => record.t3ToT4Hours)),
    t0_to_t4_time_to_deal: distribution(instrumented.map((record) => record.t0ToT4Hours))
  };
  if (instrumented.some((record) => record.firstReferenceFoundAt)) {
    latencyDistributionsHours.discovery_to_first_reference_found = distribution(
      instrumented.map((record) => timingHoursBetween(record.firstDirectObservedAt, record.firstReferenceFoundAt))
    );
  }
  if (instrumented.some((record) => record.firstWatchOrBetterAt)) {
    latencyDistributionsHours.discovery_to_shortlist_watch_or_better = distribution(
      instrumented.map((record) => timingHoursBetween(record.firstDirectObservedAt, record.firstWatchOrBetterAt))
    );
  }

  return {
    ...audit,
    scheduleIntervalHours,
    methodology: {
      ...audit.methodology,
      estimatedRunsWaited: `floor(queue age / ${scheduleIntervalHours}-hour OLX Heavy cadence); exact same-run detail selection uses persisted detailDeferredRunsBeforeSelection for instrumented rows.`,
      discoveryAt: 'T0 is the Direct review-queue firstDiscoveredAt captured before detail selection; olx-seen.firstSeenAt is not used for T0 because it is written only after detail/triage.',
      firstReferenceFound: 'For timingVersion=1 rows, firstReferenceFoundAt is monotonic and set only when a conservative reference first exists; legacy rows remain unknown.',
      shortlistLatency: 'For timingVersion=1 rows, firstDecisionAt / firstWatchOrBetterAt are monotonic and set only on a final valuation outcome; legacy rows remain unknown.',
      leftCensoring: `dealTiming.version=1 may preserve trustworthy pre-deploy Direct discovery timestamps when an old queue entry is selected later; the rigorous sample explicitly requires firstDirectObservedAt >= ${DEAL_RECALL_TIMING_V1_DEPLOYED_AT}. Earlier timing rows remain historical diagnostics only and are excluded from strata, latency percentiles, SLO violations and the volume gate.`,
      persistedTimingHistory: 'Completed instrumented timelines are read from the valuation queue snapshots/snapshotHistory for aggregate timing only; current run backlog/selection metrics continue to use only the current eligible queue population.'
    },
    timingSample: {
      sampleStartAt: DEAL_RECALL_TIMING_V1_DEPLOYED_AT,
      currentKnownTimingRows: currentKnownTimings.length,
      currentInstrumentedTimelines: currentInstrumented.length,
      persistedSnapshotRowsConsidered: persistedKnownTimings.length,
      persistedPostDeployTimelines: persistedInstrumented.length,
      knownTimingTimelines: knownTimings.length,
      excludedPreDeployTimelines: excludedPreDeploy.length,
      instrumentedTimelines: instrumented.length,
      completeT0T4Timelines: complete.length,
      minimumCompleteTimelinesForVerdict: 30,
      volumeGateMet: complete.length >= 30,
      normalHeavyRunGate: 'tracked separately; do not infer scheduled-run count from listing timestamps'
    },
    timingStrata: strata,
    strategicSameRunViolations,
    latencyDistributionsHours,
    timingHistoryRecords: instrumented,
    records
  };
}

function display(value) {
  if (value == null) return '—';
  return typeof value === 'number' ? Number(value.toFixed(3)) : value;
}

export function buildDealRecallAuditMarkdown(audit) {
  const base = core.buildDealRecallAuditMarkdown(audit);
  const violations = audit.strategicSameRunViolations ?? [];
  const lines = [
    '## 🚨 Strategic same-run SLO violations', '',
    '> Delayed strategic candidates are shown before aggregate metrics. A delayed candidate is not a false negative: the system found it, but detail selection missed its first Heavy run.', ''
  ];
  if (!violations.length) {
    lines.push('No strategic same-run violations in the currently instrumented sample.', '');
  } else {
    lines.push('| Listing | Strata | T0 | T1 | Wait (h) | Runs missed | Decision | Reason |',
      '|---|---|---|---|---:|---:|---|---|');
    for (const row of violations) {
      const listing = row.url ? `[${String(row.title ?? row.listingId).replace(/\|/g, '\\|')}](${row.url})` : String(row.title ?? row.listingId ?? '—');
      lines.push(`| ${listing} | ${(row.strata ?? []).join(', ')} | ${row.firstDirectObservedAt ?? '—'} | ${row.detailSelectedAt ?? '—'} | ${display(row.waitHours)} | ${row.runsMissed ?? '—'} | ${row.finalDecision ?? '—'} | ${row.deferReason ?? '—'} |`);
    }
    lines.push('');
  }

  const sample = audit.timingSample ?? {};
  lines.push('## Monotonic T0 → T4 timing sample', '',
    `- **Rigorous sample starts at:** ${sample.sampleStartAt ?? 'unknown'}`,
    `- **Current known timing rows:** ${sample.currentKnownTimingRows ?? sample.currentInstrumentedTimelines ?? 0}`,
    `- **Current post-deploy instrumented rows:** ${sample.currentInstrumentedTimelines ?? 0}`,
    `- **Persisted snapshot/history rows considered:** ${sample.persistedSnapshotRowsConsidered ?? 0}`,
    `- **Known timing timelines (historical + rigorous):** ${sample.knownTimingTimelines ?? sample.instrumentedTimelines ?? 0}`,
    `- **Excluded pre-deploy timing timelines:** ${sample.excludedPreDeployTimelines ?? 0}`,
    `- **Unique post-deploy instrumented timelines:** ${sample.instrumentedTimelines ?? 0}`,
    `- **Complete T0 → T4 timelines:** ${sample.completeT0T4Timelines ?? 0} / ${sample.minimumCompleteTimelinesForVerdict ?? 30} minimum`,
    `- **Volume gate:** ${sample.volumeGateMet ? 'MET' : 'COLLECTING'}`,
    `- **Normal Heavy run gate:** ${sample.normalHeavyRunGate ?? 'unknown'}`, '',
    '| Stratum | timed | complete | same-run detail | T0→T1 p90 h | T0→T4 p90 h |',
    '|---|---:|---:|---:|---:|---:|');
  for (const [name, stats] of Object.entries(audit.timingStrata ?? {})) {
    const rate = stats.sameRunDetailSelectionRate == null ? '—' : `${(stats.sameRunDetailSelectionRate * 100).toFixed(1)}%`;
    lines.push(`| ${name} | ${stats.count} | ${stats.completeTimelines} | ${rate} | ${display(stats.t0_to_t1?.p90)} | ${display(stats.t0_to_t4?.p90)} |`);
  }
  lines.push('');

  const marker = '## Run metrics';
  return base.includes(marker)
    ? base.replace(marker, `${lines.join('\n')}\n${marker}`)
    : `${lines.join('\n')}\n${base}`;
}
