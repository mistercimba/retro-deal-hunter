import { normalize } from './cex-match.mjs';
import {
  marketplacePricechartingCacheKey,
  marketplacePricechartingCandidateForLookup
} from './marketplace-pricecharting-cache.mjs';
import { getDefaultPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import { resolveMarketplaceLocalPricechartingCandidate } from './marketplace-pricecharting-local.mjs';
import { bundleParseIsValuable } from './bundle-parser.mjs';
import { scoreDeal } from './deal-score.mjs';
import { listingAuthenticity, listingCompleteness } from './listing-text-signals.mjs';
import { canonicalRuntimeLookups } from './marketplace-valuation-targets.mjs';
import {
  MARKETPLACE_MEDIA_TYPES,
  lookupConditionContext,
  marketplaceMediaType,
  summarizeCexConditionCompatibility
} from './valuation-safety.mjs';

export const MARKETPLACE_VALUATION_POLICY_VERSION = 'v6';

const finiteMoney = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(Number(value).toFixed(2))
  : null;

const percentageDifference = (candidate, baseline) => {
  if (!Number.isFinite(candidate) || !Number.isFinite(baseline) || baseline === 0) return null;
  return Number((((candidate - baseline) / baseline) * 100).toFixed(2));
};

const conditionReference = (reference, conditionField) => conditionField ? reference?.[conditionField] ?? null : null;
const conditionLabelFromField = (conditionField) => conditionField === 'cibEur'
  ? 'CIB'
  : conditionField === 'newEur'
    ? 'New'
    : conditionField === 'looseEur'
      ? 'Loose'
      : 'Unknown';

function conditionSummary(contexts, fallback) {
  if (!contexts.length) return fallback;
  const values = contexts.map((context) => context.condition);
  if (values.some((value) => value === 'Unknown')) return 'Unknown';
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : 'Mixed';
}

function selectedConditionSummary(fields) {
  if (!fields.length) return 'Unknown';
  const labels = fields.map(conditionLabelFromField);
  if (labels.some((label) => label === 'Unknown')) return labels.every((label) => label === 'Unknown') ? 'Unknown' : 'Mixed';
  const unique = [...new Set(labels)];
  return unique.length === 1 ? unique[0] : 'Mixed';
}

/** `single`: the text is about one game, so what it says about box and manual is about that game. */
export function inferListingCondition(title, description, { single = false } = {}) {
  const explicit = explicitListingCondition(title, description);
  if (!single) return explicit;
  // A home-made box is never priced as a complete game (#48).
  if (explicit === 'CIB' && listingAuthenticity(title, description).packagingRepro) return 'Unknown';
  if (explicit !== 'Unknown') return explicit;
  const read = listingCompleteness(title, description);
  // Without the manual there is no price reference of its own: it stays to be confirmed.
  return ['New', 'CIB', 'Loose'].includes(read) ? read : 'Unknown';
}

function explicitListingCondition(title, description) {
  const titleText = normalize(title ?? '');
  const text = normalize(`${title ?? ''} ${description ?? ''}`);

  if (/\b(?:loose|cart(?:ridge)? only|cartridge only|disc only|disk only|sem caixa|sem box|sem estojo|so cartucho|apenas cartucho|so disco|apenas disco)\b/.test(text)) return 'Loose';
  if (/\b(?:sealed|factory sealed|unopened|never opened|nunca abert[oa]|lacrado|selado|por abrir|novo em folha|brand new|new and sealed)\b/.test(text)) return 'New';
  if (/\b(?:cib|complete in box|completo com caixa e manual|completo caixa e manual|caixa e manual|box and manual|box manual|with box and manual)\b/.test(text)) return 'CIB';
  const completeMarker = text.search(/\bcomplet[oa]\b/);
  if (completeMarker >= 0) {
    const nearby = text.slice(Math.max(0, completeMarker - 60), completeMarker + 120);
    const manualMissing = /\b(?:sem(?:\s+\w+){0,2}|falta(?:m)?)\s+manua(?:l|is)\b/.test(nearby);
    if (!manualMissing && /\bcaixa\b/.test(nearby) && /\bmanua(?:l|is)\b/.test(nearby)) return 'CIB';
  }
  if (/\bcomplet[oa]\b/.test(titleText)) return 'CIB';
  return 'Unknown';
}

export function pricechartingCacheKey(platform, match) {
  if (!platform || !match?.boxId || !match?.boxName) return null;
  return marketplacePricechartingCacheKey({ platform, boxId: match.boxId, boxName: match.boxName });
}

function cachedReference(cache, listing, lookup, fxRate) {
  if (!Number.isFinite(fxRate)) return null;
  const candidate = marketplacePricechartingCandidateForLookup(listing, lookup);
  if (!candidate) return null;
  const key = marketplacePricechartingCacheKey(candidate);
  const result = key ? cache?.[key]?.result : null;
  if (!result) return null;
  return {
    key,
    source: 'remote-cache',
    identitySource: candidate.identitySource ?? null,
    title: result.title ?? null,
    url: result.url ?? null,
    matchConfidence: result.matchConfidence ?? null,
    matchedBy: null,
    looseEur: result.looseUsd == null ? null : finiteMoney(Number(result.looseUsd) * fxRate),
    cibEur: result.cibUsd == null ? null : finiteMoney(Number(result.cibUsd) * fxRate),
    newEur: result.newUsd == null ? null : finiteMoney(Number(result.newUsd) * fxRate)
  };
}

function localShadowReference({ catalogIndex, listing, lookup, fxRate, currentReference, conditionField }) {
  const candidate = marketplacePricechartingCandidateForLookup(listing, lookup);
  if (!candidate) {
    return {
      platform: lookup?.platform ?? listing?.platform ?? null,
      queryTitle: lookup?.query ?? listing?.title ?? null,
      identitySource: null,
      matchFound: false,
      matchConfidence: null,
      matchedBy: null,
      localTitle: null,
      localUrl: null,
      looseUsd: null,
      cibUsd: null,
      newUsd: null,
      looseEur: null,
      cibEur: null,
      newEur: null,
      selectedCondition: conditionLabelFromField(conditionField),
      selectedLocalEur: null,
      selectedCurrentEur: conditionReference(currentReference, conditionField),
      selectedDifferencePct: null
    };
  }

  const local = resolveMarketplaceLocalPricechartingCandidate(candidate, catalogIndex);
  if (!local) {
    return {
      platform: candidate.platform,
      queryTitle: candidate.boxName,
      identitySource: candidate.identitySource ?? null,
      matchFound: false,
      matchConfidence: null,
      matchedBy: null,
      localTitle: null,
      localUrl: null,
      looseUsd: null,
      cibUsd: null,
      newUsd: null,
      looseEur: null,
      cibEur: null,
      newEur: null,
      selectedCondition: conditionLabelFromField(conditionField),
      selectedLocalEur: null,
      selectedCurrentEur: conditionReference(currentReference, conditionField),
      selectedDifferencePct: null
    };
  }

  const convert = (value) => Number.isFinite(fxRate) && finiteMoney(value) !== null
    ? finiteMoney(Number(value) * fxRate)
    : null;
  const localValues = {
    looseEur: convert(local.looseUsd),
    cibEur: convert(local.cibUsd),
    newEur: convert(local.newUsd)
  };
  const selectedLocalEur = conditionReference(localValues, conditionField);
  const selectedCurrentEur = conditionReference(currentReference, conditionField);

  return {
    platform: candidate.platform,
    queryTitle: candidate.boxName,
    identitySource: candidate.identitySource ?? null,
    matchFound: true,
    matchConfidence: local.matchConfidence,
    matchedBy: local.matchedBy,
    localTitle: local.title,
    localUrl: local.url,
    looseUsd: finiteMoney(local.looseUsd),
    cibUsd: finiteMoney(local.cibUsd),
    newUsd: finiteMoney(local.newUsd),
    ...localValues,
    selectedCondition: conditionLabelFromField(conditionField),
    selectedLocalEur,
    selectedCurrentEur,
    selectedDifferencePct: percentageDifference(selectedLocalEur, selectedCurrentEur)
  };
}

function buildLocalPricechartingShadow({
  catalogIndex,
  listing,
  targets,
  pcMatches,
  fxRate,
  conditionFields,
  currentSelectedReferenceEur
}) {
  const references = targets.map((lookup, index) => localShadowReference({
    catalogIndex,
    listing,
    lookup,
    fxRate,
    currentReference: pcMatches[index],
    conditionField: conditionFields[index]
  }));
  const matchedCount = references.filter((reference) => reference.matchFound).length;
  const usable = references.map((reference, index) => Number.isFinite(reference.selectedLocalEur)
    ? reference.selectedLocalEur * (Number(targets[index]?.quantity) || 1)
    : null).filter((value) => Number.isFinite(value));
  const fullMatchCoverage = targets.length > 0 && matchedCount === targets.length;
  const fullPriceCoverage = targets.length > 0 && usable.length === targets.length;
  const selectedReferenceEur = fullPriceCoverage
    ? finiteMoney(usable.reduce((sum, value) => sum + value, 0))
    : null;

  return {
    mode: 'local-first-comparison',
    catalogSource: catalogIndex?.source ?? null,
    catalogGeneratedAt: catalogIndex?.generatedAt ?? null,
    targetCount: targets.length,
    matchedCount,
    usableCount: usable.length,
    fullMatchCoverage,
    fullPriceCoverage,
    selectedCondition: selectedConditionSummary(conditionFields),
    selectedReferenceEur,
    currentSelectedReferenceEur,
    differencePct: percentageDifference(selectedReferenceEur, currentSelectedReferenceEur),
    references
  };
}

function localFirstReference(shadowReference) {
  if (!shadowReference?.matchFound || !Number.isFinite(shadowReference.selectedLocalEur)) return null;
  return {
    key: null,
    source: 'local-pal-catalog',
    identitySource: shadowReference.identitySource ?? null,
    title: shadowReference.localTitle ?? null,
    url: shadowReference.localUrl ?? null,
    matchConfidence: shadowReference.matchConfidence ?? null,
    matchedBy: shadowReference.matchedBy ?? null,
    looseEur: shadowReference.looseEur,
    cibEur: shadowReference.cibEur,
    newEur: shadowReference.newEur,
    selectedCondition: shadowReference.selectedCondition ?? null
  };
}

export function buildMarketplaceValuation({
  listing,
  lookups,
  pricechartingCache = {},
  fxRate = null,
  localPricechartingCatalog = undefined
}) {
  const listingCondition = inferListingCondition(listing?.title, listing?.description, { single: !listing?.isBundle });
  const mediaType = marketplaceMediaType(listing);
  const unsafeBundleParse = listing?.isBundle && listing?.bundleParse && !bundleParseIsValuable(listing.bundleParse);
  const targets = !unsafeBundleParse ? canonicalRuntimeLookups(listing, lookups) : [];
  const conditionContexts = targets.map((lookup) => lookupConditionContext(listing, lookup, listingCondition));
  const conditionFields = conditionContexts.map((context) => context.conditionField);
  const condition = listing?.isBundle ? conditionSummary(conditionContexts, listingCondition) : listingCondition;
  const cexCompatibility = summarizeCexConditionCompatibility(listing, listingCondition, targets);
  const identityExact = cexCompatibility.identityMatches;
  const exact = cexCompatibility.compatibleMatches;
  const remotePcMatches = targets.map((lookup) => cachedReference(pricechartingCache, listing, lookup, fxRate));
  const remoteUsablePc = targets.map((_, index) => conditionReference(remotePcMatches[index], conditionFields[index]))
    .map((value, index) => Number.isFinite(value) ? value * (Number(targets[index]?.quantity) || 1) : null)
    .filter((value) => Number.isFinite(value));
  const remoteFullPcCoverage = targets.length > 0 && remoteUsablePc.length === targets.length;
  const remotePcConditionTotal = remoteFullPcCoverage
    ? finiteMoney(remoteUsablePc.reduce((sum, value) => sum + value, 0))
    : null;

  const resolvedLocalCatalog = localPricechartingCatalog === null
    ? null
    : localPricechartingCatalog ?? getDefaultPricechartingLocalCatalogIndex();
  const pricechartingLocalShadow = buildLocalPricechartingShadow({
    catalogIndex: resolvedLocalCatalog,
    listing,
    targets,
    pcMatches: remotePcMatches,
    fxRate,
    conditionFields,
    currentSelectedReferenceEur: remotePcConditionTotal
  });
  const localPcMatches = pricechartingLocalShadow.references.map(localFirstReference);
  const pcMatches = targets.map((_, index) => localPcMatches[index] ?? remotePcMatches[index]);
  const localReferenceCount = localPcMatches.filter(Boolean).length;
  const remoteFallbackCount = pcMatches.filter((match) => match?.source === 'remote-cache').length;

  const usablePc = targets.map((_, index) => conditionReference(pcMatches[index], conditionFields[index]))
    .map((value, index) => Number.isFinite(value) ? value * (Number(targets[index]?.quantity) || 1) : null)
    .filter((value) => Number.isFinite(value));
  const fullPcCoverage = targets.length > 0 && usablePc.length === targets.length;
  const fullCexIdentityCoverage = targets.length > 0 && identityExact.length === targets.length;
  const fullCexCoverage = targets.length > 0 && exact.length === targets.length;
  const allCexHighConfidence = fullCexCoverage && exact.every((lookup) => lookup?.confidence === 'high');
  const allIdentityHighConfidence = fullCexIdentityCoverage && identityExact.every((lookup) => lookup?.confidence === 'high');
  const pcConditionTotal = fullPcCoverage ? finiteMoney(usablePc.reduce((sum, value) => sum + value, 0)) : null;
  const sumLookups = (rows, field) => rows.length > 0 && rows.every((lookup) => finiteMoney(lookup.match[field]) !== null)
    ? finiteMoney(rows.reduce((sum, lookup) => sum + Number(lookup.match[field]) * (Number(lookup.quantity) || 1), 0))
    : null;
  const cexSellTotal = sumLookups(exact, 'sellPrice');
  const cexCashTotal = sumLookups(exact, 'cashPrice');
  const cexVoucherTotal = sumLookups(exact, 'exchangePrice');
  const identityCexSellTotal = sumLookups(identityExact, 'sellPrice');
  const identityCexCashTotal = sumLookups(identityExact, 'cashPrice');
  const identityCexVoucherTotal = sumLookups(identityExact, 'exchangePrice');

  let conservativeReferenceEur = null;
  let conservativeReferenceSource = pcConditionTotal !== null ? 'PriceCharting-only' : null;
  const selectedCondition = selectedConditionSummary(conditionFields);
  if (fullCexCoverage && cexSellTotal !== null && pcConditionTotal !== null) {
    conservativeReferenceEur = Math.min(cexSellTotal, pcConditionTotal);
    conservativeReferenceSource = cexSellTotal <= pcConditionTotal
      ? 'CeX sell (lower of CeX/PriceCharting)'
      : `PriceCharting ${selectedCondition} component mix (lower of CeX/PriceCharting)`;
  } else if (fullCexCoverage && allCexHighConfidence && cexSellTotal !== null) {
    conservativeReferenceEur = cexSellTotal;
    conservativeReferenceSource = 'CeX sell';
  } else if (fullCexCoverage && cexSellTotal !== null) {
    conservativeReferenceSource = 'CeX sell MEDIUM; PriceCharting validation required';
  }

  const verificationContexts = conditionContexts.length
    ? conditionContexts
    : [{ condition: listingCondition, mediaType }];
  const conditionVerificationRequired = verificationContexts.some((context) =>
    context.mediaType === MARKETPLACE_MEDIA_TYPES.OPTICAL && context.condition === 'Unknown');
  const provisionalReferenceEur = conditionVerificationRequired && fullCexIdentityCoverage && allIdentityHighConfidence
    ? identityCexSellTotal
    : null;

  return {
    askPrice: finiteMoney(listing?.price),
    currency: listing?.currency ?? 'EUR',
    inferredCondition: condition,
    pricecharting: {
      mode: 'local-first',
      looseEur: pcMatches.length === targets.length && pcMatches.every((match) => Number.isFinite(match?.looseEur)) ? finiteMoney(pcMatches.reduce((sum, match, index) => sum + match.looseEur * (Number(targets[index]?.quantity) || 1), 0)) : null,
      cibEur: pcMatches.length === targets.length && pcMatches.every((match) => Number.isFinite(match?.cibEur)) ? finiteMoney(pcMatches.reduce((sum, match, index) => sum + match.cibEur * (Number(targets[index]?.quantity) || 1), 0)) : null,
      newEur: pcMatches.length === targets.length && pcMatches.every((match) => Number.isFinite(match?.newEur)) ? finiteMoney(pcMatches.reduce((sum, match, index) => sum + match.newEur * (Number(targets[index]?.quantity) || 1), 0)) : null,
      selectedCondition,
      selectedReferenceEur: pcConditionTotal,
      localReferenceCount,
      remoteFallbackCount,
      references: pcMatches.filter(Boolean),
      fxRate: Number.isFinite(fxRate) ? fxRate : null
    },
    pricechartingLocalShadow,
    cex: {
      sellTotal: cexSellTotal,
      cashTotal: cexCashTotal,
      voucherTotal: cexVoucherTotal,
      identitySellTotal: identityCexSellTotal,
      identityCashTotal: identityCexCashTotal,
      identityVoucherTotal: identityCexVoucherTotal
    },
    coverage: {
      targetCount: targets.length,
      cexIdentityExactCount: identityExact.length,
      cexExactCount: exact.length,
      cexConditionCompatibleCount: exact.length,
      cexConditionMismatchCount: cexCompatibility.incompatibleMatches.length,
      cexAllHighConfidence: allCexHighConfidence,
      pricechartingUsableCount: usablePc.length,
      pricechartingFullCoverage: fullPcCoverage,
      pricechartingLocalCount: localReferenceCount,
      pricechartingRemoteFallbackCount: remoteFallbackCount
    },
    safety: {
      mediaType,
      conditionVerificationRequired,
      componentConditions: targets.map((lookup, index) => ({
        query: lookup.query ?? null,
        platform: lookup.platform ?? null,
        condition: conditionContexts[index]?.condition ?? listingCondition,
        mediaType: conditionContexts[index]?.mediaType ?? mediaType,
        pricechartingCondition: conditionLabelFromField(conditionFields[index])
      })),
      cexConditionMismatchCount: cexCompatibility.incompatibleMatches.length,
      cexConditionMismatches: cexCompatibility.incompatibleMatches.map((check) => ({
        query: check.lookup?.query ?? null,
        boxName: check.lookup?.match?.boxName ?? null,
        condition: check.condition ?? null,
        variant: check.variant,
        reason: check.reason
      })),
      provisionalReferenceEur,
      provisionalReferenceSource: provisionalReferenceEur !== null ? 'CeX sell identity-only; condition verification required' : null
    },
    conservativeReferenceEur,
    conservativeReferenceSource
  };
}

/** Return true unless even the best scoring outcome PC could add is Pass. */
export function pricechartingNeededForDealDetection({ listing, lookups }) {
  const valuation = buildMarketplaceValuation({ listing, lookups, pricechartingCache: {}, fxRate: null });
  if (valuation.safety?.conditionVerificationRequired) return false;
  if (!valuation.coverage.cexAllHighConfidence || valuation.coverage.cexExactCount !== valuation.coverage.targetCount) return true;
  if (listing?.isBundle) return true;

  const targetCount = valuation.coverage.targetCount;
  const optimisticValuation = {
    ...valuation,
    conservativeReferenceEur: valuation.conservativeReferenceEur,
    coverage: {
      ...valuation.coverage,
      pricechartingUsableCount: targetCount,
      pricechartingFullCoverage: true
    },
    pricecharting: {
      ...valuation.pricecharting,
      references: Array.from({ length: targetCount }, () => ({ matchConfidence: 'high' }))
    }
  };
  return scoreDeal({ listing: { ...listing, lookups }, valuation: optimisticValuation }).class !== 'Pass';
}
