export const VINTED_REVIEW_VERSION = 1;

function storedVersion(payload) {
  const value = Number(payload?.meta?.reviewVersion);
  return Number.isInteger(value) && value > 0 ? value : null;
}

export function needsVintedReviewRefresh(queuePayload, reviewPayload, currentVersion = VINTED_REVIEW_VERSION) {
  const versions = [storedVersion(queuePayload), storedVersion(reviewPayload)].filter((value) => value !== null);
  return versions.some((value) => value !== currentVersion);
}

export function mergeReviewRefreshInput(allCandidates, currentCandidates) {
  const merged = new Map();
  for (const group of [allCandidates, currentCandidates]) {
    for (const item of Array.isArray(group) ? group : []) {
      if (item?.id) merged.set(String(item.id), item);
    }
  }
  return [...merged.values()];
}

export function stampVintedReviewVersion(payload, currentVersion = VINTED_REVIEW_VERSION) {
  return {
    ...(payload ?? {}),
    meta: { ...(payload?.meta ?? {}), reviewVersion: currentVersion }
  };
}
