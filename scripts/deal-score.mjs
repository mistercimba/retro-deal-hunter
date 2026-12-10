import { MARKETPLACE_MEDIA_TYPES, marketplaceMediaType } from './valuation-safety.mjs';
import { listingContents } from './listing-evaluation.mjs';
import {
  BUYER_PROFILE_POLICY_VERSION,
  buyerProfileListingKind,
  collectibleHardwareSignal,
  gameOnlyCexEvidence
} from './buyer-profile-policy.mjs';

export const DEAL_SCORE_POLICY_VERSION = 'v4';
export const DEAL_CLASS_THRESHOLDS = Object.freeze({
  blastMaxRatio: 0.25,
  blastMinSpreadEur: 25,
  strongMaxRatio: 0.60,
  strongMinSpreadEur: 10
});

const finite = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(value)
  : null;

const round = (value, digits = 1) => Number(value.toFixed(digits));
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));

function identificationSignal(listing) {
  const triage = listing?.sourceTriage ?? {};
  const confidence = String(triage.confidence ?? '').toLowerCase();
  const verdict = String(triage.verdict ?? '').toLowerCase();
  const rawScore = finite(triage.score);

  if (confidence === 'high' || /\b(?:accept|keep|strong|high)\b/.test(verdict)) return { level: 'high', points: 8 };
  if (confidence === 'medium' || /\b(?:review|medium|likely)\b/.test(verdict)) return { level: 'medium', points: 4 };
  if (confidence === 'low' || /\b(?:reject|low|uncertain)\b/.test(verdict)) return { level: 'low', points: -8 };
  if (rawScore !== null) {
    if (rawScore >= 100) return { level: 'high', points: 8 };
    if (rawScore >= 50) return { level: 'medium', points: 4 };
    return { level: 'low', points: -6 };
  }
  return { level: 'unknown', points: 0 };
}

function targetSignal(listing) {
  const text = `${listing?.title ?? ''} ${listing?.platform ?? ''}`.toLowerCase();
  const zelda = /\bzelda\b/.test(text);
  if (zelda && /\bnes\b|nintendo entertainment system/.test(text)) return { label: 'Zelda NES', points: 8 };
  if (zelda) return { label: 'other Zelda', points: 6 };
  if (/game\s*cube/.test(text)) return { label: 'GameCube', points: 4 };
  if (/\bps\s*[12]\b|playstation\s*(?:1|2|one)\b/.test(text)) return { label: 'PS1/PS2', points: 2 };
  if (/\b(?:nes|snes|n64|game\s*boy|gba|gbc|wii|3ds|ds|switch)\b/.test(text)) return { label: 'supported Nintendo', points: 1 };
  return { label: 'other supported target', points: 0 };
}

function economicsPoints(ratio) {
  if (ratio === null || ratio <= 0) return 0;
  if (ratio <= 0.1) return 72;
  if (ratio <= 0.2) return 68;
  if (ratio <= 0.3) return 62;
  if (ratio <= 0.4) return 54;
  if (ratio <= 0.5) return 45;
  if (ratio <= 0.65) return 34;
  if (ratio <= 0.8) return 22;
  if (ratio < 1) return 10;
  return Math.max(-20, round((1 - ratio) * 20));
}

const EXPLICIT_FAKE_PATTERN = /\b(?:repro|reproduction|reprodu[cç][aã]o|replica|fake|bootleg|counterfeit|contraf(?:a[cç][aã]o|eito))\b/i;
const CLONE_CONTEXT_PATTERN = /\b(?:(?:nes|snes|n64|megadrive|mega\s+drive|game\s*boy|playstation|ps[12]|xbox|console|consola|system|hardware|cartridge|cartucho|cart|controller|comando)\s+clone|clone\s+(?:console|consola|system|hardware|cartridge|cartucho|cart|controller|comando))\b/i;
const DISC_ONLY_PATTERN = /\b(?:disc|disk)\s+only\b|\b(?:so|só|apenas)\s+(?:o\s+)?(?:disco|cd|dvd)\b|\bsem\s+(?:caixa|box|estojo)\b/i;
const FOREIGN_EDITION_PATTERN = /\b(?:pal\s*(?:fr|de|it)|(?:vers[aã]o|edi[cç][aã]o|capa|manual)\s+(?:francesa?|franc[eê]s|alem[aã]|alem[aã]o|italiana?|italiano)|(?:french|german|italian)\s+(?:version|edition|cover)|version\s+fran[cç]aise)\b/i;

function identitySignal(listing, { credibleIdentification, fullCex, allMatchesHigh }) {
  const status = String(
    listing?.listingEvidence?.identityStatus
      ?? listing?.sourceTriage?.identityStatus
      ?? ''
  ).trim().toLowerCase();
  const mismatch = status === 'mismatch';
  const evidenceConfirmed = status === 'confirmed';
  const independentlyConfirmed = credibleIdentification && fullCex && allMatchesHigh;
  return {
    status: status || 'not-explicit',
    mismatch,
    confirmed: !mismatch && (evidenceConfirmed || independentlyConfirmed),
    source: evidenceConfirmed ? 'marketplace-evidence' : independentlyConfirmed ? 'triage+high-cex' : 'unresolved'
  };
}

function gamesOnlyScore(listing, valuation) {
  const evidence = gameOnlyCexEvidence(listing, valuation);
  if (!evidence) return null;
  const syntheticListing = {
    ...listing,
    title: evidence.lookups.map((lookup) => lookup.query).filter(Boolean).join(' | ') || listing.title,
    description: `${listing?.description ?? ''} ${listing?.title ?? ''}`.trim(),
    isBundle: evidence.targetCount > 1,
    lookups: evidence.lookups
  };
  const syntheticValuation = {
    askPrice: finite(valuation?.askPrice ?? listing?.price),
    currency: valuation?.currency ?? listing?.currency ?? 'EUR',
    inferredCondition: evidence.inferredCondition,
    pricecharting: { selectedReferenceEur: null, references: [] },
    cex: {
      sellTotal: evidence.conditionVerificationRequired ? null : evidence.sellTotal,
      cashTotal: evidence.conditionVerificationRequired ? null : evidence.cashTotal,
      voucherTotal: evidence.conditionVerificationRequired ? null : evidence.voucherTotal,
      identitySellTotal: evidence.sellTotal,
      identityCashTotal: evidence.cashTotal,
      identityVoucherTotal: evidence.voucherTotal
    },
    coverage: {
      targetCount: evidence.targetCount,
      cexIdentityExactCount: evidence.targetCount,
      cexExactCount: evidence.conditionVerificationRequired ? 0 : evidence.targetCount,
      cexConditionMismatchCount: evidence.conditionVerificationRequired ? evidence.targetCount : 0,
      pricechartingUsableCount: 0
    },
    safety: {
      mediaType: evidence.mediaType,
      conditionVerificationRequired: evidence.conditionVerificationRequired,
      cexConditionMismatchCount: evidence.conditionVerificationRequired ? evidence.targetCount : 0,
      provisionalReferenceEur: evidence.conditionVerificationRequired ? evidence.sellTotal : null
    },
    conservativeReferenceEur: evidence.conditionVerificationRequired ? null : evidence.sellTotal,
    conservativeReferenceSource: evidence.conditionVerificationRequired ? null : 'CeX sell games-only'
  };
  return scoreDeal({ listing: syntheticListing, valuation: syntheticValuation, buyerProfileEnforced: false });
}

/** Pure final post-valuation ranking. PriceCharting-only data is deliberately never a realizable reference. */
export function scoreDeal({ listing = {}, valuation = {}, buyerProfileEnforced = true } = {}) {
  const ask = finite(valuation.askPrice ?? listing.price);
  const reference = finite(valuation.conservativeReferenceEur);
  const ratio = ask !== null && ask >= 0 && reference !== null && reference > 0 ? ask / reference : null;
  const spread = ratio === null ? null : round(reference - ask, 2);
  const identification = identificationSignal(listing);
  const target = targetSignal(listing);
  const coverage = valuation.coverage ?? {};
  const targetCount = Math.max(0, Number(coverage.targetCount) || 0);
  const cexCount = Math.max(0, Number(coverage.cexExactCount) || 0);
  const cexIdentityCount = Math.max(0, Number(coverage.cexIdentityExactCount ?? coverage.cexExactCount) || 0);
  const cexConditionMismatchCount = Math.max(0, Number(coverage.cexConditionMismatchCount ?? valuation.safety?.cexConditionMismatchCount) || 0);
  const pcCount = Math.max(0, Number(coverage.pricechartingUsableCount) || 0);
  const fullCex = targetCount > 0 && cexCount === targetCount;
  const fullPc = targetCount > 0 && pcCount === targetCount;
  const pcReferences = Array.isArray(valuation.pricecharting?.references) ? valuation.pricecharting.references : [];
  const pcConfidences = fullPc && pcReferences.length === targetCount
    ? pcReferences.map((referenceItem) => String(referenceItem?.matchConfidence ?? '').toLowerCase())
    : [];
  const pcMatchConfidence = pcConfidences.length === targetCount && pcConfidences.every((confidence) => confidence === 'high')
    ? 'high'
    : pcConfidences.length === targetCount && pcConfidences.every((confidence) => ['high', 'medium'].includes(confidence))
      ? 'medium/mixed'
      : 'unknown';
  const acceptedMatches = Array.isArray(listing.lookups)
    ? listing.lookups.filter((lookup) => ['high', 'medium'].includes(lookup?.confidence))
    : [];
  const allMatchesHigh = fullCex && acceptedMatches.length === targetCount
    && acceptedMatches.every((lookup) => lookup.confidence === 'high');
  const realBundle = Boolean(listing.isBundle) && targetCount > 1;
  const fullyValuedBundle = realBundle && fullCex && fullPc;
  const authenticityText = `${listing.title ?? ''} ${listing.description ?? ''}`;
  const fakeRisk = EXPLICIT_FAKE_PATTERN.test(authenticityText) || CLONE_CONTEXT_PATTERN.test(authenticityText);
  const foreignEdition = FOREIGN_EDITION_PATTERN.test(authenticityText);
  const cexCash = finite(valuation.cex?.cashTotal);
  const liquiditySupported = ask !== null && ask > 0 && cexCash !== null && cexCash >= ask;
  const condition = valuation.inferredCondition ?? 'Unknown';
  const mediaType = valuation.safety?.mediaType ?? marketplaceMediaType(listing);
  const opticalMedia = mediaType === MARKETPLACE_MEDIA_TYPES.OPTICAL;
  const conditionVerificationRequired = valuation.safety?.conditionVerificationRequired === true
    || (opticalMedia && condition === 'Unknown');
  const opticalDiscOnly = opticalMedia && (condition === 'Loose' || DISC_ONLY_PATTERN.test(authenticityText));
  const provisionalReference = finite(valuation.safety?.provisionalReferenceEur);
  const provisionalRatio = ask !== null && ask >= 0 && provisionalReference !== null && provisionalReference > 0
    ? ask / provisionalReference
    : null;
  const provisionalSpread = provisionalRatio === null ? null : round(provisionalReference - ask, 2);
  const credibleIdentification = ['high', 'medium'].includes(identification.level);
  const identity = identitySignal(listing, { credibleIdentification, fullCex, allMatchesHigh });
  const conditionCompatible = !conditionVerificationRequired && cexConditionMismatchCount === 0;
  const realizableReference = reference !== null && fullCex;

  const components = {
    economics: economicsPoints(ratio),
    identification: identification.points,
    valuationCoverage: reference !== null && fullCex ? 7 : reference !== null ? 3 : -16,
    cexMatchConfidence: allMatchesHigh ? 3 : fullCex ? 1 : -3,
    pricechartingCoverage: fullPc ? 3 : pcCount > 0 ? 0 : -1,
    pricechartingMatchConfidence: fullPc ? (pcMatchConfidence === 'high' ? 2 : pcMatchConfidence === 'medium/mixed' ? 1 : 0) : 0,
    liquidity: liquiditySupported ? 5 : 0,
    condition: condition === 'Unknown' ? -3 : 2,
    bundle: fullyValuedBundle ? 6 : realBundle ? -5 : 0,
    targetPriority: target.points,
    explicitFakeRisk: fakeRisk ? -65 : 0
  };
  let score = clamp(round(Object.values(components).reduce((sum, value) => sum + value, 0)), 0, 100);

  const reasons = [];
  const warnings = [];
  if (ratio !== null) reasons.push(`Ask is ${round(ratio * 100)}% of the conservative reference (${spread >= 0 ? `${spread.toFixed(2)} EUR spread` : 'negative spread'}).`);
  else warnings.push('No realizable conservative reference; PriceCharting-only or condition-incompatible information cannot qualify as a deal reference.');
  reasons.push(`${target.label} priority contributes ${target.points} point${target.points === 1 ? '' : 's'}.`);
  reasons.push(`Identification confidence: ${identification.level}.`);
  reasons.push(`Identity confirmation: ${identity.confirmed ? `confirmed via ${identity.source}` : identity.status}.`);
  if (liquiditySupported) reasons.push('CeX cash is at least the ask and supports liquidity (voucher value was not used).');
  if (condition === 'Unknown') warnings.push('Condition is inferred as Unknown and receives less trust.');
  if (fullyValuedBundle) reasons.push('Real bundle has full CeX and PriceCharting coverage.');
  else if (realBundle) warnings.push('Bundle coverage is partial or uncertain; no full-lot bonus was awarded.');
  if (cexConditionMismatchCount > 0) warnings.push(`${cexConditionMismatchCount} CeX identity match(es) were excluded because the listing condition is incompatible with the CeX packaging variant.`);
  if (fakeRisk) {
    warnings.push('Listing explicitly signals reproduction/fake/clone/bootleg/counterfeit risk.');
    score = Math.min(score, 54);
  }

  const protectedTarget = ['Zelda NES', 'other Zelda'].includes(target.label);
  const tinyAbsoluteSpread = spread !== null && spread >= 0 && spread < 5 && ratio !== null && ratio > 0.3;
  const opticalDiscOnlyExceptional = opticalDiscOnly
    && reference !== null && reference >= 20
    && ratio !== null && ratio <= 0.3;
  const provisionalConditionWatch = conditionVerificationRequired
    && credibleIdentification
    && provisionalRatio !== null && provisionalRatio <= 0.65
    && provisionalSpread !== null && provisionalSpread >= 5;
  const gameCubeCollectorWatch = target.label === 'GameCube'
    && reference !== null && ratio !== null && ratio <= 1.05
    && credibleIdentification && !fakeRisk && !opticalDiscOnly && !foreignEdition;
  const blastEconomics = ratio !== null
    && ratio <= DEAL_CLASS_THRESHOLDS.blastMaxRatio
    && spread !== null
    && spread >= DEAL_CLASS_THRESHOLDS.blastMinSpreadEur;
  const strongEconomics = ratio !== null
    && ratio <= DEAL_CLASS_THRESHOLDS.strongMaxRatio
    && spread !== null
    && spread >= DEAL_CLASS_THRESHOLDS.strongMinSpreadEur;
  const hardConstraintBlocked = fakeRisk || identity.mismatch || !conditionCompatible;
  const canBlast = realizableReference
    && identity.confirmed
    && allMatchesHigh
    && blastEconomics
    && !hardConstraintBlocked
    && !opticalDiscOnly;
  const canStrong = realizableReference
    && identity.confirmed
    && strongEconomics
    && !hardConstraintBlocked;

  let classification;
  if (canBlast && score >= 78) classification = '🔥 GRANDA BLAST';
  else if (canStrong && score >= 58) classification = '🔥 Strong Deal';
  else if (reference === null || !fullCex || identification.level === 'low') classification = score >= 20 ? '👀 Watch' : 'Pass';
  else if (score >= 30) classification = '👀 Watch';
  else classification = 'Pass';

  // Hard constraints always beat economics and user-priority bonuses.
  if (identity.mismatch) {
    classification = 'Pass';
    warnings.push('Marketplace identity is explicitly mismatched; automated deal promotion is blocked.');
  } else if (fakeRisk) {
    classification = 'Pass';
    warnings.push('Explicit reproduction/fake risk is a hard blocker for automated deal promotion.');
  } else if (conditionVerificationRequired) {
    classification = provisionalConditionWatch ? '👀 Watch' : 'Pass';
    warnings.push('Optical-media condition is Unknown; Strong/GRANDA BLAST is blocked until completeness is verified.');
    if (provisionalConditionWatch) reasons.push('Identity-only CeX economics justify a condition-verification Watch, not an automated buy recommendation.');
  } else if (cexConditionMismatchCount > 0) {
    classification = 'Pass';
    warnings.push('Condition-incompatible CeX evidence is a hard blocker for automated deal promotion.');
  } else if (opticalDiscOnly && !opticalDiscOnlyExceptional) {
    classification = 'Pass';
    warnings.push('Optical-media listing is loose/disc-only without an exceptional condition-compatible deal (reference must be at least 20 EUR and ask at most 30% of it).');
  } else if (foreignEdition && ratio !== null && ratio > 0.65) {
    classification = 'Pass';
    warnings.push('Explicit FR/DE/IT edition needs a materially larger discount (ask must be at most 65% of reference).');
  } else if (tinyAbsoluteSpread && target.label !== 'GameCube' && !protectedTarget) {
    classification = 'Pass';
    warnings.push('Absolute spread is below 5 EUR; routine low-value arbitrage is not worth surfacing.');
  } else if (gameCubeCollectorWatch && classification === 'Pass') {
    classification = '👀 Watch';
    reasons.push('GameCube collector interest keeps a clean near-market listing as a weak Watch.');
  }

  if (blastEconomics && !canBlast && classification !== '🔥 GRANDA BLAST') {
    if (!identity.confirmed) warnings.push('GRANDA BLAST blocked: identity is not confirmed strongly enough.');
    if (spread !== null && spread < DEAL_CLASS_THRESHOLDS.blastMinSpreadEur) warnings.push(`GRANDA BLAST requires at least ${DEAL_CLASS_THRESHOLDS.blastMinSpreadEur} EUR absolute upside.`);
    if (opticalDiscOnly) warnings.push('GRANDA BLAST is blocked for optical loose/disc-only media; an exceptional copy may still qualify as Strong.');
  }
  if (score >= 58 && !canStrong && classification !== '🔥 GRANDA BLAST' && classification !== '🔥 Strong Deal') {
    if (ratio !== null && ratio > DEAL_CLASS_THRESHOLDS.strongMaxRatio) warnings.push(`Strong Deal requires ask at or below ${round(DEAL_CLASS_THRESHOLDS.strongMaxRatio * 100)}% of the realizable reference.`);
    if (spread !== null && spread < DEAL_CLASS_THRESHOLDS.strongMinSpreadEur) warnings.push(`Strong Deal requires at least ${DEAL_CLASS_THRESHOLDS.strongMinSpreadEur} EUR absolute upside.`);
  }

  const buyerKind = buyerProfileListingKind(listing);
  const specialHardware = collectibleHardwareSignal(listing);
  let buyerProfile = {
    version: BUYER_PROFILE_POLICY_VERSION,
    kind: buyerKind,
    specialHardware,
    allowAlert: true,
    reason: 'games-or-non-hardware',
    gamesOnlyClass: null
  };
  if (buyerProfileEnforced && ['console', 'mixed-bundle'].includes(buyerKind)) {
    if (specialHardware) {
      buyerProfile = { ...buyerProfile, reason: 'collectible-special-hardware' };
    } else if (buyerKind === 'console') {
      classification = 'Pass';
      buyerProfile = { ...buyerProfile, allowAlert: false, reason: 'ordinary-console-hardware' };
      warnings.push('Games-only buyer profile suppresses ordinary console hardware.');
    } else if (classification === '🔥 GRANDA BLAST') {
      buyerProfile = { ...buyerProfile, reason: 'exceptional-mixed-bundle' };
      reasons.push('Games-only buyer profile keeps an exceptional mixed bundle that already cleared GRANDA BLAST safety/economics.');
    } else {
      const gameDeal = gamesOnlyScore(listing, valuation);
      const gamesOnlyClass = gameDeal?.class ?? 'Pass';
      const gamesJustifyAlert = gamesOnlyClass !== 'Pass';
      buyerProfile = {
        ...buyerProfile,
        allowAlert: gamesJustifyAlert,
        reason: gamesJustifyAlert ? 'games-alone-justify-alert' : 'mixed-console-bundle-games-insufficient',
        gamesOnlyClass
      };
      if (gamesJustifyAlert) {
        reasons.push(`Games-only buyer profile: included games alone qualify as ${gamesOnlyClass}.`);
      } else {
        classification = 'Pass';
        warnings.push('Games-only buyer profile suppresses this ordinary mixed console bundle because the included games alone do not clear the normal deal threshold.');
      }
    }
  } else if (!buyerProfileEnforced) {
    buyerProfile = { ...buyerProfile, reason: 'internal-games-only-evaluation' };
  }

  // What is really for sale (#30): a manual, a box or a Japanese release is never priced as the
  // PAL game; a lot that names an accessory (case, display stand…) is only worth a look.
  const listingContentsKind = listingContents(listing.title, listing.description ?? '');
  if (['manual', 'box', 'japanese'].includes(listingContentsKind) && classification !== 'Pass') {
    classification = 'Pass';
    warnings.push(`Listing contents guard: ${listingContentsKind === 'japanese' ? 'Japanese release, not comparable with PAL references' : `looks like the ${listingContentsKind} only, not the game`}.`);
  } else if (listingContentsKind === 'with-accessory' && ['🔥 GRANDA BLAST', '🔥 Strong Deal'].includes(classification)) {
    classification = '👀 Watch';
    warnings.push('Listing contents guard: an accessory is named, so confirm what is included before treating it as a deal.');
  }

  return {
    score,
    class: classification,
    askReferenceRatio: ratio === null ? null : round(ratio, 4),
    absoluteSpreadEur: spread,
    components,
    reasons,
    warnings,
    buyerProfile,
    signals: {
      conservativeReferenceAvailable: reference !== null,
      realizableReference,
      identificationConfidence: identification.level,
      identityStatus: identity.status,
      identityConfirmed: identity.confirmed,
      identityConfirmationSource: identity.source,
      identityMismatch: identity.mismatch,
      targetPriority: target.label,
      inferredCondition: condition,
      mediaType,
      conditionCompatible,
      conditionVerificationRequired,
      hardConstraintBlocked,
      blastEconomics,
      strongEconomics,
      blastMaxRatio: DEAL_CLASS_THRESHOLDS.blastMaxRatio,
      blastMinSpreadEur: DEAL_CLASS_THRESHOLDS.blastMinSpreadEur,
      strongMaxRatio: DEAL_CLASS_THRESHOLDS.strongMaxRatio,
      strongMinSpreadEur: DEAL_CLASS_THRESHOLDS.strongMinSpreadEur,
      cexMatchCoverage: targetCount ? `${cexCount}/${targetCount}` : '0/0',
      cexIdentityMatchCoverage: targetCount ? `${cexIdentityCount}/${targetCount}` : '0/0',
      cexConditionMismatchCount,
      pricechartingCoverage: targetCount ? `${pcCount}/${targetCount}` : '0/0',
      pricechartingMatchConfidence: pcMatchConfidence,
      cexMatchesAllHighConfidence: allMatchesHigh,
      cexCashSupportsAsk: liquiditySupported,
      realBundle,
      fullyValuedBundle,
      explicitFakeRisk: fakeRisk,
      opticalDiscOnly,
      opticalDiscOnlyExceptional,
      provisionalConditionWatch,
      foreignLanguageEdition: foreignEdition,
      tinyAbsoluteSpread,
      gameCubeCollectorWatch,
      buyerProfileKind: buyerProfile.kind,
      buyerProfileAllowsAlert: buyerProfile.allowAlert,
      listingContents: listingContentsKind
    }
  };
}

export function compareDeals(left, right) {
  const a = left?.dealScore ?? left;
  const b = right?.dealScore ?? right;
  return (Number(b?.score) || 0) - (Number(a?.score) || 0)
    || (a?.askReferenceRatio ?? Number.POSITIVE_INFINITY) - (b?.askReferenceRatio ?? Number.POSITIVE_INFINITY)
    || (b?.absoluteSpreadEur ?? Number.NEGATIVE_INFINITY) - (a?.absoluteSpreadEur ?? Number.NEGATIVE_INFINITY)
    || (finite(left?.valuation?.askPrice ?? left?.price) ?? Number.POSITIVE_INFINITY) - (finite(right?.valuation?.askPrice ?? right?.price) ?? Number.POSITIVE_INFINITY)
    || String(left?.source ?? '').localeCompare(String(right?.source ?? ''))
    || String(left?.id ?? '').localeCompare(String(right?.id ?? ''));
}
