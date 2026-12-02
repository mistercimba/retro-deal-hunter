import { compareDeals } from './deal-score.mjs';
import { shouldSuppressListing } from './feedback-state.mjs';
import { MARKETPLACE_VALUATION_OBSERVATION_VERSION } from './marketplace-valuation-queue.mjs';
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
        || snapshot?.observationVersion !== MARKETPLACE_VALUATION_OBSERVATION_VERSION
        || !snapshot?.observationFingerprint
        || snapshot?.valuationReportPolicyVersion !== valuationReportPolicyVersion
        || currentQueueKeys.has(queueKey)) continue;
    const listing = snapshot.listing;
    const key = canonicalKey(listing);
    if (!key || shouldSuppressListing(feedback, listing.source, listing.id ?? listing.listingId)) continue;
    byListing.set(key, withValueChannels(snapshot.valuation && !listing?.valuation
      ? { ...listing, valuation: snapshot.valuation }
      : listing));
  }

  for (const listing of currentListings) {
    const key = canonicalKey(listing);
    if (key) byListing.set(key, withValueChannels(listing));
  }

  return [...byListing.values()].sort(compareDeals);
}
