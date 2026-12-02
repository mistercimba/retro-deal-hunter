import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeGeneration } from './atomic-write.mjs';
import { bundleParseIsValuable, parseBundleDescription } from './bundle-parser.mjs';
import { dealType, inferPlatform, looksLikeConsoleTitle } from './search-olx.mjs';
import { OLX_FRESH_EVIDENCE_VERSION } from './publish-fresh-listings.mjs';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');
const DEFAULT_FRESH_PATH = path.join(DATA_DIR, 'fresh-listings.json');
const DEFAULT_REVIEW_PATH = path.join(DATA_DIR, 'olx-serp-review.json');
const DEFAULT_REVIEW_MD_PATH = path.join(DATA_DIR, 'olx-serp-review.md');
const DEFAULT_MANIFEST_PATH = path.join(DATA_DIR, 'olx-serp-review-generation.json');
const DEFAULT_MAX_ITEMS = 12;
const DEFAULT_MAX_AGE_MINUTES = 90;

const finiteMoney = (value) => value !== null && value !== '' && Number.isFinite(Number(value))
  ? Number(value)
  : null;

function escapeMd(value = '') {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function recentEnough(value, nowMs, maxAgeMinutes) {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) && time <= nowMs && (nowMs - time) <= maxAgeMinutes * 60_000;
}

function reviewDealType(item, platform) {
  if (item?.isBundle) return 'Bundle';
  const title = item?.title ?? '';
  if (looksLikeConsoleTitle(title, platform)) return 'Console lead';
  return dealType({
    title,
    description: '',
    price: item?.price,
    currency: item?.currency ?? 'EUR',
    matches: []
  }, platform);
}

function safeBundleFromTitle(item, platform) {
  const parsed = parseBundleDescription({
    title: item?.title ?? '',
    description: '',
    effectiveListingPrice: finiteMoney(item?.price),
    marketplace: 'olx',
    platform
  });
  return { parsed, safe: bundleParseIsValuable(parsed) };
}

export function buildOlxSerpReview(feed = {}, {
  now = new Date(),
  maxItems = DEFAULT_MAX_ITEMS,
  maxAgeMinutes = DEFAULT_MAX_AGE_MINUTES
} = {}) {
  const nowDate = new Date(now);
  const nowMs = nowDate.getTime();
  if (!Number.isFinite(nowMs)) throw new TypeError('Invalid OLX SERP review timestamp');
  const safeMaxItems = Math.max(0, Math.trunc(Number(maxItems) || DEFAULT_MAX_ITEMS));
  const safeMaxAgeMinutes = Math.max(1, Number(maxAgeMinutes) || DEFAULT_MAX_AGE_MINUTES);

  const eligible = (Array.isArray(feed?.items) ? feed.items : [])
    .filter((item) => item?.source === 'olx')
    .filter((item) => Number(item?.evidenceVersion) === OLX_FRESH_EVIDENCE_VERSION)
    .filter((item) => /^SERP\b/i.test(String(item?.category ?? '')))
    .filter((item) => recentEnough(item?.lastSeenAt ?? item?.firstSeenAt, nowMs, safeMaxAgeMinutes))
    .filter((item) => item?.listingId && item?.url && item?.title && finiteMoney(item?.price) !== null)
    .sort((left, right) => (Number(right?.priority) || 0) - (Number(left?.priority) || 0)
      || Date.parse(right?.lastSeenAt ?? 0) - Date.parse(left?.lastSeenAt ?? 0)
      || String(left?.listingId).localeCompare(String(right?.listingId)));

  const unique = [...new Map(eligible.map((item) => [String(item.listingId), item])).values()]
    .slice(0, safeMaxItems);
  let valuationEligible = 0;
  let valuationBlocked = 0;

  const items = unique.map((item) => {
    const platform = item?.platform ?? inferPlatform({ title: item?.title ?? '' });
    const type = reviewDealType(item, platform);
    const bundle = type === 'Bundle' ? safeBundleFromTitle(item, platform) : null;
    const skipAutomatedValuation = type === 'Bundle' && !bundle?.safe;
    if (skipAutomatedValuation) valuationBlocked += 1;
    else valuationEligible += 1;
    const warning = skipAutomatedValuation
      ? 'Indexed title/price only; bundle components are not safely recoverable without OLX detail access.'
      : 'Indexed title/price only; no direct OLX detail, description or image evidence is available.';

    return {
      id: String(item.listingId),
      url: item.url,
      title: item.title,
      description: '',
      price: finiteMoney(item.price),
      effectivePrice: finiteMoney(item.price),
      currency: item.currency ?? 'EUR',
      platform: platform ?? null,
      dealType: type,
      confidence: item.confidence ?? null,
      matchConfidence: item.confidence ?? null,
      verdict: skipAutomatedValuation ? 'SERP review only' : 'SERP title-only valuation eligible',
      reasons: [`Fresh evidence: ${item.evidence ?? 'indexed-card'}`],
      warnings: [warning],
      fetchedAt: item.lastSeenAt ?? item.firstSeenAt ?? nowDate.toISOString(),
      detailFetchedAt: null,
      availability: null,
      discoveryPriority: Number(item.priority) || 0,
      identifiedTarget: platform ?? null,
      identificationConfidence: item.confidence ?? null,
      identifiedTargetPriority: Number(item.priority) || 0,
      matchedQueryEvidence: [],
      sourceFreshFirstSeenAt: item.firstSeenAt ?? null,
      sourceFreshLastSeenAt: item.lastSeenAt ?? null,
      sourceFreshCategory: item.category ?? null,
      sourceFreshEvidenceVersion: Number(item.evidenceVersion) || null,
      sourceFreshEvidence: item.evidence ?? null,
      ...(bundle && { bundleParse: bundle.parsed }),
      ...(skipAutomatedValuation && { skipAutomatedValuation: true })
    };
  });

  return {
    meta: {
      generatedAt: nowDate.toISOString(),
      sourceFreshGeneratedAt: feed?.meta?.generatedAt ?? null,
      source: 'olx-serp-fresh',
      maxItems: safeMaxItems,
      maxAgeMinutes: safeMaxAgeMinutes,
      eligibleBeforeCap: eligible.length,
      candidates: items.length,
      newCandidates: items.length,
      valuationEligible,
      valuationBlocked,
      policy: 'Recent evidence-backed OLX SERP Fresh listings only; title-only bundles without safe component parsing remain review-only.'
    },
    items
  };
}

export function buildOlxSerpReviewMarkdown(payload = {}) {
  const rows = (payload.items ?? []).map((item) => `| ${escapeMd(item.dealType)} | ${escapeMd(item.platform ?? '—')} | ${escapeMd(item.title)} | ${Number(item.price).toFixed(2).replace('.', ',')} € | ${item.skipAutomatedValuation ? 'review-only' : 'valuation'} | ${escapeMd(item.warnings?.join(' ') ?? '')} | [Abrir anúncio](${item.url}) |`).join('\n');
  return `# OLX SERP recovery review\n\nGenerated: ${payload?.meta?.generatedAt ?? '—'}\nCandidates: ${payload?.meta?.candidates ?? 0}\nValuation eligible: ${payload?.meta?.valuationEligible ?? 0}\nReview-only: ${payload?.meta?.valuationBlocked ?? 0}\n\n> Indexed title/price evidence only. No direct OLX detail request is made by this recovery lane.\n\n| Tipo | Plataforma | Título | Preço | Próximo passo | Limitação | Link |\n|---|---|---|---:|---|---|---|\n${rows || '| — | — | Sem candidatos recentes | — | — | — | — |'}\n`;
}

export async function writeOlxSerpReview({
  freshPath = DEFAULT_FRESH_PATH,
  reviewPath = DEFAULT_REVIEW_PATH,
  reviewMdPath = DEFAULT_REVIEW_MD_PATH,
  manifestPath = DEFAULT_MANIFEST_PATH,
  now = new Date(),
  maxItems = Number(process.env.OLX_SERP_REVIEW_MAX_ITEMS || DEFAULT_MAX_ITEMS),
  maxAgeMinutes = Number(process.env.OLX_SERP_REVIEW_MAX_AGE_MINUTES || DEFAULT_MAX_AGE_MINUTES)
} = {}) {
  const feed = JSON.parse(await fs.readFile(freshPath, 'utf8'));
  const payload = buildOlxSerpReview(feed, { now, maxItems, maxAgeMinutes });
  await writeGeneration({
    manifestPath,
    json: [{ path: reviewPath, payload }],
    text: [{ path: reviewMdPath, contents: buildOlxSerpReviewMarkdown(payload) }]
  });
  console.log(`OLX SERP review: ${payload.meta.candidates}/${payload.meta.eligibleBeforeCap} recent candidates; ${payload.meta.valuationEligible} valuation-eligible, ${payload.meta.valuationBlocked} review-only.`);
  return payload;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  writeOlxSerpReview().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
