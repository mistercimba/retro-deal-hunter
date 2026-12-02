import { Buffer } from 'node:buffer';

import { listingExpectedProductKind, normalize } from './cex-match.mjs';
import { hasMarketplaceMetadataMismatch } from './marketplace-identity.mjs';

// CeX rejects decoded query strings at 512 bytes. Keep a little headroom for
// normalization/transport differences instead of truncating product identity.
export const MAX_MARKETPLACE_VALUATION_QUERY_BYTES = 480;

const SELLER_BOILERPLATE = /(?:\b(?:veja|ver|consulte|visite)\b.{0,80}\b(?:outros? anuncios?|perfil)\b|\bmais (?:jogos?|itens?)\b.{0,80}\b(?:perfil|anuncios?)\b|\b(?:see|check|visit)\b.{0,80}\b(?:other listings?|profile)\b)/i;

/** A valuation query must be a bounded product identity, never seller prose.
 * Fail closed rather than truncating: a partial title can match the wrong game. */
export function marketplaceValuationQueryIsSafe(value) {
  const text = String(value ?? '').trim();
  if (!text) return false;
  if (Buffer.byteLength(text, 'utf8') >= MAX_MARKETPLACE_VALUATION_QUERY_BYTES) return false;
  return !SELLER_BOILERPLATE.test(normalize(text));
}

/** Enforce the one-product identity of a marketplace single. Persisted targets
 * are deliberately ignored: they may have been produced by an older execution
 * bug, while the listing observation remains the authoritative identity. */
export function canonicalValuationTargets(listing, targets = []) {
  if (hasMarketplaceMetadataMismatch(listing?.listingEvidence)) return [];
  if (listing?.isBundle) {
    const bundleTargets = Array.isArray(targets) ? targets : [];
    // An unsafe persisted component means the old component set itself is not
    // trustworthy. Drop the whole valuation target set so queue normalization
    // can retire/rebuild it rather than silently valuing only part of the lot.
    return bundleTargets.every((target) => marketplaceValuationQueryIsSafe(target?.query))
      ? bundleTargets
      : [];
  }
  const title = String(listing?.title ?? '').trim();
  if (!marketplaceValuationQueryIsSafe(title)) return [];
  return [{
    query: title,
    platform: listing?.platform ?? null,
    quantity: 1,
    expectedProductKind: listingExpectedProductKind(listing) ?? null
  }];
}

function correspondsToCanonicalTarget(lookup, canonical) {
  if (normalize(lookup?.query) !== normalize(canonical.query)) return false;
  if (normalize(lookup?.platform) !== normalize(canonical.platform)) return false;
  const lookupKind = normalize(lookup?.expectedProductKind);
  const canonicalKind = normalize(canonical.expectedProductKind);
  return !lookupKind || !canonicalKind || lookupKind === canonicalKind;
}

function evidenceRank(lookup) {
  if (lookup?.match && lookup.confidence === 'high') return 6;
  if (lookup?.match && lookup.confidence === 'medium') return 5;
  if (lookup?.match) return 4;
  if (lookup?.baseline) return 3;
  if (!lookup?.error && !lookup?.deferred) return 2;
  if (lookup?.deferred) return 1;
  return 0;
}

/** Select the best order-independent evidence for a marketplace single without
 * ever borrowing a match from a different corrupted logical target. */
export function canonicalRuntimeLookups(listing, lookups = []) {
  if (hasMarketplaceMetadataMismatch(listing?.listingEvidence)) return [];
  if (listing?.isBundle) return Array.isArray(lookups) ? lookups : [];
  const [canonical] = canonicalValuationTargets(listing);
  if (!canonical) return [];
  const corresponding = (Array.isArray(lookups) ? lookups : [])
    .filter((lookup) => correspondsToCanonicalTarget(lookup, canonical))
    .sort((left, right) => evidenceRank(right) - evidenceRank(left)
      || JSON.stringify(left).localeCompare(JSON.stringify(right)));
  return [{ ...(corresponding[0] ?? {}), ...canonical }];
}
