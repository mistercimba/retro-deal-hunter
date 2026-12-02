import {
  getListingFeedback,
  isIgnoredSeller,
  isSearchDisabledByAcquiredTarget,
  shouldSuppressListing
} from './feedback-state.mjs';

const encounteredVintedSuppressedIds = new Set();

export function feedbackSuppressionReason(state, source, item, cachedDetail = null) {
  if (!item?.id) return null;
  if (shouldSuppressListing(state, source, item.id)) {
    return `listing:${getListingFeedback(state, source, item.id).status}`;
  }
  const sellers = [item.seller?.username, item.seller?.id];
  if (!item.seller?.username && !item.seller?.id) {
    sellers.push(cachedDetail?.seller?.username, cachedDetail?.seller?.id);
  }
  return sellers.some((seller) => seller && isIgnoredSeller(state, source, seller)) ? 'seller:ignoredSeller' : null;
}

export function partitionByFeedback(items, state, source, cache = {}) {
  const allowed = [];
  const suppressed = [];
  for (const item of items) {
    const reason = feedbackSuppressionReason(state, source, item, cache[String(item?.id)]);
    if (reason) suppressed.push({ item, reason });
    else allowed.push(item);
  }
  return { allowed, suppressed };
}

export function filterSearchesByFeedback(searches, state, source, name = (search) => search.name ?? search.label) {
  return searches.filter((search) => !isSearchDisabledByAcquiredTarget(state, source, name(search)));
}

export function pruneVintedSeenSet(previousSeenSet, state) {
  for (const listing of Object.values(state?.listings ?? {})) {
    if (listing.source === 'vinted' && shouldSuppressListing(state, 'vinted', listing.listingId)) {
      previousSeenSet.delete(String(listing.listingId));
    }
  }
  return previousSeenSet;
}

export function pruneOlxSeenState(seen, state) {
  seen.ids ||= {};
  for (const listing of Object.values(state?.listings ?? {})) {
    if (listing.source === 'olx' && shouldSuppressListing(state, 'olx', listing.listingId)) {
      delete seen.ids[String(listing.listingId)];
    }
  }
  return seen;
}

export function acceptOlxResult(item, state, seen, cachedDetail = null) {
  const reason = feedbackSuppressionReason(state, 'olx', item, cachedDetail);
  if (reason) delete seen.ids?.[String(item.id)];
  return { accepted: !reason, reason };
}

export function acceptVintedResult(item, state, previousSeenSet) {
  const reason = feedbackSuppressionReason(state, 'vinted', item);
  if (reason) {
    const id = String(item.id || item.url);
    previousSeenSet.delete(id);
    encounteredVintedSuppressedIds.add(id);
  }
  return { accepted: !reason, reason, isNew: !reason && !previousSeenSet.has(String(item.id || item.url)) };
}

export function consumeEncounteredVintedSuppressedIds() {
  const ids = [...encounteredVintedSuppressedIds];
  encounteredVintedSuppressedIds.clear();
  return ids;
}
