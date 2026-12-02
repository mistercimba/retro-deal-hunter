import fs from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteJson, readConsistentGeneration, writeGeneration } from './atomic-write.mjs';
import {
  QUALITY_FILTER_VERSION,
  isOlxQualityEligible,
  isOlxReviewEligible,
  needsOlxReview,
  refineOlxItem
} from './olx-quality-filter.mjs';
import {
  OLX_OBSERVED_QUALITY_VERSION,
  observedOlxVersionNeedsReviewRefresh,
  refineObservedOlxItem
} from './olx-observed-quality.mjs';
import { applyMarketplaceDescriptionEvidence } from './marketplace-description-evidence.mjs';
import { mergeFirstTiming, normalizeDealTiming, validTimingIso } from './deal-recall-timing.mjs';

const DATA_DIR = path.resolve('data');
const CANDIDATES_JSON = path.join(DATA_DIR, 'olx-candidates.json');
const CANDIDATES_MD = path.join(DATA_DIR, 'olx-candidates.md');
const NEW_JSON = path.join(DATA_DIR, 'olx-new-review.json');
const NEW_MD = path.join(DATA_DIR, 'olx-new-review.md');
const QUALITY_STATE_JSON = path.join(DATA_DIR, 'olx-quality-seen.json');
const REVIEW_QUEUE_JSON = path.join(DATA_DIR, 'olx-review-queue.json');
const SEARCH_GENERATION = path.join(DATA_DIR, 'search-olx-generation.json');
const REFINE_GENERATION = path.join(DATA_DIR, 'refine-olx-generation.json');
const REVIEW_GENERATION = path.join(DATA_DIR, 'olx-review-generation.json');

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}

function escapeMd(value = '') {
  return String(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function money(item) {
  const value = item.effectivePrice ?? item.price;
  if (value == null) return '—';
  const base = `${Number(value).toFixed(2).replace('.', ',')} ${item.currency || 'EUR'}`;
  return item.priceNote ? `${base} (${item.priceNote})` : base;
}

function evidenceSummary(item) {
  const evidence = item.listingEvidence;
  if (!evidence) return '—';
  const components = (evidence.visualEvidence ?? []).filter((x) => x.confidence >= 0.6).slice(0, 5)
    .map((x) => `${x.label} (${Math.round(x.confidence * 100)}%, img ${x.sourceImageIndex + 1})`);
  return `${evidence.images?.length ?? 0} fotos; visual ${evidence.visualEvidenceStatus ?? 'desconhecido'}; ${components.join(', ') || 'sem achados visuais'}; ${(evidence.conflicts ?? []).map((x) => x.type).join(', ') || 'sem conflitos'}; ${evidence.confidence}`;
}

function markdown(title, generatedAt, items, note) {
  const rows = items.map((item) => `| ${escapeMd(item.dealType)} | ${escapeMd(item.platform)} | ${escapeMd(item.title || '(sem título)')} | ${escapeMd(money(item))} | ${escapeMd(evidenceSummary(item))} | ${escapeMd(item.location || '—')} | ${escapeMd(item.verdict)} | [Abrir anúncio](${item.url}) |`).join('\n');
  return `# ${title}\n\nGenerated: ${generatedAt}\nCandidates: ${items.length}\n\n> ${note}\n\n| Tipo | Plataforma | Título | Preço interpretado | Evidência | Localização | Triage | Link direto |\n|---|---|---|---:|---|---|---|---|\n${rows || '| — | — | Sem candidatos | — | — | — | — | — |'}\n`;
}

function attachDealTiming(item, reviewQueue) {
  const selectionTiming = normalizeDealTiming(reviewQueue?.timings?.[item?.id]);
  const detailFetchedAt = validTimingIso(item?.fetchedAt);
  if (!selectionTiming || !detailFetchedAt) return item;
  if (Date.parse(detailFetchedAt) < Date.parse(selectionTiming.detailSelectedAt)) return item;
  const dealTiming = mergeFirstTiming(selectionTiming, { detailFetchedAt });
  return dealTiming ? { ...item, dealTiming } : item;
}

function refineForReview(item, reviewQueue) {
  return attachDealTiming(
    applyMarketplaceDescriptionEvidence(refineObservedOlxItem(refineOlxItem(item))),
    reviewQueue
  );
}

const { payloads: { candidates: candidatesPayload, review: newPayload } } = await readConsistentGeneration(SEARCH_GENERATION, {
  candidates: CANDIDATES_JSON,
  review: NEW_JSON
});
const qualityState = await readJson(QUALITY_STATE_JSON, { ids: {} });
const reviewQueue = await readJson(REVIEW_QUEUE_JSON, { version: 1, entries: {}, timings: {} });
const originalById = new Map((candidatesPayload.items ?? []).filter((item) => item?.id).map((item) => [item.id, item]));

const refinedCandidates = (candidatesPayload.items ?? []).map((item) => refineForReview(item, reviewQueue));
const qualityEligible = refinedCandidates.filter(isOlxQualityEligible);
const eligible = refinedCandidates.filter(isOlxReviewEligible);
const eligibleIds = new Set(eligible.map((item) => item?.id).filter(Boolean));
qualityState.ids ||= {};
for (const item of refinedCandidates) {
  if (item?.id && !eligibleIds.has(item.id)) delete qualityState.ids[item.id];
}
const refinedNewBase = (newPayload.items ?? []).map((item) => refineForReview(item, reviewQueue)).filter(isOlxReviewEligible);
const qualityRefresh = eligible.filter((item) => {
  const seenEntry = qualityState.ids?.[item.id];
  const coreRefresh = needsOlxReview(
    seenEntry,
    item.triageVersion ?? candidatesPayload.meta?.triageVersion ?? newPayload.meta?.triageVersion
  );
  return coreRefresh || observedOlxVersionNeedsReviewRefresh(
    seenEntry,
    originalById.get(item.id),
    item
  );
});
const refinedNew = [...new Map(
  [...refinedNewBase, ...qualityRefresh]
    .filter((item) => item?.id)
    .map((item) => [item.id, item])
).values()];
const generatedAt = candidatesPayload.meta?.generatedAt ?? new Date().toISOString();

for (const item of eligible) {
  qualityState.ids[item.id] = {
    triageVersion: item.triageVersion ?? candidatesPayload.meta?.triageVersion ?? null,
    qualityFilterVersion: QUALITY_FILTER_VERSION,
    observedQualityVersion: OLX_OBSERVED_QUALITY_VERSION,
    lastEligibleAt: generatedAt
  };
}

const candidateMeta = {
  ...candidatesPayload.meta,
  qualityFilterVersion: QUALITY_FILTER_VERSION,
  observedQualityVersion: OLX_OBSERVED_QUALITY_VERSION,
  eligible: eligible.length,
  unconfirmed: qualityEligible.length - eligible.length,
  qualityRejected: refinedCandidates.length - qualityEligible.length
};
const newMeta = {
  ...newPayload.meta,
  qualityFilterVersion: QUALITY_FILTER_VERSION,
  observedQualityVersion: OLX_OBSERVED_QUALITY_VERSION,
  candidates: refinedNew.length,
  newCandidates: refinedNew.length,
  qualityRefresh: qualityRefresh.length,
  qualityRejected: (newPayload.items?.length ?? 0) - refinedNewBase.length
};

const refineManifest = await writeGeneration({
  manifestPath: REFINE_GENERATION,
  json: [
    { path: CANDIDATES_JSON, payload: { meta: candidateMeta, items: refinedCandidates } },
    { path: NEW_JSON, payload: { meta: newMeta, items: refinedNew } },
    { path: QUALITY_STATE_JSON, payload: qualityState }
  ],
  text: [
  { path: CANDIDATES_MD, contents: markdown(
    'OLX retro candidates',
    generatedAt,
    eligible,
    'Deal-hunter review after quality filtering. Clone/emulation hardware, unsupported-title mismatches, accessory/merchandise/packaging-only listings, false Zelda/Magic matches and tiny Magic lots are suppressed.'
  ) },
  { path: NEW_MD, contents: markdown(
    'New OLX retro candidates',
    generatedAt,
    refinedNew,
    'New/re-evaluated deal-hunter leads after quality filtering. Explicit unsupported-platform titles and non-game/accessory noise are removed; Magic means a real bulk/collection, not tiny lots or accessories.'
  ) }
  ]
});
await atomicWriteJson(REVIEW_GENERATION, refineManifest);

console.log(`OLX quality filter v${QUALITY_FILTER_VERSION}/observed v${OLX_OBSERVED_QUALITY_VERSION}: ${eligible.length} eligible, ${refinedCandidates.length - qualityEligible.length} quality-rejected, ${qualityEligible.length - eligible.length} unconfirmed; ${refinedNew.length} new/re-evaluated remain (${qualityRefresh.length} quality-version refresh).`);
