import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson } from './atomic-write.mjs';

const ROOT = process.cwd();
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DEFAULT_BASELINE_PATH = path.join(ROOT, 'config', 'olx-serp-recall-baseline.json');

const validIso = (value) => {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};
const finite = (value) => Number.isFinite(Number(value)) ? Number(value) : null;
const clean = (value) => String(value ?? '').trim();

async function readJson(file, fallback = null) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

function normalizeText(value) {
  return clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function olxRecallBuckets(value) {
  const text = normalizeText(value);
  const buckets = new Set();
  if (/\bzelda\b/.test(text)) buckets.add('zelda');
  if (/game\s*cube|gamecube|\bngc\b/.test(text)) buckets.add('gamecube');
  if (/nintendo\s*64|\bn64\b/.test(text)) buckets.add('n64');
  if (/super\s+nintendo|\bsnes\b/.test(text)) buckets.add('snes');
  if (/\bnes\b|nintendo entertainment system/.test(text)) buckets.add('nes');
  if (/game\s*boy\s*advance|gameboy\s*advance|\bgba\b/.test(text)) buckets.add('gba');
  if (/game\s*boy\s*colou?r|gameboy\s*colou?r|\bgbc\b/.test(text)) buckets.add('gbc');
  if (/game\s*boy|gameboy/.test(text)) buckets.add('game-boy');
  if (/\b3ds\b/.test(text)) buckets.add('3ds');
  if (/\b(?:nintendo\s*)?ds\b|\bnds\b/.test(text)) buckets.add('ds');
  if (/wii\s*u/.test(text)) buckets.add('wii-u');
  if (/\bwii\b/.test(text)) buckets.add('wii');
  if (/playstation\s*(?:1|one)|\bps1\b|\bpsx\b/.test(text)) buckets.add('ps1');
  if (/playstation\s*2|\bps2\b/.test(text)) buckets.add('ps2');
  if (/mega\s*drive|master\s*system|dreamcast|sega\s*saturn|\bsaturn\b|mega[\s-]*cd|\bsega\b/.test(text)) buckets.add('sega');
  if (/\b(?:lote|lot|bundle|pack|conjunto|colecao|collection)\b/.test(text)) buckets.add('bundle');
  if (/\b(?:consola|console)\b|\bps2\s*fat\b|\bps2\s*slim\b/.test(text)) buckets.add('console-hardware');
  if (buckets.size === 0) buckets.add('other-targeted');
  return [...buckets];
}

function countBuckets(items, textFor) {
  const counts = {};
  for (const item of items) {
    for (const bucket of olxRecallBuckets(textFor(item))) counts[bucket] = (counts[bucket] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function percentile(values, p) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[index].toFixed(2));
}

function round(value, digits = 2) {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

function querySummary(runs) {
  const summary = new Map();
  for (const run of runs) {
    for (const query of run.queryFamilies ?? []) {
      const key = query.label || query.query || 'unknown';
      const row = summary.get(key) ?? { label: key, runs: 0, resultAppearances: 0, errors: 0 };
      row.runs += 1;
      row.resultAppearances += Number(query.uniqueIds) || 0;
      row.errors += Array.isArray(query.errors) ? query.errors.length : 0;
      summary.set(key, row);
    }
  }
  return [...summary.values()].sort((a, b) => a.label.localeCompare(b.label));
}

function historicalRunProfile(baseline) {
  const runs = Array.isArray(baseline?.healthyRuns) ? baseline.healthyRuns : [];
  const average = (field) => {
    const values = runs.map((run) => finite(run?.[field])).filter(Number.isFinite);
    return values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
  };
  return {
    sampleRuns: runs.length,
    runs,
    averages: {
      searchCount: average('searchCount'),
      searchRequests: average('searchRequests'),
      directLinksFound: average('directLinksFound'),
      eligible: average('eligible'),
      newOrReevaluatedCandidates: average('newOrReevaluatedCandidates'),
      detailAttempts: average('detailAttempts'),
      detailSuccesses: average('detailSuccesses')
    }
  };
}

export function updateOlxSerpRecallState(previous, {
  observedAt,
  result,
  observations = [],
  retentionDays = 14,
  maxListings = 3000
}) {
  const nowIso = validIso(observedAt) ?? new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const safeRetentionDays = Math.max(1, Number(retentionDays) || 14);
  const safeMaxListings = Math.max(1, Math.trunc(Number(maxListings) || 3000));
  const cutoff = nowMs - safeRetentionDays * DAY_MS;
  const state = {
    version: 1,
    runs: Array.isArray(previous?.runs) ? previous.runs : [],
    listings: previous?.listings && typeof previous.listings === 'object' ? { ...previous.listings } : {}
  };

  const acceptedIds = new Set((result?.additions ?? []).map((item) => String(item?.listingId ?? item?.id ?? '')).filter(Boolean));
  const byId = new Map();
  for (const raw of observations) {
    const id = clean(raw?.listingId);
    if (!id) continue;
    const current = byId.get(id) ?? { ...raw, queryFamilies: [] };
    current.queryFamilies = [...new Set([...(current.queryFamilies ?? []), clean(raw?.queryFamily)].filter(Boolean))].sort();
    if (!current.providerTime && raw?.providerTime) current.providerTime = raw.providerTime;
    byId.set(id, current);
  }

  let firstObservedThisRun = 0;
  for (const [id, observation] of byId) {
    const prior = state.listings[id];
    if (!prior) firstObservedThisRun += 1;
    const queryFamilies = [...new Set([...(prior?.queryFamilies ?? []), ...(observation.queryFamilies ?? [])])].sort();
    const accepted = acceptedIds.has(id);
    state.listings[id] = {
      listingId: id,
      url: clean(observation.url) || prior?.url || null,
      title: clean(observation.title) || prior?.title || null,
      price: finite(observation.price) ?? prior?.price ?? null,
      firstObservedAt: prior?.firstObservedAt ?? nowIso,
      lastObservedAt: nowIso,
      queryFamilies,
      firstProviderTime: prior?.firstProviderTime ?? observation.providerTime ?? null,
      everEvidenceAccepted: Boolean(prior?.everEvidenceAccepted || accepted),
      firstEvidenceAcceptedAt: prior?.firstEvidenceAcceptedAt ?? (accepted ? nowIso : null)
    };
  }

  for (const [id, listing] of Object.entries(state.listings)) {
    const last = Date.parse(listing?.lastObservedAt ?? listing?.firstObservedAt ?? '');
    if (!Number.isFinite(last) || last < cutoff) delete state.listings[id];
  }
  state.listings = Object.fromEntries(
    Object.entries(state.listings)
      .sort(([idA, a], [idB, b]) => Date.parse(b?.lastObservedAt ?? b?.firstObservedAt ?? '') - Date.parse(a?.lastObservedAt ?? a?.firstObservedAt ?? '') || idA.localeCompare(idB))
      .slice(0, safeMaxListings)
  );

  const queryFamilies = (result?.search?.queries ?? []).map((query) => ({
    label: clean(query?.label) || null,
    query: clean(query?.query) || null,
    uniqueIds: Number(query?.uniqueIds) || 0,
    pagesFetched: Number(query?.pagesFetched) || 0,
    errors: Array.isArray(query?.errors) ? query.errors : []
  }));
  const summedQueryIds = queryFamilies.reduce((sum, query) => sum + query.uniqueIds, 0);
  const safeCards = Number(result?.search?.cardCount) || byId.size;
  const run = {
    observedAt: nowIso,
    providerRequests: Number(result?.search?.requests) || 0,
    successfulRequests: Number(result?.search?.successfulRequests) || 0,
    errorCount: Number(result?.search?.errorCount) || 0,
    safeCards,
    duplicateAppearancesAcrossQueries: Math.max(0, summedQueryIds - safeCards),
    firstObservedThisRun,
    evidenceBackedCandidates: Array.isArray(result?.additions) ? result.additions.length : 0,
    evidenceRejected: Number(result?.evidenceRejected) || 0,
    feedNew: Number(result?.feed?.meta?.addedThisRun) || 0,
    globallyNotifiable: Number(result?.notifications?.notificationCount) || 0,
    queryFamilies
  };
  state.runs = [...state.runs, run]
    .filter((entry) => Date.parse(entry?.observedAt ?? '') >= cutoff)
    .slice(-Math.ceil(safeRetentionDays * 48 + 8));
  state.meta = {
    generatedAt: nowIso,
    retentionDays: safeRetentionDays,
    maxListings: safeMaxListings,
    runCount: state.runs.length,
    listingCount: Object.keys(state.listings).length
  };
  return { state, run };
}

export function buildOlxSerpRecallAudit({ state, directSeen, baseline, downstreamAudit, now }) {
  const generatedAt = validIso(now) ?? new Date().toISOString();
  const comparisonWindowDays = Math.max(1, Number(baseline?.comparisonWindowDays) || 7);
  const healthyCutoff = validIso(baseline?.directHealthyCutoff);
  const directWindowStart = healthyCutoff ? Date.parse(healthyCutoff) - comparisonWindowDays * DAY_MS : NaN;
  const directWindowEnd = healthyCutoff ? Date.parse(healthyCutoff) : NaN;
  const directRows = Object.entries(directSeen?.ids ?? {})
    .map(([listingId, row]) => ({ listingId, ...row }))
    .filter((row) => {
      const first = Date.parse(row?.firstSeenAt ?? '');
      return Number.isFinite(first) && first >= directWindowStart && first <= directWindowEnd;
    });

  const runs = Array.isArray(state?.runs) ? state.runs : [];
  const listingRows = Object.values(state?.listings ?? {});
  const firstRunMs = runs.length ? Date.parse(runs[0].observedAt) : NaN;
  const observedWindowHours = Number.isFinite(firstRunMs)
    ? Math.max(0, (Date.parse(generatedAt) - firstRunMs) / HOUR_MS)
    : 0;
  const currentWindowStart = Date.parse(generatedAt) - comparisonWindowDays * DAY_MS;
  const currentRows = listingRows.filter((row) => Date.parse(row?.firstObservedAt ?? '') >= currentWindowStart);
  const providerAgeMinutes = currentRows
    .map((row) => finite(row?.firstProviderTime?.ageMinutes))
    .filter(Number.isFinite);

  const directRatePerDay = directRows.length / comparisonWindowDays;
  const currentRatePerDay = observedWindowHours > 0 ? currentRows.length / (observedWindowHours / 24) : null;
  const directionalRateRatio = Number.isFinite(currentRatePerDay) && directRatePerDay > 0
    ? round(currentRatePerDay / directRatePerDay, 3)
    : null;

  const totals = runs.reduce((acc, run) => {
    for (const key of ['providerRequests', 'successfulRequests', 'errorCount', 'safeCards', 'duplicateAppearancesAcrossQueries', 'firstObservedThisRun', 'evidenceBackedCandidates', 'evidenceRejected', 'feedNew', 'globallyNotifiable']) {
      acc[key] += Number(run?.[key]) || 0;
    }
    return acc;
  }, {
    providerRequests: 0, successfulRequests: 0, errorCount: 0, safeCards: 0,
    duplicateAppearancesAcrossQueries: 0, firstObservedThisRun: 0,
    evidenceBackedCandidates: 0, evidenceRejected: 0, feedNew: 0, globallyNotifiable: 0
  });

  const maturity = observedWindowHours >= comparisonWindowDays * 24 ? 'full-window' : observedWindowHours >= 24 ? 'partial-window' : 'collecting';
  return {
    version: 1,
    generatedAt,
    status: maturity,
    exactRecallPercent: null,
    exactRecallUnavailableReason: 'Direct OLX discovery is unavailable, so there is no legitimate contemporaneous listing-level ground truth. Historical direct discovery and current SERP recovery have materially different query breadth and filtering.',
    comparison: {
      windowDays: comparisonWindowDays,
      observedSerpWindowHours: round(observedWindowHours),
      maturity,
      currentSerpUniqueSafeListings: currentRows.length,
      currentSerpUniqueSafeListingsPerDayDirectional: round(currentRatePerDay),
      historicalDirectUniqueFirstSeen: directRows.length,
      historicalDirectUniqueFirstSeenPerDay: round(directRatePerDay),
      directionalNewListingRateRatio: directionalRateRatio,
      warning: 'Directional rate ratio is not recall: SERP rows require a recent indexed result with reliable own-price evidence, while historical direct seen-state covered the much broader 62-search direct surface.'
    },
    bucketCoverage: {
      currentSerp: countBuckets(currentRows, (row) => `${row?.title ?? ''} ${row?.url ?? ''}`),
      historicalDirect: countBuckets(directRows, (row) => row?.url ?? '')
    },
    providerAgeAtFirstObservationMinutes: {
      count: providerAgeMinutes.length,
      p50: percentile(providerAgeMinutes, 50),
      p95: percentile(providerAgeMinutes, 95),
      max: providerAgeMinutes.length ? round(Math.max(...providerAgeMinutes)) : null,
      note: 'This is provider-reported listing age when first observed by the recovery lane. Relative Google snippets are rounded and therefore approximate; absolute dates have day-level precision.'
    },
    recoveryRuns: {
      count: runs.length,
      totals,
      queryFamilies: querySummary(runs)
    },
    historicalDirectProfile: historicalRunProfile(baseline),
    downstreamTiming: downstreamAudit?.timings ?? null,
    nextEvidenceGate: maturity === 'collecting'
      ? 'Collect at least 24 hours of shadow provenance before making a coverage change.'
      : maturity === 'partial-window'
        ? 'Use bucket gaps and provider-age distribution directionally; wait for a full comparison window before treating rate differences as stable.'
        : 'A full shadow window exists; investigate persistent bucket/rate gaps before changing query coverage or cadence.'
  };
}

export function buildOlxSerpRecallMarkdown(audit) {
  const c = audit.comparison;
  const age = audit.providerAgeAtFirstObservationMinutes;
  const rows = [
    '# OLX SERP recovery recall / index-delay audit',
    '',
    `Generated: ${audit.generatedAt}`,
    `Status: **${audit.status}**`,
    '',
    '## Recall truth',
    '',
    `- Exact recall: **unavailable** (${audit.exactRecallUnavailableReason})`,
    `- SERP shadow window: **${c.observedSerpWindowHours ?? 0} h** / ${c.windowDays} days.`,
    `- Current unique safe SERP listings: **${c.currentSerpUniqueSafeListings}** (${c.currentSerpUniqueSafeListingsPerDayDirectional ?? 'n/a'}/day directional).`,
    `- Historical direct first-seen listings: **${c.historicalDirectUniqueFirstSeen}** (${c.historicalDirectUniqueFirstSeenPerDay}/day).`,
    `- Directional new-listing rate ratio: **${c.directionalNewListingRateRatio ?? 'n/a'}** — this is not a recall percentage.`,
    '',
    '## Provider age at first observation',
    '',
    `- Samples with retained provider age: **${age.count}**.`,
    `- p50: **${age.p50 ?? 'n/a'} min**; p95: **${age.p95 ?? 'n/a'} min**; max: **${age.max ?? 'n/a'} min**.`,
    '',
    '## Recovery runs',
    '',
    `- Runs retained: **${audit.recoveryRuns.count}**.`,
    `- Provider requests: **${audit.recoveryRuns.totals.providerRequests}**; errors: **${audit.recoveryRuns.totals.errorCount}**.`,
    `- Safe indexed cards: **${audit.recoveryRuns.totals.safeCards}**; first-observed: **${audit.recoveryRuns.totals.firstObservedThisRun}**.`,
    `- Evidence-backed candidates: **${audit.recoveryRuns.totals.evidenceBackedCandidates}**; evidence rejects: **${audit.recoveryRuns.totals.evidenceRejected}**.`,
    `- Feed-new: **${audit.recoveryRuns.totals.feedNew}**; globally-notifiable: **${audit.recoveryRuns.totals.globallyNotifiable}**.`,
    '',
    '## Bucket coverage',
    '',
    '| Bucket | SERP shadow | Historical direct |',
    '|---|---:|---:|'
  ];
  const buckets = [...new Set([
    ...Object.keys(audit.bucketCoverage.currentSerp ?? {}),
    ...Object.keys(audit.bucketCoverage.historicalDirect ?? {})
  ])].sort();
  for (const bucket of buckets) {
    rows.push(`| ${bucket} | ${audit.bucketCoverage.currentSerp?.[bucket] ?? 0} | ${audit.bucketCoverage.historicalDirect?.[bucket] ?? 0} |`);
  }
  rows.push('', `> ${c.warning}`, '', `**Next evidence gate:** ${audit.nextEvidenceGate}`, '');
  return rows.join('\n');
}

export async function recordOlxSerpRecallRun({
  observedAt,
  result,
  observations = [],
  statePath,
  auditJsonPath,
  auditMdPath,
  directSeenPath,
  downstreamAuditPath,
  baselinePath = DEFAULT_BASELINE_PATH
}) {
  const baseline = await readJson(baselinePath, { version: 1, comparisonWindowDays: 7, serpRetentionDays: 14, healthyRuns: [] });
  const previous = await readJson(statePath, { version: 1, runs: [], listings: {} });
  const { state, run } = updateOlxSerpRecallState(previous, {
    observedAt,
    result,
    observations,
    retentionDays: baseline?.serpRetentionDays ?? 14,
    maxListings: baseline?.serpMaxListings ?? 3000
  });
  const directSeen = await readJson(directSeenPath, { ids: {} });
  const downstreamAudit = await readJson(downstreamAuditPath, null);
  const audit = buildOlxSerpRecallAudit({ state, directSeen, baseline, downstreamAudit, now: observedAt });
  await atomicWriteJson(statePath, state);
  await atomicWriteJson(auditJsonPath, audit);
  await fs.writeFile(auditMdPath, `${buildOlxSerpRecallMarkdown(audit)}\n`);
  console.log(`OLX SERP recall audit: ${run.safeCards} safe cards, ${run.firstObservedThisRun} first-observed, ${run.evidenceBackedCandidates} evidence-backed; shadow status ${audit.status}, exact recall unavailable by design.`);
  return { state, run, audit };
}
