import { detectMeaningfulPriceDrop, numericMarketplacePrice } from "./marketplace-price-drop.mjs";
import { getListingReview, listingFeedbackKey } from "./feedback-state.mjs";

export const REVIEW_GATE_VERSION = 1;
export const REVIEW_MATERIAL_DELTA_TYPES = Object.freeze(["PRICE_DROP", "CONDITION_CHANGE", "IDENTITY_CHANGE", "BUNDLE_CHANGE", "RECOMMENDATION_UPGRADE"]);
export const REVIEW_GATE_SUPPORTED_SOURCES = Object.freeze(["vinted", "olx"]);

const CONFIDENCE_RANKS = Object.freeze({ missing: 0, limited: 1, medium: 2, high: 3, confirmed: 4 });
const RECOMMENDATION_RANKS = Object.freeze({ pass: 0, watch: 1, strong: 2, blast: 3 });

function objectLike(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function cleanText(value) {
  if (value === null || value === undefined) return null;
  const result = String(value).trim();
  return result ? result : null;
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (objectLike(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]));
  return value;
}

function canonicalComponents(value) {
  const normalized = stableValue(value);
  if (!Array.isArray(normalized)) return normalized;
  return [...normalized].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

export function confidenceRank(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, Math.min(4, value));
  const key = cleanText(value)?.toLowerCase().replace(/[-_ ]/g, "") ?? "missing";
  if (key === "fresh") return CONFIDENCE_RANKS.limited;
  return CONFIDENCE_RANKS[key] ?? CONFIDENCE_RANKS.missing;
}

function confidenceName(rank) {
  return Object.entries(CONFIDENCE_RANKS).find(([, value]) => value === rank)?.[0] ?? "missing";
}

function effectiveConfidence(input, surface, field, nestedValue) {
  const nestedConfidence = objectLike(nestedValue) ? nestedValue.confidence : undefined;
  const requested = nestedConfidence ?? input?.[field + "Confidence"] ?? input?.evaluationConfidence ?? input?.evidenceConfidence ?? input?.confidence;
  const rank = confidenceRank(requested);
  const capped = surface === "fresh" ? Math.min(rank, CONFIDENCE_RANKS.limited) : rank;
  return { rank: capped, name: confidenceName(capped) };
}

function normalizePrice(value, currency) {
  const raw = objectLike(value) ? (value.amount ?? value.value ?? value.price) : value;
  const amount = numericMarketplacePrice(raw);
  if (amount === null) return null;
  return { amount, currency: cleanText(objectLike(value) ? value.currency ?? currency : currency)?.toUpperCase() ?? null };
}

function normalizeCondition(value, confidence) {
  const raw = objectLike(value) ? (value.value ?? value.label ?? value.name) : value;
  const normalized = cleanText(raw);
  if (!normalized) return null;
  return { value: normalized, confidence: confidence.name };
}

function normalizeIdentity(input, confidence) {
  const identity = objectLike(input.identity) ? input.identity : {};
  const title = cleanText(identity.title ?? input.identifiedTitle);
  const platform = cleanText(identity.platform ?? input.platform);
  const status = cleanText(identity.status ?? input.identityStatus);
  if (!title && !platform && !status) return null;
  return { title, platform, status, confidence: confidence.name };
}

function normalizeBundle(input, confidence) {
  const bundle = objectLike(input.bundle) ? input.bundle : {};
  const components = input.components ?? bundle.components ?? input.bundleComponents;
  const fingerprint = input.bundleFingerprint ?? bundle.fingerprint;
  const completeness = input.bundleCompleteness ?? bundle.completeness ?? input.completeness;
  const isBundle = typeof input.isBundle === "boolean" ? input.isBundle : (typeof bundle.isBundle === "boolean" ? bundle.isBundle : null);
  if (components === undefined && fingerprint === undefined && completeness === undefined && isBundle === null) return null;
  return {
    isBundle,
    components: components === undefined ? null : canonicalComponents(components),
    fingerprint: cleanText(fingerprint),
    completeness: cleanText(completeness),
    confidence: confidence.name
  };
}

function canonicalRecommendation(value) {
  const text = cleanText(value)?.toLowerCase() ?? "";
  if (!text) return null;
  if (text.includes("granda blast") || text === "blast") return "blast";
  if (text.includes("strong")) return "strong";
  if (text.includes("watch")) return "watch";
  if (text.includes("pass")) return "pass";
  return null;
}

function normalizeRecommendation(value, confidence) {
  const raw = objectLike(value) ? (value.value ?? value.class ?? value.label ?? value.name) : value;
  const normalized = canonicalRecommendation(raw);
  if (!normalized) return null;
  return { value: normalized, confidence: confidence.name };
}

export function buildReviewObservation(input, { surface = "current" } = {}) {
  if (!objectLike(input)) throw new TypeError("review observation must be an object");
  const source = cleanText(input.source)?.toLowerCase();
  const listingId = cleanText(input.listingId ?? input.id);
  if (!source || !listingId) throw new TypeError("review observation requires source and listingId");
  return {
    version: REVIEW_GATE_VERSION,
    source,
    listingId,
    surface,
    price: normalizePrice(input.price ?? input.currentPrice, input.currency),
    condition: normalizeCondition(input.condition ?? input.conditionLabel, effectiveConfidence(input, surface, "condition", input.condition ?? input.conditionLabel)),
    identity: normalizeIdentity(input, effectiveConfidence(input, surface, "identity", input.identity)),
    bundle: normalizeBundle(input, effectiveConfidence(input, surface, "bundle", input.bundle)),
    recommendation: normalizeRecommendation(
      input.recommendation ?? input.dealScore?.class,
      effectiveConfidence(input, surface, "recommendation", input.recommendation)
    ),
    marketplaceEvent: objectLike(input.marketplaceEvent) ? input.marketplaceEvent : null
  };
}

function observationHasComparableMaterial(observation) {
  const recommendationUsable = Boolean(
    observation?.recommendation &&
    confidenceRank(observation.recommendation.confidence) >= CONFIDENCE_RANKS.medium
  );
  return Boolean(
    observation?.price ||
    observation?.condition ||
    observation?.identity ||
    observation?.bundle ||
    recommendationUsable
  );
}

export function hasUsableMaterialBaseline(baseline, { source, listingId } = {}) {
  if (!objectLike(baseline)) return false;
  const observation = buildReviewObservation({ source, listingId, ...baseline }, { surface: "review" });
  return observationHasComparableMaterial(observation);
}

function reviewedBaseline(review) {
  const baseline = review?.lastPresented?.baseline
    ?? review?.baseline
    ?? review?.lastReviewedSnapshot
    ?? review?.materialState;
  if (!objectLike(baseline)) return null;
  return buildReviewObservation({ source: review.source, listingId: review.listingId, ...baseline }, { surface: "review" });
}

function valueKey(value) {
  return cleanText(value)?.toLowerCase().replace(/\s+/g, " ") ?? null;
}

function conditionChanged(previous, current) {
  if (!previous || !current || !valueKey(previous.value) || !valueKey(current.value)) return null;
  if (confidenceRank(current.confidence) < Math.max(CONFIDENCE_RANKS.medium, confidenceRank(previous.confidence))) return null;
  if (valueKey(previous.value) === valueKey(current.value)) return null;
  return { type: "CONDITION_CHANGE", previous: previous.value, current: current.value, confidence: current.confidence };
}

function identityChanged(previous, current) {
  if (!previous || !current) return null;
  const fields = ["title", "platform", "status"];
  const changed = fields.filter((field) => previous[field] && current[field] && valueKey(previous[field]) !== valueKey(current[field]));
  if (!changed.length || confidenceRank(current.confidence) < Math.max(CONFIDENCE_RANKS.medium, confidenceRank(previous.confidence))) return null;
  return {
    type: "IDENTITY_CHANGE",
    fields: changed,
    previous: Object.fromEntries(changed.map((field) => [field, previous[field]])),
    current: Object.fromEntries(changed.map((field) => [field, current[field]])),
    confidence: current.confidence
  };
}

function recommendationChanged(previous, current) {
  if (!previous || !current) return null;
  const previousRank = RECOMMENDATION_RANKS[previous.value];
  const currentRank = RECOMMENDATION_RANKS[current.value];
  if (previousRank === undefined || currentRank === undefined) return null;
  const previousConfidence = confidenceRank(previous.confidence);
  const currentConfidence = confidenceRank(current.confidence);
  if (
    previousConfidence < CONFIDENCE_RANKS.medium ||
    currentConfidence < Math.max(CONFIDENCE_RANKS.medium, previousConfidence)
  ) return null;
  if (previousRank < RECOMMENDATION_RANKS.watch || currentRank <= previousRank || currentRank < RECOMMENDATION_RANKS.strong) return null;
  return {
    type: "RECOMMENDATION_UPGRADE",
    previous: previous.value,
    current: current.value,
    confidence: current.confidence
  };
}

function bundleFieldValue(bundle, field) {
  if (!bundle) return null;
  if (field === "components") return bundle.components === null || bundle.components === undefined ? null : stableValue(bundle.components);
  if (field === "isBundle") return typeof bundle.isBundle === "boolean" ? bundle.isBundle : null;
  return cleanText(bundle[field]);
}

function bundleFieldEqual(field, previous, current) {
  if (field === "components") return JSON.stringify(previous) === JSON.stringify(current);
  if (field === "isBundle") return previous === current;
  return valueKey(previous) === valueKey(current);
}

function bundleChanged(previous, current) {
  if (!previous || !current) return null;
  if (confidenceRank(current.confidence) < Math.max(CONFIDENCE_RANKS.medium, confidenceRank(previous.confidence))) return null;

  const changed = [];
  const previousValue = {};
  const currentValue = {};
  for (const field of ["components", "fingerprint", "completeness", "isBundle"]) {
    const previousField = bundleFieldValue(previous, field);
    const currentField = bundleFieldValue(current, field);
    if (previousField === null || currentField === null || bundleFieldEqual(field, previousField, currentField)) continue;
    changed.push(field);
    previousValue[field] = previousField;
    currentValue[field] = currentField;
  }
  if (!changed.length) return null;
  return {
    type: "BUNDLE_CHANGE",
    fields: changed,
    previous: stableValue(previousValue),
    current: stableValue(currentValue),
    confidence: current.confidence
  };
}

function explicitMarketplacePriceDrop(previous, current, input) {
  const event = input?.marketplaceEvent;
  if (event?.type !== "PRICE_DROP" || !previous?.price || !current?.price) return null;
  const eventPrevious = numericMarketplacePrice(event.previousPrice);
  const eventCurrent = numericMarketplacePrice(event.currentPrice);
  if (
    eventPrevious === null ||
    eventCurrent === null ||
    eventPrevious !== previous.price.amount ||
    eventCurrent !== current.price.amount ||
    eventCurrent >= eventPrevious
  ) return null;
  return detectMeaningfulPriceDrop({
    previousPrice: eventPrevious,
    currentPrice: eventCurrent,
    minDropAmount: 0,
    minDropPercent: 0
  });
}

function parseTimestamp(value) {
  if (value === null || value === undefined || value === "") return null;
  const timestamp = Date.parse(String(value));
  return Number.isFinite(timestamp) ? timestamp : null;
}

function observationTimestamp(input) {
  const candidates = [
    input?.observedAt,
    input?.firstSeenAt,
    input?.lastSeenAt,
    input?.publishedAt,
    input?.seenAt,
    input?.timestamp,
    input?.meta?.generatedAt
  ];
  for (const value of candidates) {
    const timestamp = parseTimestamp(value);
    if (timestamp !== null) return timestamp;
  }
  return null;
}

function historicalReviewReason(review, input, surface) {
  if (surface !== "catch-up" && surface !== "catchup" && surface !== "backfill") return null;
  const cutoffs = [parseTimestamp(review?.reviewedAt), parseTimestamp(review?.lastPresented?.presentedAt)]
    .filter((value) => value !== null);
  const observedAt = observationTimestamp(input);
  if (!cutoffs.length || observedAt === null) return "HISTORICAL_TIME_UNKNOWN";
  return observedAt <= Math.max(...cutoffs) ? "PRE_REVIEW_HISTORY" : null;
}

export function compareReviewedListing(review, input, { surface = "current" } = {}) {
  if (!review) return [];
  const previous = reviewedBaseline(review);
  if (!previous) return [];
  const current = input?.version === REVIEW_GATE_VERSION && input?.surface ? input : buildReviewObservation(input, { surface });
  const deltas = [];
  const previousCurrency = previous.price?.currency;
  const currentCurrency = current.price?.currency;
  if (previous.price && current.price && (!previousCurrency || !currentCurrency || previousCurrency === currentCurrency)) {
    const priceDrop = explicitMarketplacePriceDrop(previous, current, input)
      ?? detectMeaningfulPriceDrop({ previousPrice: previous.price.amount, currentPrice: current.price.amount });
    if (priceDrop) deltas.push(priceDrop);
  }
  const conditionDelta = conditionChanged(previous.condition, current.condition);
  if (conditionDelta) deltas.push(conditionDelta);
  const identityDelta = identityChanged(previous.identity, current.identity);
  if (identityDelta) deltas.push(identityDelta);
  const bundleDelta = bundleChanged(previous.bundle, current.bundle);
  if (bundleDelta) deltas.push(bundleDelta);
  const recommendationDelta = recommendationChanged(previous.recommendation, current.recommendation);
  if (recommendationDelta) deltas.push(recommendationDelta);
  return deltas;
}

function materialBaselineFromObservation(observation) {
  const baseline = {};
  if (observation?.price) baseline.price = { ...observation.price };
  if (observation?.condition) baseline.condition = { ...observation.condition };
  if (observation?.identity) {
    baseline.identity = Object.fromEntries(
      Object.entries(observation.identity).filter(([, value]) => value !== null && value !== undefined)
    );
  }
  if (observation?.bundle) {
    baseline.bundle = Object.fromEntries(
      Object.entries(observation.bundle).filter(([, value]) => value !== null && value !== undefined)
    );
  }
  if (observation?.recommendation) baseline.recommendation = { ...observation.recommendation };
  return baseline;
}

export function buildPresentedMaterialBaseline(review, input, { surface = "current" } = {}) {
  if (!review) return { baseline: null, deltas: [] };
  const previous = reviewedBaseline(review);
  if (!previous) return { baseline: null, deltas: [] };
  const current = input?.version === REVIEW_GATE_VERSION && input?.surface ? input : buildReviewObservation(input, { surface });
  const deltas = compareReviewedListing(review, input, { surface });
  if (!deltas.length) return { baseline: null, deltas: [] };

  const baseline = materialBaselineFromObservation(previous);
  for (const delta of deltas) {
    if (delta.type === "PRICE_DROP" && current.price) {
      baseline.price = { ...current.price };
      continue;
    }
    if (delta.type === "CONDITION_CHANGE" && current.condition) {
      baseline.condition = { ...current.condition };
      continue;
    }
    if (delta.type === "IDENTITY_CHANGE" && current.identity) {
      const identity = { ...(baseline.identity ?? {}) };
      for (const field of delta.fields ?? []) identity[field] = current.identity[field];
      identity.confidence = current.identity.confidence;
      baseline.identity = identity;
      continue;
    }
    if (delta.type === "BUNDLE_CHANGE" && current.bundle) {
      const bundle = { ...(baseline.bundle ?? {}) };
      const fields = new Set(delta.fields ?? []);
      for (const field of fields) bundle[field] = current.bundle[field];
      if (fields.has("components") && !fields.has("fingerprint")) delete bundle.fingerprint;
      if (fields.has("fingerprint") && !fields.has("components")) delete bundle.components;
      bundle.confidence = current.bundle.confidence;
      baseline.bundle = bundle;
      continue;
    }
    if (delta.type === "RECOMMENDATION_UPGRADE" && current.recommendation) {
      baseline.recommendation = { ...current.recommendation };
    }
  }
  return { baseline, deltas };
}

export function reviewedListingGate(state, input, { surface = "current" } = {}) {
  const source = cleanText(input?.source)?.toLowerCase();
  const listingId = cleanText(input?.listingId ?? input?.id);
  if (!source || !listingId) throw new TypeError("review gate input requires source and listingId");
  const key = listingFeedbackKey(source, listingId);
  if (!REVIEW_GATE_SUPPORTED_SOURCES.includes(source)) {
    return { key, decision: "emit", reason: "UNSUPPORTED_REVIEW_IDENTITY", deltas: [], review: null };
  }
  const review = getListingReview(state, source, listingId);
  if (!review) return { key, decision: "emit", reason: "NO_REVIEW", deltas: [], review: null };
  const comparisonBaseline = reviewedBaseline(review);
  if (!observationHasComparableMaterial(comparisonBaseline)) {
    return { key, decision: "emit", reason: "REVIEW_BASELINE_MISSING", deltas: [], review };
  }
  const historicalReason = historicalReviewReason(review, input, surface);
  if (historicalReason) {
    return { key, decision: "suppress", reason: historicalReason, deltas: [], review };
  }
  const deltas = compareReviewedListing(review, input, { surface });
  return { key, decision: deltas.length ? "emit" : "suppress", reason: deltas.length ? "MATERIAL_DELTA" : "UNCHANGED_REVIEW", deltas, review };
}

export function applyReviewedListingGate(items, state, options = {}) {
  return (items ?? []).filter((item) => reviewedListingGate(state, item, options).decision === "emit");
}
