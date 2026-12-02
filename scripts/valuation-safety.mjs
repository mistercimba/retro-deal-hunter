import { normalize } from './cex-match.mjs';
import { componentConditionForTarget, normalizeComponentEvidence } from './bundle-component-condition.mjs';
import { cexPackagingVariantFromName } from './cex-variant-signals.mjs';

const OPTICAL_PLATFORM_PATTERN = /\b(?:ps\s*1|ps\s*2|playstation\s*(?:1|2|one)|game\s*cube|wii(?:\s*u)?)\b/i;
const CARTRIDGE_PLATFORM_PATTERN = /\b(?:nes|snes|n64|game\s*boy|gbc|gba|game\s*boy\s+advance|ds|3ds|switch)\b/i;

export const MARKETPLACE_MEDIA_TYPES = Object.freeze({
  OPTICAL: 'optical',
  CARTRIDGE: 'cartridge',
  OTHER: 'other'
});

export function marketplaceMediaType(listing = {}) {
  const text = `${listing?.platform ?? ''} ${listing?.title ?? ''}`;
  if (OPTICAL_PLATFORM_PATTERN.test(text)) return MARKETPLACE_MEDIA_TYPES.OPTICAL;
  if (CARTRIDGE_PLATFORM_PATTERN.test(text)) return MARKETPLACE_MEDIA_TYPES.CARTRIDGE;
  return MARKETPLACE_MEDIA_TYPES.OTHER;
}

export function pricechartingConditionField(condition, mediaType) {
  if (condition === 'New') return 'newEur';
  if (condition === 'CIB') return 'cibEur';
  if (condition === 'Loose') return 'looseEur';
  if (condition === 'BoxedNoManual') return null;
  if (condition === 'Unknown' && mediaType === MARKETPLACE_MEDIA_TYPES.OPTICAL) return null;
  return 'looseEur';
}

export function cexPackagingVariant(match = {}) {
  return cexPackagingVariantFromName(match?.boxName ?? '');
}

function componentForLookup(listing = {}, lookup = {}) {
  if (!listing?.isBundle || !Array.isArray(listing?.bundleParse?.components)) return null;
  const query = normalize(lookup?.query);
  const platform = normalize(lookup?.platform);
  const candidates = listing.bundleParse.components
    .map((component) => normalizeComponentEvidence(component, listing.platform))
    .filter(Boolean)
    .filter((component) => normalize(component.title) === query);
  if (!candidates.length) return null;
  return candidates.find((component) => !platform || normalize(component.platform) === platform) ?? candidates[0];
}

export function lookupConditionContext(listing = {}, lookup = {}, listingCondition = 'Unknown') {
  const component = componentForLookup(listing, lookup);
  const condition = component ? componentConditionForTarget(component, listingCondition) : listingCondition;
  const mediaType = marketplaceMediaType({
    platform: lookup?.platform ?? component?.platform ?? listing?.platform,
    title: lookup?.query ?? component?.title ?? listing?.title
  });
  return {
    component,
    condition,
    mediaType,
    conditionField: pricechartingConditionField(condition, mediaType)
  };
}

export function cexConditionCompatibility({ listing = {}, condition = 'Unknown', match = {}, mediaType = null } = {}) {
  const resolvedMediaType = mediaType ?? marketplaceMediaType(listing);
  const variant = cexPackagingVariant(match);

  if (resolvedMediaType === MARKETPLACE_MEDIA_TYPES.CARTRIDGE && (condition === 'CIB' || condition === 'New')) {
    const compatible = variant === 'standard' || variant === 'boxed';
    return {
      compatible,
      mediaType: resolvedMediaType,
      variant,
      reason: compatible ? null : 'cartridge-complete-vs-incomplete-cex'
    };
  }

  if (resolvedMediaType !== MARKETPLACE_MEDIA_TYPES.OPTICAL) {
    return { compatible: true, mediaType: resolvedMediaType, variant, reason: null };
  }

  if (condition === 'Unknown') {
    return {
      compatible: false,
      mediaType: resolvedMediaType,
      variant,
      reason: 'optical-condition-unknown'
    };
  }

  if (condition === 'Loose') {
    const compatible = variant === 'loose';
    return {
      compatible,
      mediaType: resolvedMediaType,
      variant,
      reason: compatible ? null : 'optical-loose-vs-boxed-cex'
    };
  }

  if (condition === 'BoxedNoManual') {
    const compatible = variant === 'boxed-no-manual';
    return {
      compatible,
      mediaType: resolvedMediaType,
      variant,
      reason: compatible ? null : 'optical-boxed-no-manual-vs-cex-variant'
    };
  }

  if (condition === 'CIB' || condition === 'New') {
    const compatible = variant === 'standard' || variant === 'boxed';
    return {
      compatible,
      mediaType: resolvedMediaType,
      variant,
      reason: compatible ? null : 'optical-complete-vs-incomplete-cex'
    };
  }

  return { compatible: false, mediaType: resolvedMediaType, variant, reason: 'unsupported-condition' };
}

export function summarizeCexConditionCompatibility(listing, condition, lookups = []) {
  const identityMatches = lookups.filter((lookup) => ['high', 'medium'].includes(lookup?.confidence) && lookup?.match);
  const checks = identityMatches.map((lookup) => {
    const context = lookupConditionContext(listing, lookup, condition);
    return {
      lookup,
      condition: context.condition,
      component: context.component,
      ...cexConditionCompatibility({ listing, condition: context.condition, mediaType: context.mediaType, match: lookup.match })
    };
  });
  return {
    mediaType: marketplaceMediaType(listing),
    identityMatches,
    compatibleMatches: checks.filter((check) => check.compatible).map((check) => check.lookup),
    incompatibleMatches: checks.filter((check) => !check.compatible),
    checks
  };
}
