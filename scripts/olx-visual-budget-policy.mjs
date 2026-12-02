import { analyzeOlxListingPhotos } from './olx-listing-evidence.mjs';
import { bundleParseIsValuable, parseBundleDescription } from './bundle-parser.mjs';
import { bundleBudgetPriorityBonus } from './bundle-priority-signals.mjs';

const RETRYABLE_VISUAL_STATUSES = new Set(['not-configured', 'failed', 'deferred']);
const DEFAULT_PHASE_BUDGET_MS = 180_000;
const DEFAULT_LISTING_BUDGET_MS = 45_000;
const DEFAULT_MAX_IMAGES_PER_LISTING = 6;

function numeric(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function evidenceFor(detail) {
  return detail?.listingEvidence && typeof detail.listingEvidence === 'object'
    ? detail.listingEvidence
    : null;
}

function textFor(detail) {
  return `${detail?.title ?? ''} ${detail?.description ?? ''}`.toLowerCase();
}

function matchLabels(entry) {
  return new Set((entry?.searchMatches ?? []).map((match) => String(match?.label ?? '').trim()).filter(Boolean));
}

function cheapBundlePriority(detail) {
  const parsed = parseBundleDescription({
    title: detail?.title ?? '',
    description: detail?.description ?? '',
    effectiveListingPrice: detail?.effectivePrice ?? detail?.price ?? null,
    marketplace: 'olx'
  });
  return bundleParseIsValuable(parsed) ? bundleBudgetPriorityBonus(parsed.signals) : 0;
}

export function olxVisualEvidencePriority(entry, detail) {
  const evidence = evidenceFor(detail);
  if (!evidence) return 0;
  const textEvidence = evidence.textEvidence ?? {};
  const text = textFor(detail);
  const labels = matchLabels(entry);
  const images = Array.isArray(evidence.images) ? evidence.images.length : 0;
  const price = numeric(detail?.price, NaN);
  let score = cheapBundlePriority(detail);

  if (textEvidence.materialFromPhotos) score += 500;
  if (textEvidence.exclusionSignal) score += 450;
  if (textEvidence.bundle) score += 350;
  if (Number.isFinite(Number(textEvidence.statedCount)) && Number(textEvidence.statedCount) > 1) score += 150;

  if (/\b(lote|lot|bundle|conjunto|cole[cç][aã]o|v[aá]rios jogos|\d+\s*(?:jogos|games|itens))\b/i.test(text)) score += 180;
  if (/\b(consola|console)\b/i.test(text) && /\b(jogos|games)\b/i.test(text)) score += 140;
  if (/\bzelda\b/i.test(text) && /\bnes\b|nintendo entertainment system/i.test(text)) score += 160;

  if (labels.has('Bundle')) score += 140;
  if (labels.has('Zelda NES')) score += 130;
  if (labels.has('Console Lead')) score += 100;
  if (labels.has('GameCube')) score += 60;
  if (labels.has('PS1') || labels.has('PS2')) score += 45;

  score += Math.min(80, Math.max(0, images - 1) * 12);
  if (Number.isFinite(price) && price > 0) {
    if (price <= 30) score += 40;
    else if (price <= 60) score += 25;
    else if (price <= 120) score += 10;
  }

  if (textEvidence.perItemPrice != null && !textEvidence.materialFromPhotos && !textEvidence.exclusionSignal) score -= 80;
  return score;
}

export function rankOlxVisualEvidenceCandidates(entries, cache) {
  return (Array.isArray(entries) ? entries : []).flatMap((entry) => {
    const detail = cache?.items?.[entry?.id];
    const evidence = evidenceFor(detail);
    if (!detail || !evidence || !RETRYABLE_VISUAL_STATUSES.has(evidence.visualEvidenceStatus)) return [];
    return [{ entry, detail, priority: olxVisualEvidencePriority(entry, detail) }];
  }).sort((left, right) =>
    right.priority - left.priority
    || String(left.entry?.firstDiscoveredAt ?? '').localeCompare(String(right.entry?.firstDiscoveredAt ?? ''))
    || String(left.entry?.id ?? '').localeCompare(String(right.entry?.id ?? '')));
}

function providerStats(provider) {
  if (!provider || typeof provider.stats !== 'function') return {};
  try { return provider.stats() ?? {}; } catch { return {}; }
}

function budgetExhausted(stats) {
  const used = Number(stats?.apiRequests);
  const limit = Number(stats?.maxListings);
  return Number.isFinite(used) && Number.isFinite(limit) && limit >= 0 && used >= limit;
}

function deferEvidence(evidence, reason) {
  return { ...evidence, visualEvidenceStatus: 'deferred', visualEvidenceError: reason };
}

function statusCounts(entries, cache) {
  const counts = {};
  for (const entry of entries ?? []) {
    const status = cache?.items?.[entry?.id]?.listingEvidence?.visualEvidenceStatus ?? 'missing';
    counts[status] = (counts[status] ?? 0) + 1;
  }
  return counts;
}

function compactProviderStats(stats) {
  const keys = [
    'apiRequests', 'maxListings', 'primaryModel', 'fallbackModel', 'activeModel',
    'primaryApiRequests', 'fallbackApiRequests', 'primaryTransientRetries',
    'fallbackTransientRetries', 'transientRetries', 'fallbackActive',
    'fallbackActivations', 'circuitBreakerOpen', 'resilienceCircuitBreakerOpen'
  ];
  return Object.fromEntries(keys.filter((key) => stats?.[key] !== undefined).map((key) => [key, stats[key]]));
}

function progress(onProgress, event) {
  if (typeof onProgress !== 'function') return;
  try { onProgress(event); } catch {}
}

export async function applyPrioritizedOlxVisualEvidence(entries, cache, visualProvider, {
  analyzeClient = analyzeOlxListingPhotos,
  phaseBudgetMs = DEFAULT_PHASE_BUDGET_MS,
  listingBudgetMs = DEFAULT_LISTING_BUDGET_MS,
  maxImagesPerListing = DEFAULT_MAX_IMAGES_PER_LISTING,
  nowClient = Date.now,
  onProgress = null
} = {}) {
  const ranked = rankOlxVisualEvidenceCandidates(entries, cache);
  const startedAt = nowClient();
  const boundedPhaseBudgetMs = positiveInt(phaseBudgetMs, DEFAULT_PHASE_BUDGET_MS);
  const boundedListingBudgetMs = positiveInt(listingBudgetMs, DEFAULT_LISTING_BUDGET_MS);
  const boundedMaxImages = positiveInt(maxImagesPerListing, DEFAULT_MAX_IMAGES_PER_LISTING);
  const result = {
    enabled: Boolean(visualProvider),
    queuedForVisual: ranked.length,
    attemptedListings: 0,
    completedThisRun: 0,
    cacheHitsThisRun: 0,
    cacheReadFailuresThisRun: 0,
    failedThisRun: 0,
    deferredThisRun: 0,
    noImagesThisRun: 0,
    imagesSelected: 0,
    phaseBudgetMs: boundedPhaseBudgetMs,
    listingBudgetMs: boundedListingBudgetMs,
    maxImagesPerListing: boundedMaxImages,
    phaseBudgetExhausted: false,
    elapsedMs: 0,
    provider: {}
  };

  if (!visualProvider) {
    result.statusCounts = statusCounts(entries, cache);
    return result;
  }

  for (let index = 0; index < ranked.length; index += 1) {
    const candidate = ranked[index];
    const { entry, detail, priority } = candidate;
    const evidence = evidenceFor(detail);
    const images = Array.isArray(evidence?.images) ? evidence.images : [];

    if (!images.length) {
      cache.items[entry.id] = {
        ...detail,
        listingEvidence: { ...evidence, visualEvidenceStatus: 'no-images', visualEvidenceError: undefined }
      };
      result.noImagesThisRun += 1;
      continue;
    }

    const selectedImages = images.slice(0, boundedMaxImages);
    let cacheReadError = null;
    // Budget/circuit gates bound new work, not already persisted exact-context
    // evidence. This capability cannot fetch images or invoke the provider API.
    if (typeof visualProvider.getCachedFindings === 'function') {
      let findings;
      try {
        findings = await visualProvider.getCachedFindings({ images: selectedImages, listingEvidence: evidence });
      } catch (error) {
        // A failed read is neither a cache miss nor a valid empty result.
        // Keep the existing evidence and run the normal gates before recording
        // this listing's failure through the provider-neutral error boundary.
        cacheReadError = { cause: error };
        result.cacheReadFailuresThisRun += 1;
      }
      if (Array.isArray(findings)) {
        const nextEvidence = await analyzeClient(evidence, { analyze: async () => findings }, { images: selectedImages });
        cache.items[entry.id] = { ...detail, listingEvidence: nextEvidence };
        result.cacheHitsThisRun += 1;
        if (nextEvidence.visualEvidenceStatus === 'completed') result.completedThisRun += 1;
        else result.failedThisRun += 1;
        continue;
      }
    }

    const elapsedMs = Math.max(0, nowClient() - startedAt);
    if (elapsedMs >= boundedPhaseBudgetMs) {
      if (!result.phaseBudgetExhausted) {
        result.phaseBudgetExhausted = true;
        progress(onProgress, { type: 'phase-budget-exhausted', index: index + 1, total: ranked.length, elapsedMs, phaseBudgetMs: boundedPhaseBudgetMs });
      }
      cache.items[entry.id] = {
        ...detail,
        listingEvidence: deferEvidence(evidence, 'OLX visual analysis deferred: phase wall-clock budget exhausted for this run')
      };
      result.deferredThisRun += 1;
      continue;
    }

    const before = providerStats(visualProvider);
    if (budgetExhausted(before)) {
      cache.items[entry.id] = {
        ...detail,
        listingEvidence: deferEvidence(evidence, 'OLX visual analysis deferred: Gemini API request budget exhausted for this run')
      };
      result.deferredThisRun += 1;
      continue;
    }
    if (before.circuitBreakerOpen) {
      cache.items[entry.id] = {
        ...detail,
        listingEvidence: deferEvidence(evidence, 'OLX visual analysis deferred: visual provider unavailable for the remainder of this run')
      };
      result.deferredThisRun += 1;
      continue;
    }

    if (cacheReadError) {
      const nextEvidence = await analyzeClient(evidence, {
        analyze: async () => { throw cacheReadError.cause; }
      }, { images: selectedImages });
      cache.items[entry.id] = { ...detail, listingEvidence: nextEvidence };
      result.failedThisRun += 1;
      continue;
    }

    const remainingPhaseMs = Math.max(1, boundedPhaseBudgetMs - elapsedMs);
    const deadlineMs = Math.min(boundedListingBudgetMs, remainingPhaseMs);
    const deadlineSignal = AbortSignal.timeout(deadlineMs);
    result.attemptedListings += 1;
    result.imagesSelected += selectedImages.length;
    progress(onProgress, {
      type: 'attempt', index: index + 1, total: ranked.length, id: entry.id, priority,
      selectedImages: selectedImages.length, totalImages: images.length, elapsedMs,
      remainingMs: remainingPhaseMs, listingCapMs: boundedListingBudgetMs, deadlineMs
    });

    let nextEvidence = await analyzeClient(evidence, visualProvider, { images: selectedImages, signal: deadlineSignal });
    const listingTimedOut = deadlineSignal.aborted && deadlineMs === boundedListingBudgetMs;
    if (listingTimedOut) {
      nextEvidence = deferEvidence(evidence, `OLX visual analysis deferred: per-listing wall-clock cap exceeded (${boundedListingBudgetMs} ms)`);
    }
    cache.items[entry.id] = { ...detail, listingEvidence: nextEvidence };
    if (nextEvidence.visualEvidenceStatus === 'completed') result.completedThisRun += 1;
    else if (nextEvidence.visualEvidenceStatus === 'deferred') result.deferredThisRun += 1;
    else if (nextEvidence.visualEvidenceStatus === 'no-images') result.noImagesThisRun += 1;
    else result.failedThisRun += 1;
    progress(onProgress, {
      type: 'result', index: index + 1, total: ranked.length, id: entry.id,
      status: nextEvidence.visualEvidenceStatus, outcome: listingTimedOut ? 'listing-timeout-deferred' : nextEvidence.visualEvidenceStatus,
      listingCapMs: boundedListingBudgetMs, deadlineMs, elapsedMs: Math.max(0, nowClient() - startedAt)
    });
  }

  result.elapsedMs = Math.max(0, nowClient() - startedAt);
  result.provider = compactProviderStats(providerStats(visualProvider));
  result.statusCounts = statusCounts(entries, cache);
  return result;
}
