import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson, atomicWriteText, readConsistentGeneration } from './atomic-write.mjs';
import { pathToFileURL } from 'node:url';
import { publisherRunMetadata } from './discord-natural-alerts.mjs';
import { compareDeals } from './deal-score.mjs';
import { listingAuthenticity, listingCompleteness } from './listing-text-signals.mjs';
import {
  isCurrentValuationReport,
  VALUATION_REPORT_POLICY_COMPONENTS,
  VALUATION_REPORT_POLICY_VERSION
} from './valuation-report-policy.mjs';
import {
  notificationKey,
  observeNotification,
  readNotificationState,
  writeNotificationState
} from './notification-state.mjs';

const DATA_DIR = path.resolve('data');
const INPUT_PATH = path.join(DATA_DIR, 'cex-review.json');
const OUTPUT_JSON_PATH = path.join(DATA_DIR, 'deal-shortlist.json');
const OUTPUT_MD_PATH = path.join(DATA_DIR, 'deal-shortlist.md');
const GENERATION_MANIFEST_PATH = path.join(DATA_DIR, 'enrich-cex-generation.json');
const NOTIFICATION_STATE_PATH = path.join(DATA_DIR, 'notification-state.json');
const DEFAULT_LIMIT = 10;
const ALERT_CLASSES = new Set(['🔥 Strong Deal', '🔥 GRANDA BLAST']);
const SURFACED_CLASSES = new Set(['👀 Watch', '🔥 Strong Deal', '🔥 GRANDA BLAST']);

const finiteMoney = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(Number(value).toFixed(2))
  : null;

const money = (value) => finiteMoney(value) === null ? '—' : `${finiteMoney(value).toFixed(2).replace('.', ',')} €`;
const escapeMd = (value) => String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

/** What the seller's text says, for the alert line. Not for lots: the text is about several games. */
function listingTextSignals(item) {
  if (item?.isBundle) return null;
  const description = String(item?.description ?? '').trim();
  return {
    completeness: listingCompleteness(item?.title, description),
    authenticity: listingAuthenticity(item?.title, description).status,
    descriptionRead: Boolean(description)
  };
}

function summarize(item) {
  const valuation = item?.valuation ?? {};
  const pc = valuation.pricecharting ?? {};
  const cex = valuation.cex ?? {};
  const deal = item?.dealScore ?? {};
  return {
    source: item?.source ?? null,
    id: item?.id ?? null,
    url: item?.url ?? null,
    title: item?.title ?? null,
    platform: item?.platform ?? null,
    askPrice: finiteMoney(valuation.askPrice ?? item?.price),
    condition: valuation.inferredCondition ?? 'Unknown',
    listingText: listingTextSignals(item),
    pricecharting: {
      selectedCondition: pc.selectedCondition ?? null,
      selectedReferenceEur: finiteMoney(pc.selectedReferenceEur)
    },
    cex: {
      sellEur: finiteMoney(cex.sellTotal),
      cashEur: finiteMoney(cex.cashTotal),
      voucherEur: finiteMoney(cex.voucherTotal)
    },
    conservativeReferenceEur: finiteMoney(valuation.conservativeReferenceEur),
    conservativeReferenceSource: valuation.conservativeReferenceSource ?? null,
    askReferenceRatio: deal.askReferenceRatio ?? null,
    absoluteSpreadEur: finiteMoney(deal.absoluteSpreadEur),
    score: Number.isFinite(Number(deal.score)) ? Number(deal.score) : 0,
    class: deal.class ?? 'Pass',
    reasons: Array.isArray(deal.reasons) ? deal.reasons : [],
    warnings: Array.isArray(deal.warnings) ? deal.warnings : []
  };
}

export function buildDealShortlist(payload = {}, limit = DEFAULT_LIMIT) {
  const safeLimit = Math.max(0, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : DEFAULT_LIMIT);
  if (!isCurrentValuationReport(payload)) {
    return {
      meta: {
        generatedAt: new Date().toISOString(),
        sourceGeneratedAt: payload?.meta?.generatedAt ?? null,
        valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION,
        valuationReportPolicyComponents: VALUATION_REPORT_POLICY_COMPONENTS,
        sourceValuationReportPolicyVersion: payload?.meta?.valuationReportPolicyVersion ?? null,
        status: 'stale',
        staleReason: 'Source valuation report policy version does not match the active code policy; derived deal classifications were removed.',
        evaluatedCount: Array.isArray(payload.items) ? payload.items.length : 0,
        opportunityCount: 0,
        limit: safeLimit,
        policy: 'Stale source reports cannot surface deals.'
      },
      items: []
    };
  }
  const candidates = (Array.isArray(payload.items) ? payload.items : [])
    .filter((item) => SURFACED_CLASSES.has(item?.dealScore?.class))
    .sort(compareDeals)
    .slice(0, safeLimit);

  return {
    meta: {
      generatedAt: new Date().toISOString(),
      sourceGeneratedAt: payload?.meta?.generatedAt ?? null,
      valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION,
      valuationReportPolicyComponents: VALUATION_REPORT_POLICY_COMPONENTS,
      status: 'current',
      evaluatedCount: Array.isArray(payload.items) ? payload.items.length : 0,
      opportunityCount: candidates.length,
      limit: safeLimit,
      policy: 'Watch-or-better only; Pass rows never pad the shortlist.'
    },
    items: candidates.map(summarize)
  };
}

export function buildDealShortlistMarkdown(payload = {}) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  const lines = [
    '# Retro deal shortlist', '',
    `Generated: ${payload?.meta?.generatedAt ?? '—'}`,
    `Source valuation: ${payload?.meta?.sourceGeneratedAt ?? '—'}`,
    `Opportunities: ${items.length}/${payload?.meta?.evaluatedCount ?? 0} evaluated`,
    `Globally notifiable this run: ${payload?.meta?.notificationCount ?? 0}`, '',
    '> Only Watch, Strong Deal and GRANDA BLAST listings appear here. Pass rows are intentionally omitted. Notification state is global across fresh/deep/price-drop surfaces.', ''
  ];

  if (payload?.meta?.status === 'stale') {
    lines.push(`> **STALE:** ${payload.meta.staleReason}`, '');
  }

  if (!items.length) {
    lines.push('No current listings cleared the Watch threshold.', '');
    return lines.join('\n');
  }

  lines.push(
    '| Deal | Score | Notify | Source | Listing | Ask | Condition | PriceCharting | CeX sell | CeX cash | Conservative ref | Ratio / spread | Link |',
    '|---|---:|---|---|---|---:|---|---:|---:|---:|---:|---|---|'
  );

  for (const item of items) {
    const ratio = item.askReferenceRatio == null ? '—' : `${(Number(item.askReferenceRatio) * 100).toFixed(1)}%`;
    const ratioSpread = `${ratio} / ${money(item.absoluteSpreadEur)}`;
    const pc = `${item.pricecharting?.selectedCondition ?? '—'} ${money(item.pricecharting?.selectedReferenceEur)}`;
    const notify = item.notification?.shouldNotify
      ? `YES: ${(item.notification.deltas ?? []).join(', ')}`
      : 'no material delta';
    lines.push(`| ${escapeMd(item.class)} | ${item.score} | ${escapeMd(notify)} | ${escapeMd(item.source)} | ${escapeMd(item.title)} | ${money(item.askPrice)} | ${escapeMd(item.condition)} | ${escapeMd(pc)} | ${money(item.cex?.sellEur)} | ${money(item.cex?.cashEur)} | ${escapeMd(`${money(item.conservativeReferenceEur)} (${item.conservativeReferenceSource ?? 'unavailable'})`)} | ${escapeMd(ratioSpread)} | ${item.url ? `[Open listing](${item.url})` : '—'} |`);
  }

  return `${lines.join('\n')}\n`;
}

function ledgerInput(item) {
  return {
    ...item,
    listingId: item?.id,
    condition: item?.valuation?.inferredCondition,
    conservativeReferenceEur: item?.valuation?.conservativeReferenceEur,
    recommendation: item?.dealScore?.class,
    components: item?.bundleParse?.components ?? item?.visualBundleParse?.components ?? [],
    identityStatus: item?.listingEvidence?.identityStatus,
    identifiedTitle: item?.listingEvidence?.visualTitle ?? item?.title
  };
}

export async function applyDealNotificationLedger(payload, shortlist, {
  notificationStatePath = NOTIFICATION_STATE_PATH,
  now = shortlist?.meta?.sourceGeneratedAt ?? shortlist?.meta?.generatedAt ?? new Date().toISOString()
} = {}) {
  if (shortlist?.meta?.status !== 'current') return shortlist;
  let state = await readNotificationState(notificationStatePath);
  const decisions = new Map();

  for (const item of Array.isArray(payload?.items) ? payload.items : []) {
    const observed = observeNotification(state, ledgerInput(item), {
      surface: 'cex-deep-review',
      reason: 'deep-valuation',
      marketplaceEvent: item?.marketplaceEvent ?? null,
      now
    });
    state = observed.state;
    decisions.set(notificationKey(item?.source, item?.id), observed.decision);
  }
  await writeNotificationState(state, notificationStatePath);

  // A 🔥 deal alerts only in the run that first sees it, and only from the shortlist. Older deals
  // that already alerted must not hold every place (#44), so the new ones go first.
  const newAlerts = (Array.isArray(payload?.items) ? payload.items : [])
    .filter((item) => ALERT_CLASSES.has(item?.dealScore?.class)
      && decisions.get(notificationKey(item.source, item.id))?.shouldNotify)
    .sort(compareDeals)
    .map(summarize);
  const newKeys = new Set(newAlerts.map((item) => notificationKey(item.source, item.id)));
  const ranked = [...newAlerts, ...shortlist.items.filter((item) => !newKeys.has(notificationKey(item.source, item.id)))]
    .slice(0, shortlist.meta.limit ?? DEFAULT_LIMIT);
  const items = ranked.map((item) => ({
    ...item,
    notification: decisions.get(notificationKey(item.source, item.id)) ?? {
      shouldNotify: false,
      key: notificationKey(item.source, item.id),
      deltas: [],
      surface: 'cex-deep-review',
      reason: 'not-evaluated'
    }
  }));
  return {
    ...shortlist,
    meta: {
      ...shortlist.meta,
      opportunityCount: items.length,
      notificationStateVersion: state.version,
      notificationCount: items.filter((item) => item.notification?.shouldNotify).length
    },
    items
  };
}

export async function writeDealShortlist({
  inputPath = INPUT_PATH,
  outputJsonPath = OUTPUT_JSON_PATH,
  outputMdPath = OUTPUT_MD_PATH,
  manifestPath = GENERATION_MANIFEST_PATH,
  notificationStatePath = NOTIFICATION_STATE_PATH,
  limit = DEFAULT_LIMIT
} = {}) {
  const { payloads: { review: payload } } = await readConsistentGeneration(manifestPath, { review: inputPath });

  const baseShortlist = buildDealShortlist(payload, limit);
  const publisherRun = await publisherRunMetadata(process.env);
  if (publisherRun && baseShortlist.meta.status === 'current') {
    baseShortlist.meta.publisherRun = publisherRun;
  }
  const shortlist = await applyDealNotificationLedger(payload, baseShortlist, { notificationStatePath });
  await atomicWriteJson(outputJsonPath, shortlist);
  await atomicWriteText(outputMdPath, buildDealShortlistMarkdown(shortlist));
  console.log(`Deal shortlist: ${shortlist.meta.opportunityCount}/${shortlist.meta.evaluatedCount} Watch-or-better listings; ${shortlist.meta.notificationCount ?? 0} globally notifiable.`);
  return shortlist;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await writeDealShortlist();
}
