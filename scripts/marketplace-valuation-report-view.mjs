import { compareDeals, scoreDeal } from './deal-score.mjs';
import { shouldSuppressListing } from './feedback-state.mjs';
import { isCompactSnapshot, MARKETPLACE_VALUATION_OBSERVATION_VERSION } from './marketplace-valuation-queue.mjs';
import { VALUATION_REPORT_POLICY_VERSION } from './valuation-report-policy.mjs';
import { buildMarketplaceValueChannels } from './marketplace-value-channels.mjs';

const canonicalKey = (listing) => {
  const source = String(listing?.source ?? '').trim().toLowerCase();
  const listingId = String(listing?.id ?? listing?.listingId ?? '').trim();
  return source && listingId ? `${source}:${listingId}` : null;
};

function withValueChannels(listing) {
  if (!listing?.valuation) return listing;
  return {
    ...listing,
    valuation: {
      ...listing.valuation,
      ...buildMarketplaceValueChannels(listing.valuation)
    }
  };
}

/** A stored listing keeps its valuation but is scored again with the current deal policy, so a
 *  scoring fix (e.g. the listing-contents guard, #30) applies at once instead of waiting until the
 *  listing is valued again. Scoring is pure: no CeX or PriceCharting request. */
function rescored(listing) {
  if (!listing?.valuation) return listing;
  try {
    return { ...listing, dealScore: scoreDeal({ listing, valuation: listing.valuation }) };
  } catch {
    return listing;
  }
}

/** Compose the current report independently from the bounded work selection.
 * Current-run results replace durable snapshots for the same marketplace listing. */
export function buildMarketplaceValuationReportView({
  currentListings = [],
  valuationQueue = {},
  feedback = {},
  valuationReportPolicyVersion = VALUATION_REPORT_POLICY_VERSION
} = {}) {
  const currentQueueKeys = new Set(Object.keys(valuationQueue.items ?? {}));
  const byListing = new Map();

  for (const [queueKey, snapshot] of Object.entries(valuationQueue.snapshots ?? {})) {
    if (snapshot?.state !== 'fully-valued'
        || isCompactSnapshot(snapshot)
        || snapshot?.observationVersion !== MARKETPLACE_VALUATION_OBSERVATION_VERSION
        || !snapshot?.observationFingerprint
        || snapshot?.valuationReportPolicyVersion !== valuationReportPolicyVersion
        || currentQueueKeys.has(queueKey)) continue;
    const listing = snapshot.listing;
    const key = canonicalKey(listing);
    if (!key || shouldSuppressListing(feedback, listing.source, listing.id ?? listing.listingId)) continue;
    const valued = snapshot.valuation && !listing?.valuation ? { ...listing, valuation: snapshot.valuation } : listing;
    byListing.set(key, withValueChannels(rescored(valued)));
  }

  for (const listing of currentListings) {
    const key = canonicalKey(listing);
    if (key) byListing.set(key, withValueChannels(listing));
  }

  return [...byListing.values()].sort(compareDeals);
}
