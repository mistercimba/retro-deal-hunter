import fs from 'node:fs/promises';
import path from 'node:path';
import { writeGeneration } from './atomic-write.mjs';
import { readCompletedReview } from './completed-review.mjs';
import {
  CEX_MATCHER_POLICY_VERSION, componentExpectedProductKind, listingExpectedProductKind, normalize, pickMatch
} from './cex-match.mjs';
import { bundleLookupTargets, mergeVisualBundleComponents, parseBundleDescription } from './bundle-parser.mjs';
import { excludeVisualComponentsMatchingText, safeVisualComponentsForBundle } from './olx-listing-evidence.mjs';
import { buildMarketplaceValuation, pricechartingNeededForDealDetection } from './marketplace-valuation.mjs';
import {
  fillMarketplacePricechartingCache, marketplacePricechartingCacheKey,
  marketplacePricechartingCandidateForLookup
} from './marketplace-pricecharting-cache.mjs';
import { compareDeals, scoreDeal } from './deal-score.mjs';
import { normalizeFeedbackState } from './feedback-state.mjs';
import {
  fairCexLookupWork, listingFromQueue, mergeQueue, outcomeFor, queuedListing, queuePriority,
  recordCapacityDeferrals, recordOutcome, selectEligibleQueueWork, terminalBeforeLookup
} from './marketplace-valuation-queue.mjs';
import {
  VALUATION_REPORT_POLICY_COMPONENTS,
  VALUATION_REPORT_POLICY_VERSION
} from './valuation-report-policy.mjs';
import { buildMarketplaceValuationReportView } from './marketplace-valuation-report-view.mjs';
import { buildDealRecallAudit, buildDealRecallAuditMarkdown } from './deal-recall-audit.mjs';
import { loadCexPtLocalCatalog } from './cex-local-catalog.mjs';
import { createVintedDetailProvider } from './vinted-detail-provider.mjs';
import { readDealDescriptions } from './vinted-deal-description.mjs';
import { DEFAULT_MAX_FRESH_VALUATIONS, freshVintedToValue } from './vinted-fresh-valuation.mjs';

const DATA_DIR = path.resolve('data');
const VINTED_REVIEW_PATH = process.env.VINTED_REVIEW_PATH || path.join(DATA_DIR, 'new-review.json');
const OLX_REVIEW_PATH = process.env.OLX_REVIEW_PATH || path.join(DATA_DIR, 'olx-new-review.json');
const FRESH_DELTA_VINTED_PATH = process.env.FRESH_DELTA_VINTED_PATH || path.join(DATA_DIR, 'fresh-delta-vinted.json');
const VINTED_REVIEW_MANIFEST = process.env.VINTED_REVIEW_MANIFEST_PATH || path.join(DATA_DIR, 'enrich-new-generation.json');
const OLX_REVIEW_MANIFEST = process.env.OLX_REVIEW_MANIFEST_PATH || path.join(DATA_DIR, 'olx-review-generation.json');
const CACHE_PATH = path.join(DATA_DIR, 'cex-cache.json');
const VALUE_CACHE_PATH = path.join(DATA_DIR, 'cex-value-cache.json');
const OUTPUT_JSON_PATH = path.join(DATA_DIR, 'cex-review.json');
const OUTPUT_MD_PATH = path.join(DATA_DIR, 'cex-review.md');
const QUEUE_PATH = path.join(DATA_DIR, 'marketplace-valuation-queue.json');
const FEEDBACK_PATH = path.resolve('config/feedback.json');
const GENERATION_MANIFEST_PATH = path.join(DATA_DIR, 'enrich-cex-generation.json');
const DEAL_RECALL_AUDIT_JSON_PATH = path.join(DATA_DIR, 'deal-recall-audit.json');
const DEAL_RECALL_AUDIT_MD_PATH = path.join(DATA_DIR, 'deal-recall-audit.md');

const SEARCH_API = process.env.CEX_SEARCH_API || 'https://search.webuy.io/1/indexes/*/queries';
const SEARCH_INDEX = process.env.CEX_SEARCH_INDEX || 'prod_cex_pt';
const REQUEST_DELAY_MS = Math.max(Number(process.env.CEX_REQUEST_DELAY_MS || 250), 0);
const MAX_NEW_QUERIES = Math.max(Number(process.env.CEX_MAX_QUERIES || 40), 0);
const CACHE_TTL_MS = Math.max(Number(process.env.CEX_CACHE_TTL_HOURS || 24), 1) * 60 * 60 * 1000;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MATCHER_VERSION = CEX_MATCHER_POLICY_VERSION;
const PC_MARKETPLACE_REQUEST_BUDGET = Math.max(Number(process.env.PC_MARKETPLACE_REQUEST_BUDGET || 0), 0);
const PC_MARKETPLACE_REQUEST_DELAY_MS = Math.max(Number(process.env.PC_MARKETPLACE_REQUEST_DELAY_MS || 1400), 0);
const MAX_FRESH_VALUATIONS = Math.max(Number(process.env.VINTED_MAX_FRESH_VALUATIONS ?? DEFAULT_MAX_FRESH_VALUATIONS) || 0, 0);
// Vinted pages opened to read the description of a would-be 🔥 (#48). 0 where there is no browser.
const DEAL_DESCRIPTION_BUDGET = Math.max(Number(process.env.VINTED_DEAL_DESCRIPTION_BUDGET ?? 0) || 0, 0);
const MAX_QUEUE_ITEMS = Math.max(Number(process.env.CEX_MAX_QUEUE_ITEMS || Math.max(1, MAX_NEW_QUERIES + PC_MARKETPLACE_REQUEST_BUDGET)), 0);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

function isBundleListing(source, raw) {
  if (source === 'olx') return raw?.dealType === 'Bundle';
  return Boolean(raw?.candidate?.triage?.isBundle);
}

function listingInfo(source, raw) {
  if (source === 'olx') {
    return {
      source,
      id: String(raw?.id ?? ''),
      url: raw?.url ?? null,
      title: raw?.title ?? '',
      description: raw?.description ?? '',
      platform: raw?.platform ?? null,
      price: raw?.effectivePrice ?? raw?.price ?? null,
      currency: raw?.currency ?? 'EUR',
      isBundle: isBundleListing(source, raw),
      sourceTriage: {
        dealType: raw?.dealType ?? null,
        confidence: raw?.confidence ?? raw?.matchConfidence ?? null,
        score: raw?.dealScore ?? null,
        verdict: raw?.verdict ?? null,
        reasons: raw?.reasons ?? [],
        warnings: raw?.warnings ?? []
      }
    };
  }

  const candidate = raw?.candidate ?? {};
  const detail = raw?.detail ?? {};
  return {
    source,
    id: String(candidate?.id ?? detail?.id ?? ''),
    url: detail?.url ?? candidate?.url ?? null,
    title: detail?.title ?? candidate?.title ?? '',
    description: detail?.description ?? '',
    platform: candidate?.triage?.platform ?? candidate?.triage?.label ?? null,
    price: detail?.price ?? candidate?.price ?? null,
    currency: detail?.currency ?? candidate?.currency ?? 'EUR',
    isBundle: isBundleListing(source, raw),
    sourceTriage: {
      category: candidate?.triage?.category ?? null,
      confidence: candidate?.triage?.confidence ?? null,
      score: candidate?.triage?.score ?? null,
      isBundle: Boolean(candidate?.triage?.isBundle),
      isConsoleLead: Boolean(candidate?.triage?.isConsoleLead),
      reasons: candidate?.triage?.reasons ?? [],
      warnings: candidate?.triage?.warnings ?? []
    }
  };
}

function lookupTargets(listing) {
  if (!listing.isBundle) {
    if (!listing.title) return [];
    const expectedProductKind = listingExpectedProductKind(listing);
    return [{ query: listing.title, platform: listing.platform, expectedProductKind }];
  }
  return bundleLookupTargets(listing.bundleParse, listing.platform)
    .map((target) => ({
      ...target,
      expectedProductKind: componentExpectedProductKind(target.query, target.platform)
    }));
}

function cacheKey(query, platform, expectedProductKind) {
  return `${MATCHER_VERSION}|${SEARCH_INDEX}|${normalize(platform)}|${normalize(expectedProductKind)}|${normalize(query)}`;
}

function cacheFresh(entry) {
  if (!entry || entry.error) return false;
  const time = Date.parse(entry.fetchedAt ?? '');
  return Number.isFinite(time) && (Date.now() - time) < CACHE_TTL_MS;
}

function algoliaParams(query) {
  return new URLSearchParams({
    clickAnalytics: 'false',
    facets: '["*"]',
    filters: 'boxVisibilityOnWeb=1',
    hitsPerPage: '30',
    maxValuesPerFacet: '1000',
    page: '0',
    query,
    tagFilters: ''
  }).toString();
}

async function searchCex(query) {
  const body = JSON.stringify({ requests: [{ indexName: SEARCH_INDEX, params: algoliaParams(query) }] });
  let lastError;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(SEARCH_API, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json; charset=UTF-8',
          'User-Agent': 'Mozilla/5.0 retro-price-watch/3.0'
        },
        body,
        signal: AbortSignal.timeout(20_000)
      });
      const text = await response.text();
      if (RETRYABLE.has(response.status) && attempt < 3) {
        await sleep(500 * (2 ** (attempt - 1)));
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
      const payload = text ? JSON.parse(text) : {};
      return payload?.results?.[0]?.hits ?? [];
    } catch (error) {
      lastError = error;
      if (attempt < 3) await sleep(500 * (2 ** (attempt - 1)));
    }
  }

  throw lastError ?? new Error('CeX search failed');
}

function acceptedLookups(lookups) {
  return lookups.filter((lookup) => ['high', 'medium'].includes(lookup.confidence) && lookup.match);
}

function sumMatches(lookups, field) {
  const values = acceptedLookups(lookups)
    .map((lookup) => lookup.match?.[field] == null ? null : Number(lookup.match[field]) * (Number(lookup.quantity) || 1))
    .filter((value) => Number.isFinite(Number(value)))
    .map(Number);
  return values.length ? Number(values.reduce((a, b) => a + b, 0).toFixed(2)) : null;
}

function sumBaselineFloor(lookups, field) {
  const values = lookups
    .map((lookup) => lookup.match?.[field] ?? lookup.baseline?.[field])
    .map((value, index) => value == null ? null : Number(value) * (Number(lookups[index].quantity) || 1))
    .filter((value) => Number.isFinite(Number(value)))
    .map(Number);
  return values.length ? Number(values.reduce((a, b) => a + b, 0).toFixed(2)) : null;
}

const money = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? `${Number(value).toFixed(2).replace('.', ',')} €`
  : '—';
const escapeMd = (value) => String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

function buildMarkdown(meta, listings) {
  const lines = [
    '# CeX Portugal price enrichment', '',
    `Generated: ${meta.generatedAt}`,
    `Search backend: ${meta.searchApi}`,
    `Search index: ${meta.searchIndex}`,
    `Matcher: ${meta.matcherVersion}`,
    `Valuation report policy: ${meta.valuationReportPolicyVersion}`,
    `Listings: ${listings.length}`,
    `CeX queries: ${meta.queryCount}`,
    `New API requests: ${meta.newRequestCount}`,
    `Cache hits: ${meta.cacheHitCount}`,
    `Errors: ${meta.errorCount}`, '',
    `Marketplace PriceCharting budget: ${meta.marketplacePricecharting.configuredBudget}`,
    `Marketplace PriceCharting HTTP attempts: ${meta.marketplacePricecharting.httpAttempts}`,
    `Marketplace PriceCharting cache hits: ${meta.marketplacePricecharting.cacheHits}`,
    `Marketplace PriceCharting cache skips: ${meta.marketplacePricecharting.cacheSkips}`,
    `Marketplace PriceCharting successful fills: ${meta.marketplacePricecharting.successfulFills}`,
    `Marketplace PriceCharting completed negatives/errors: ${meta.marketplacePricecharting.completedNegatives}/${meta.marketplacePricecharting.completedErrors}`,
    `Marketplace PriceCharting deferred by budget: ${meta.marketplacePricecharting.deferredByBudget}`,
    `Marketplace PriceCharting stop reason: ${meta.marketplacePricecharting.stopReason ?? 'none'}`, '',
    '> Exact CeX matches use sellPrice as customer-sale reference. Standard editions returned for a requested Limited/Collector/Steelbook edition are baseline-only: useful as a floor, never counted as an exact match.', '',
    '| Deal | Score | Source | Listing | Ask | Condition | PriceCharting PAL | CeX sell | CeX cash/voucher | Conservative reference | Match / coverage audit | Link |',
    '|---|---:|---|---|---:|---|---|---:|---:|---:|---|---|'
  ];

  for (const listing of listings) {
    const matches = listing.lookups.map((lookup) => {
      if (lookup.match) return `${lookup.query} → ${lookup.match.boxName} [${lookup.confidence}] ${money(lookup.match.sellPrice)}`;
      if (lookup.baseline) return `${lookup.query} → baseline only: ${lookup.baseline.boxName} ${money(lookup.baseline.sellPrice)}`;
      return `${lookup.query}: no accepted match${lookup.error ? ` (${lookup.error})` : ''}`;
    }).join('; ');

    const value = listing.valuation;
    const deal = listing.dealScore;
    const pc = `L ${money(value.pricecharting.looseEur)} / CIB ${money(value.pricecharting.cibEur)} / N ${money(value.pricecharting.newEur)}; selected ${value.pricecharting.selectedCondition}: ${money(value.pricecharting.selectedReferenceEur)}`;
    const audit = `Ratio ${deal.askReferenceRatio == null ? '—' : `${(deal.askReferenceRatio * 100).toFixed(1)}%`}; spread ${money(deal.absoluteSpreadEur)}; components ${JSON.stringify(deal.components)}; reasons ${deal.reasons.join(' ')}; warnings ${deal.warnings.join(' ') || 'none'}; CeX ${value.coverage.cexExactCount}/${value.coverage.targetCount}; PC ${value.coverage.pricechartingUsableCount}/${value.coverage.targetCount}; ${matches}; PC refs: ${value.pricecharting.references.map((ref) => `${ref.title} [${ref.matchConfidence}] ${ref.url}`).join('; ') || 'none'}`;
    lines.push(`| ${escapeMd(deal.class)} | ${deal.score} | ${escapeMd(listing.source)} | ${escapeMd(listing.title)} | ${escapeMd(money(value.askPrice))} | ${value.inferredCondition} | ${escapeMd(pc)} | ${escapeMd(money(value.cex.sellTotal))} | ${escapeMd(`${money(value.cex.cashTotal)} / ${money(value.cex.voucherTotal)}`)} | ${escapeMd(`${money(value.conservativeReferenceEur)} (${value.conservativeReferenceSource ?? 'unavailable'})`)} | ${escapeMd(audit)} | ${listing.url ? `[Open listing](${listing.url})` : '—'} |`);
  }

  return `${lines.join('\n')}\n`;
}

const vintedPayload = await readCompletedReview(VINTED_REVIEW_MANIFEST, VINTED_REVIEW_PATH);
const olxPayload = await readCompletedReview(OLX_REVIEW_MANIFEST, OLX_REVIEW_PATH);
const cachePayload = await readJson(CACHE_PATH, { version: 3, items: {} });
const cache = cachePayload?.items && typeof cachePayload.items === 'object' ? cachePayload.items : {};
const valueCachePayload = await readJson(VALUE_CACHE_PATH, { version: 2, fx: null, items: {} });
const pricechartingCache = valueCachePayload?.items && typeof valueCachePayload.items === 'object' ? valueCachePayload.items : {};
const cachedFxRate = Number.isFinite(Number(valueCachePayload?.fx?.rate)) ? Number(valueCachePayload.fx.rate) : null;

const feedback = normalizeFeedbackState(await readJson(FEEDBACK_PATH, { version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
const queuePayload = await readJson(QUEUE_PATH, { version: 1, items: {}, snapshots: {} });
const now = new Date().toISOString();
const discoveries = [];
// New Vinted listings of this run that look cheap are valued too, from the title only (no detail fetch).
const reviewedVintedIds = new Set((Array.isArray(vintedPayload.items) ? vintedPayload.items : [])
  .map((raw) => String(raw?.candidate?.id ?? raw?.detail?.id ?? '')).filter(Boolean));
let localCatalog = null;
try {
  localCatalog = await loadCexPtLocalCatalog();
} catch (error) {
  console.warn(`CeX local catalog unavailable, fresh Vinted listings not valued: ${error.message}`);
}
const freshVintedRaws = freshVintedToValue(await readJson(FRESH_DELTA_VINTED_PATH, null), localCatalog, {
  reviewedIds: reviewedVintedIds, max: MAX_FRESH_VALUATIONS, pricechartingCache, fxRate: cachedFxRate
});
for (const [source, payload] of [['olx', olxPayload], ['vinted', vintedPayload], ['vinted', { items: freshVintedRaws }]]) {
  for (const raw of Array.isArray(payload.items) ? payload.items : []) {
    const listing = listingInfo(source, raw);
    if (!listing.id || !listing.url || !listing.title) continue;
    const visualComponents = source === 'olx' ? excludeVisualComponentsMatchingText(
      safeVisualComponentsForBundle(raw.listingEvidence), raw.semanticEvidence?.wantedSegments ?? []
    ) : [];
    const visualBundle = visualComponents.length >= 2;
    if (visualBundle) {
      listing.isBundle = true;
      listing.sourceTriage = { ...listing.sourceTriage, visualEvidenceBundleDerived: true };
    }
    listing.bundleParse = listing.isBundle ? parseBundleDescription({
      title: listing.title,
      description: listing.description,
      effectiveListingPrice: listing.price,
      marketplace: listing.source
    }) : null;
    if (source === 'olx' && listing.bundleParse) {
      listing.bundleParse = { ...mergeVisualBundleComponents(listing.bundleParse, visualComponents, listing.price), visualComponents };
    }
    discoveries.push(queuedListing(source, raw, listing, lookupTargets(listing), feedback, now));
  }
}
const valuationQueue = mergeQueue(queuePayload, discoveries, now);
const allQueued = Object.values(valuationQueue.items).sort(queuePriority);
const rawListings = [];
for (const item of allQueued) {
  const terminal = terminalBeforeLookup(item, feedback);
  if (terminal) recordOutcome(valuationQueue, item, null, terminal, now);
}
const queueSelection = selectEligibleQueueWork(
  Object.values(valuationQueue.items), MAX_QUEUE_ITEMS, now, valuationQueue.currentRunPriorityKeys
);
// Preserve the exact pre-dispatch population: recordOutcome may remove completed
// work, but the audit must include every listing eligible at selection time.
const auditEligibleItems = queueSelection.eligibleItems;
const queued = queueSelection.items;
recordCapacityDeferrals(valuationQueue, auditEligibleItems, queued);
for (const item of queued) rawListings.push(listingFromQueue(item));

let newRequestCount = 0;
let cacheHitCount = 0;
let queryCount = 0;
const errors = [];
const listings = [];
const cexHttpRequestsByRetryState = {};
let zeroAttemptBudgetDeferrals = 0;
const auditRunOutcomes = new Map();

const listingWork = new Map(rawListings.map((listing) => [listing.queueKey, {
  listing, queueItem: valuationQueue.items[listing.queueKey], lookups: [], cexHttpAttempts: 0
}]));

for (const { item, target } of fairCexLookupWork(queued, valuationQueue.currentRunPriorityKeys)) {
  const work = listingWork.get(item.key);
  const listing = work.listing;
  queryCount += 1;
  const key = cacheKey(target.query, target.platform, target.expectedProductKind);
  let entry = cache[key];
  if (cacheFresh(entry)) {
    cacheHitCount += 1;
  } else if (newRequestCount >= MAX_NEW_QUERIES) {
    entry = {
      fetchedAt: new Date().toISOString(), query: target.query, platform: target.platform,
      confidence: 'none', match: null, baseline: null, alternatives: [],
      error: 'CeX query budget exhausted for this run', deferred: true
    };
  } else {
    try {
      const boxes = await searchCex(target.query);
      entry = {
        fetchedAt: new Date().toISOString(), query: target.query, platform: target.platform,
        ...pickMatch(target.query, target.platform, boxes, target.expectedProductKind), error: null, deferred: false
      };
    } catch (error) {
      entry = {
        fetchedAt: new Date().toISOString(), query: target.query, platform: target.platform,
        confidence: 'none', match: null, baseline: null, alternatives: [], error: error.message, deferred: false
      };
      errors.push({ source: listing.source, id: listing.id, query: target.query, error: error.message });
    }
    cache[key] = entry;
    newRequestCount += 1;
    work.cexHttpAttempts += 1;
    const retryState = item.retry?.state ?? 'pending';
    cexHttpRequestsByRetryState[retryState] = Number(cexHttpRequestsByRetryState[retryState] || 0) + 1;
    if (REQUEST_DELAY_MS) await sleep(REQUEST_DELAY_MS);
  }
  work.lookups.push({
    query: target.query, platform: target.platform, expectedProductKind: target.expectedProductKind ?? null,
    quantity: target.quantity ?? 1,
    fetchedAt: entry.fetchedAt, confidence: entry.confidence, match: entry.match,
    baseline: entry.baseline ?? null, alternatives: entry.alternatives ?? [],
    error: entry.error ?? null, deferred: Boolean(entry.deferred)
  });
}

for (const { listing, queueItem, lookups, cexHttpAttempts } of listingWork.values()) {
  const matched = acceptedLookups(lookups);
  const cexSellTotal = sumMatches(lookups, 'sellPrice');
  const cexBaselineSellTotal = sumBaselineFloor(lookups, 'sellPrice');
  const numericAsk = Number(listing.price);
  const cexDiscountPct = Number.isFinite(numericAsk) && numericAsk > 0 && cexSellTotal && matched.length === lookups.length
    ? Number(((1 - (numericAsk / cexSellTotal)) * 100).toFixed(1))
    : null;
  const cexBaselineDiscountPct = Number.isFinite(numericAsk) && numericAsk > 0 && cexBaselineSellTotal && lookups.every((lookup) => lookup.match || lookup.baseline)
    ? Number(((1 - (numericAsk / cexBaselineSellTotal)) * 100).toFixed(1))
    : null;

  listings.push({
    ...listing,
    lookups,
    cexTargetCount: lookups.length,
    cexMatchedCount: matched.length,
    cexSellTotal,
    cexCashTotal: sumMatches(lookups, 'cashPrice'),
    cexVoucherTotal: sumMatches(lookups, 'exchangePrice'),
    cexBaselineSellTotal,
    cexDiscountPct,
    cexBaselineDiscountPct,
    valuationQueueAttempts: Number(queueItem.retry?.attempts || 0),
    valuationQueueState: queueItem.retry?.state ?? 'pending',
    cexHttpAttempts
  });
}

// A strong CeX discount awaiting validation must precede low-upside repeated PC work.
const pricechartingListings = [...listings].sort((a, b) =>
  Number(b.cexDiscountPct ?? -Infinity) - Number(a.cexDiscountPct ?? -Infinity)
  || Number(a.valuationQueueAttempts ?? 0) - Number(b.valuationQueueAttempts ?? 0));
for (const listing of pricechartingListings) {
  listing.pricechartingNeededForDealDetection = pricechartingNeededForDealDetection({ listing, lookups: listing.lookups });
}
const marketplacePricecharting = await fillMarketplacePricechartingCache({
  listings: pricechartingListings,
  cachePayload: valueCachePayload,
  budget: PC_MARKETPLACE_REQUEST_BUDGET,
  requestDelayMs: PC_MARKETPLACE_REQUEST_DELAY_MS
});
const pricechartingDeferredKeys = new Set(marketplacePricecharting.deferredKeys);
const pricechartingAttemptedKeys = new Set(marketplacePricecharting.attemptedKeys);

const evaluate = (listing) => {
  listing.valuation = buildMarketplaceValuation({
    listing,
    lookups: listing.lookups,
    pricechartingCache,
    fxRate: cachedFxRate
  });
  listing.dealScore = scoreDeal({ listing, valuation: listing.valuation });
};
for (const listing of listings) evaluate(listing);
const dealDescriptions = await readDealDescriptions(listings, {
  budget: DEAL_DESCRIPTION_BUDGET, createProvider: createVintedDetailProvider
});
for (const listing of dealDescriptions.read) {
  // Kept in the queue too, so a retry does not go back to judging the title alone.
  valuationQueue.items[listing.queueKey].offeredDescription = listing.description;
  evaluate(listing);
}

for (const listing of listings) {
  listing.pricechartingDeferred = listing.lookups.some((lookup) => {
    const candidate = marketplacePricechartingCandidateForLookup(listing, lookup);
    return candidate && pricechartingDeferredKeys.has(marketplacePricechartingCacheKey(candidate));
  });
  listing.pricechartingError = listing.lookups.some((lookup) => {
    const candidate = marketplacePricechartingCandidateForLookup(listing, lookup);
    const error = candidate && pricechartingCache[marketplacePricechartingCacheKey(candidate)]?.error;
    return error && error !== 'No exact PAL/edition PriceCharting match';
  });
  listing.pricechartingHttpAttempts = listing.lookups.filter((lookup) => {
    const candidate = marketplacePricechartingCandidateForLookup(listing, lookup);
    return candidate && pricechartingAttemptedKeys.has(marketplacePricechartingCacheKey(candidate));
  }).length;
  const queueItem = valuationQueue.items[listing.queueKey];
  const outcome = outcomeFor(listing);
  if (['cex-budget-deferral', 'pricecharting-budget-deferral'].includes(outcome)
      && !listing.cexHttpAttempts && !listing.pricechartingHttpAttempts) zeroAttemptBudgetDeferrals += 1;
  recordOutcome(valuationQueue, queueItem, listing, outcome, new Date().toISOString());
  auditRunOutcomes.set(listing.queueKey,
    valuationQueue.items[listing.queueKey]?.retry?.state ?? valuationQueue.snapshots[listing.queueKey]?.state ?? outcome);
}

listings.sort(compareDeals);
const reportListings = buildMarketplaceValuationReportView({ currentListings: listings, valuationQueue, feedback });

const meta = {
  generatedAt: new Date().toISOString(),
  valuationReportPolicyVersion: VALUATION_REPORT_POLICY_VERSION,
  valuationReportPolicyComponents: VALUATION_REPORT_POLICY_COMPONENTS,
  searchApi: SEARCH_API,
  searchIndex: SEARCH_INDEX,
  matcherVersion: MATCHER_VERSION,
  listingCount: reportListings.length,
  queryCount,
  newRequestCount,
  cacheHitCount,
  errorCount: errors.length,
  freshVintedSelected: freshVintedRaws.length,
  dealDescriptions: dealDescriptions.meta,
  maxNewQueries: MAX_NEW_QUERIES,
  cacheTtlHours: CACHE_TTL_MS / (60 * 60 * 1000),
  queueSelection: {
    ...queueSelection.metrics,
    nonBundleTargetRepairs: valuationQueue.normalizationMetrics?.nonBundleTargetRepairs ?? 0,
    cexHttpRequestsByRetryState,
    pricechartingHttpRequestsByQueueWork: marketplacePricecharting.meta.httpAttemptsByQueueWork,
    zeroExternalAttemptBudgetDeferrals: zeroAttemptBudgetDeferrals
  },
  marketplacePricecharting: marketplacePricecharting.meta
};
const dealRecallAudit = buildDealRecallAudit({
  items: auditEligibleItems,
  selectedItems: queued,
  listings,
  runOutcomes: auditRunOutcomes,
  runContext: {
    githubEventName: process.env.GITHUB_EVENT_NAME ?? null,
    cexHttpBudget: MAX_NEW_QUERIES,
    pricechartingBudget: PC_MARKETPLACE_REQUEST_BUDGET,
    queueCapacity: MAX_QUEUE_ITEMS,
    queueSelection: queueSelection.metrics
  },
  now: meta.generatedAt
});

await fs.mkdir(DATA_DIR, { recursive: true });
const generationJson = [
  { path: CACHE_PATH, payload: { version: 3, items: cache } },
  { path: OUTPUT_JSON_PATH, payload: { meta, items: reportListings, errors } },
  { path: QUEUE_PATH, payload: valuationQueue, compact: true },
  { path: DEAL_RECALL_AUDIT_JSON_PATH, payload: dealRecallAudit }
];
if (marketplacePricecharting.changed) generationJson.push({ path: VALUE_CACHE_PATH, payload: marketplacePricecharting.cachePayload });
await writeGeneration({
  manifestPath: GENERATION_MANIFEST_PATH,
  json: generationJson,
  text: [
    { path: OUTPUT_MD_PATH, contents: buildMarkdown(meta, reportListings) },
    { path: DEAL_RECALL_AUDIT_MD_PATH, contents: buildDealRecallAuditMarkdown(dealRecallAudit) }
  ]
});

console.log(`CeX enrichment v3: ${reportListings.length} report listings, ${queryCount} queries, ${newRequestCount} CeX API requests, ${cacheHitCount} CeX cache hits, ${marketplacePricecharting.meta.httpAttempts}/${marketplacePricecharting.meta.configuredBudget} marketplace PriceCharting attempts, ${errors.length} errors.`);
