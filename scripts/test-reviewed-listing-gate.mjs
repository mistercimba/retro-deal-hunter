import assert from "node:assert/strict";
import { applyReviewedListingGate, buildPresentedMaterialBaseline, buildReviewObservation, compareReviewedListing, reviewedListingGate } from "./reviewed-listing-gate.mjs";
import { normalizeFeedbackState } from "./feedback-state.mjs";

const state = normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "vinted:10018643770": {
      source: "vinted",
      listingId: "10018643770",
      decision: "SKIP",
      reviewedAt: "2026-09-18T12:00:00.000Z",
      baseline: {
        price: { amount: 10, currency: "EUR" },
        condition: { value: "partial", confidence: "high" },
        identity: { title: "Driver 2 + Final Fantasy VIII", platform: "PS1", confidence: "high" },
        bundle: {
          isBundle: true,
          completeness: "partial",
          fingerprint: "driver-2:missing-disc-1|final-fantasy-viii:one-disc-wrong-back-cover",
          confidence: "high"
        }
      }
    }
  }
});

const fresh = { source: "vinted", listingId: "10018643770", title: "Driver 2 + Final Fantasy VIII", price: 10, currency: "EUR", isBundle: true, evaluationConfidence: "high" };
assert.equal(reviewedListingGate(state, fresh, { surface: "fresh" }).decision, "suppress");
assert.equal(reviewedListingGate(state, { ...fresh, condition: undefined, components: undefined }, { surface: "fresh" }).decision, "suppress");
assert.equal(reviewedListingGate(state, { ...fresh, condition: "complete", components: ["driver-2:complete", "final-fantasy-viii:complete"], evaluationConfidence: "limited" }, { surface: "fresh" }).decision, "suppress");
assert.equal(reviewedListingGate(state, { ...fresh, condition: { value: "complete", confidence: "high" }, evaluationConfidence: "limited" }, { surface: "fresh" }).decision, "suppress");
assert.equal(reviewedListingGate(state, { ...fresh, identity: { title: "Different Bundle", platform: "PS1", confidence: "high" }, evaluationConfidence: "limited" }, { surface: "fresh" }).decision, "suppress");
assert.equal(reviewedListingGate(state, {
  ...fresh,
  bundle: { isBundle: true, components: ["driver-2:complete", "final-fantasy-viii:complete"], confidence: "high" },
  evaluationConfidence: "limited"
}, { surface: "fresh" }).deltas.some((delta) => delta.type === "BUNDLE_CHANGE"), false);

const storedFingerprintState = normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "vinted:10018643770": {
      source: "vinted",
      listingId: "10018643770",
      decision: "SKIP",
      reviewedAt: "2026-09-18T16:37:35.000Z",
      baseline: {
        price: { amount: 10, currency: "EUR" },
        bundle: {
          isBundle: true,
          completeness: "partial",
          fingerprint: "driver-2:missing-disc-1|final-fantasy-viii:one-disc-wrong-back-cover",
          confidence: "high"
        }
      }
    }
  }
});
const representationOnly = reviewedListingGate(storedFingerprintState, {
  source: "vinted",
  listingId: "10018643770",
  price: 10,
  currency: "EUR",
  bundle: {
    isBundle: true,
    completeness: "partial",
    components: ["driver-2:missing-disc-1", "final-fantasy-viii:one-disc-wrong-back-cover"],
    confidence: "high"
  },
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(representationOnly.decision, "suppress");
assert.equal(representationOnly.deltas.some((delta) => delta.type === "BUNDLE_CHANGE"), false);

const priceDrop = reviewedListingGate(state, { ...fresh, price: 4, evaluationConfidence: "high" }, { surface: "current" });
assert.equal(priceDrop.decision, "emit");
assert.equal(priceDrop.deltas.some((delta) => delta.type === "PRICE_DROP"), true);

const price4Presented = buildPresentedMaterialBaseline(state.reviews["vinted:10018643770"], { ...fresh, price: 4, evaluationConfidence: "high" }, { surface: "current" });
assert.equal(price4Presented.deltas.some((delta) => delta.type === "PRICE_DROP"), true);
const price4State = normalizeFeedbackState({
  ...state,
  reviews: {
    ...state.reviews,
    "vinted:10018643770": {
      ...state.reviews["vinted:10018643770"],
      lastPresented: {
        presentedAt: "2026-09-18T13:00:00.000Z",
        baseline: price4Presented.baseline
      }
    }
  }
});
const repeatedPrice4 = reviewedListingGate(price4State, { ...fresh, price: 4, evaluationConfidence: "high" }, { surface: "current" });
assert.equal(repeatedPrice4.decision, "suppress");
assert.equal(repeatedPrice4.deltas.some((delta) => delta.type === "PRICE_DROP"), false);

const price2Input = {
  ...fresh,
  price: 2,
  evaluationConfidence: "high",
  marketplaceEvent: {
    type: "PRICE_DROP",
    previousPrice: 4,
    currentPrice: 2,
    dropAmount: 2,
    dropPercent: 50
  }
};
const price2 = reviewedListingGate(price4State, price2Input, { surface: "current" });
assert.equal(price2.decision, "emit");
assert.equal(price2.deltas.some((delta) => delta.type === "PRICE_DROP"), true);
const price2Presented = buildPresentedMaterialBaseline(price4State.reviews["vinted:10018643770"], price2Input, { surface: "current" });
const price2State = normalizeFeedbackState({
  ...price4State,
  reviews: {
    ...price4State.reviews,
    "vinted:10018643770": {
      ...price4State.reviews["vinted:10018643770"],
      lastPresented: {
        presentedAt: "2026-09-18T14:00:00.000Z",
        baseline: price2Presented.baseline
      }
    }
  }
});
assert.equal(reviewedListingGate(price2State, price2Input, { surface: "current" }).decision, "suppress");

const conditionImproved = reviewedListingGate(state, { ...fresh, condition: "complete", conditionConfidence: "high", evaluationConfidence: "high" }, { surface: "current" });
assert.equal(conditionImproved.decision, "emit");
assert.equal(conditionImproved.deltas.some((delta) => delta.type === "CONDITION_CHANGE"), true);

const mediumCurrent = reviewedListingGate(state, {
  ...fresh,
  condition: { value: "complete", confidence: "medium" },
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(mediumCurrent.decision, "suppress");
assert.equal(mediumCurrent.deltas.some((delta) => delta.type === "CONDITION_CHANGE"), false);

const mediumIdentityCurrent = reviewedListingGate(state, {
  ...fresh,
  identity: { title: "Different Bundle", platform: "PS1", confidence: "medium" },
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(mediumIdentityCurrent.decision, "suppress");
assert.equal(mediumIdentityCurrent.deltas.some((delta) => delta.type === "IDENTITY_CHANGE"), false);

const rawTitleEdit = reviewedListingGate(state, {
  ...fresh,
  title: "PS1 Bundle Driver 2 / FFVIII",
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(rawTitleEdit.decision, "suppress");
assert.equal(rawTitleEdit.deltas.some((delta) => delta.type === "IDENTITY_CHANGE"), false);

const canonicalIdentityCorrection = reviewedListingGate(state, {
  ...fresh,
  identifiedTitle: "Driver 2 + Final Fantasy IX",
  identityConfidence: "high",
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(canonicalIdentityCorrection.decision, "emit");
assert.equal(canonicalIdentityCorrection.deltas.some((delta) => delta.type === "IDENTITY_CHANGE"), true);

const fingerprintChanged = reviewedListingGate(state, {
  ...fresh,
  bundleFingerprint: "driver-2:complete|final-fantasy-viii:complete",
  bundleConfidence: "high",
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(fingerprintChanged.decision, "emit");
assert.equal(fingerprintChanged.deltas.some((delta) => delta.type === "BUNDLE_CHANGE"), true);

const completenessChanged = reviewedListingGate(state, {
  ...fresh,
  bundleCompleteness: "complete",
  bundleConfidence: "high",
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(completenessChanged.decision, "emit");
assert.equal(completenessChanged.deltas.some((delta) => delta.type === "BUNDLE_CHANGE"), true);

const orderedComponentsState = normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "olx:ordered": {
      source: "olx",
      listingId: "ordered",
      decision: "SKIP",
      reviewedAt: "2026-09-18T12:00:00.000Z",
      baseline: { bundle: { isBundle: true, components: ["driver-2", "final-fantasy-viii"], confidence: "high" } }
    }
  }
});
assert.equal(reviewedListingGate(orderedComponentsState, {
  source: "olx",
  listingId: "ordered",
  bundle: { isBundle: true, components: ["final-fantasy-viii", "driver-2"], confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" }).decision, "suppress");

const componentSetChanged = reviewedListingGate(orderedComponentsState, {
  source: "olx",
  listingId: "ordered",
  bundle: { isBundle: true, components: ["driver-2", "resident-evil-2"], confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(componentSetChanged.decision, "emit");
assert.equal(componentSetChanged.deltas.some((delta) => delta.type === "BUNDLE_CHANGE"), true);

const componentPresented = buildPresentedMaterialBaseline(orderedComponentsState.reviews["olx:ordered"], {
  source: "olx",
  listingId: "ordered",
  bundle: { isBundle: true, components: ["driver-2", "resident-evil-2"], confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" });
const componentDeliveredState = normalizeFeedbackState({
  ...orderedComponentsState,
  reviews: {
    ...orderedComponentsState.reviews,
    "olx:ordered": {
      ...orderedComponentsState.reviews["olx:ordered"],
      lastPresented: {
        presentedAt: "2026-09-18T13:30:00.000Z",
        baseline: componentPresented.baseline
      }
    }
  }
});
assert.equal(reviewedListingGate(componentDeliveredState, {
  source: "olx",
  listingId: "ordered",
  bundle: { isBundle: true, components: ["resident-evil-2", "driver-2"], confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" }).decision, "suppress");
const secondComponentChange = reviewedListingGate(componentDeliveredState, {
  source: "olx",
  listingId: "ordered",
  bundle: { isBundle: true, components: ["driver-2", "resident-evil-3"], confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(secondComponentChange.decision, "emit");
assert.equal(secondComponentChange.deltas.some((delta) => delta.type === "BUNDLE_CHANGE"), true);

const secondComponentPresented = buildPresentedMaterialBaseline(componentDeliveredState.reviews["olx:ordered"], {
  source: "olx",
  listingId: "ordered",
  bundle: { isBundle: true, components: ["driver-2", "resident-evil-3"], confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" });
const componentTwiceDeliveredState = normalizeFeedbackState({
  ...componentDeliveredState,
  reviews: {
    ...componentDeliveredState.reviews,
    "olx:ordered": {
      ...componentDeliveredState.reviews["olx:ordered"],
      lastPresented: {
        presentedAt: "2026-09-18T14:30:00.000Z",
        baseline: secondComponentPresented.baseline
      }
    }
  }
});
assert.equal(reviewedListingGate(componentTwiceDeliveredState, {
  source: "olx",
  listingId: "ordered",
  bundle: { isBundle: true, components: ["resident-evil-3", "driver-2"], confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" }).decision, "suppress");

const preReview = reviewedListingGate(state, {
  ...fresh,
  price: 4,
  bundleFingerprint: "driver-2:complete|final-fantasy-viii:complete",
  observedAt: "2026-09-18T11:59:59.000Z"
}, { surface: "catch-up" });
assert.equal(preReview.decision, "suppress");
assert.equal(preReview.reason, "PRE_REVIEW_HISTORY");

const preLastPresented = reviewedListingGate(price4State, {
  ...fresh,
  price: 2,
  marketplaceEvent: { type: "PRICE_DROP", previousPrice: 4, currentPrice: 2 },
  observedAt: "2026-09-18T12:59:59.000Z"
}, { surface: "catch-up" });
assert.equal(preLastPresented.decision, "suppress");
assert.equal(preLastPresented.reason, "PRE_REVIEW_HISTORY");

const unknownHistoricalTime = reviewedListingGate(state, {
  ...fresh,
  price: 4,
  bundleFingerprint: "driver-2:complete|final-fantasy-viii:complete"
}, { surface: "backfill" });
assert.equal(unknownHistoricalTime.decision, "suppress");
assert.equal(unknownHistoricalTime.reason, "HISTORICAL_TIME_UNKNOWN");

const postReview = reviewedListingGate(state, {
  ...fresh,
  price: 4,
  observedAt: "2026-09-18T12:00:01.000Z"
}, { surface: "catch-up" });
assert.equal(postReview.decision, "emit");
assert.equal(postReview.deltas.some((delta) => delta.type === "PRICE_DROP"), true);

for (const surface of ["current", "fresh", "catch-up", "backfill"]) assert.equal(reviewedListingGate(state, fresh, { surface }).decision, "suppress", surface);
assert.equal(reviewedListingGate(state, { source: "vinted", listingId: "10018643771", price: 10 }, { surface: "fresh" }).decision, "emit");

const watchState = normalizeFeedbackState({ version: 1, listings: { "olx:watch": { source: "olx", listingId: "watch", status: "watch" } }, sellers: {}, wantedTargets: [] });
assert.equal(reviewedListingGate(watchState, { source: "olx", listingId: "watch", price: 10 }, { surface: "fresh" }).decision, "emit");
assert.deepEqual(applyReviewedListingGate([{ source: "olx", listingId: "watch", price: 10 }, { source: "olx", listingId: "new", price: 10 }], watchState, { surface: "fresh" }).map((item) => item.listingId), ["watch", "new"]);

const legacyBaselineLessState = normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "vinted:legacy-no-baseline": {
      source: "vinted",
      listingId: "legacy-no-baseline",
      decision: "SKIP",
      reviewedAt: "2026-09-18T12:00:00Z"
    }
  }
});
const legacyBaselineLess = reviewedListingGate(legacyBaselineLessState, {
  source: "vinted",
  listingId: "legacy-no-baseline",
  price: 4,
  currency: "EUR",
  evaluationConfidence: "high"
}, { surface: "current" });
assert.equal(legacyBaselineLess.decision, "emit");
assert.equal(legacyBaselineLess.reason, "REVIEW_BASELINE_MISSING");
const legacyHistoricalBaselineLess = reviewedListingGate(legacyBaselineLessState, {
  source: "vinted",
  listingId: "legacy-no-baseline",
  price: 4,
  currency: "EUR",
  observedAt: "2026-09-18T11:00:00Z",
  evaluationConfidence: "high"
}, { surface: "catch-up" });
assert.equal(legacyHistoricalBaselineLess.decision, "emit");
assert.equal(legacyHistoricalBaselineLess.reason, "REVIEW_BASELINE_MISSING");

assert.deepEqual(buildReviewObservation(fresh, { surface: "fresh" }).condition, null);
assert.deepEqual(compareReviewedListing(state.reviews["vinted:10018643770"], fresh, { surface: "fresh" }), []);

const recommendationState = normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "olx:recommendation": {
      source: "olx",
      listingId: "recommendation",
      decision: "WATCH",
      reviewedAt: "2026-09-18T12:00:00.000Z",
      baseline: {
        recommendation: { value: "watch", confidence: "high" }
      }
    }
  }
});
const strongUpgradeInput = {
  source: "olx",
  listingId: "recommendation",
  recommendation: { value: "🔥 Strong Deal", confidence: "high" },
  evaluationConfidence: "high"
};
const strongUpgrade = reviewedListingGate(recommendationState, strongUpgradeInput, { surface: "current" });
assert.equal(strongUpgrade.decision, "emit");
assert.equal(strongUpgrade.reason, "MATERIAL_DELTA");
assert.equal(strongUpgrade.deltas.some((delta) => delta.type === "RECOMMENDATION_UPGRADE"), true);

const strongPresented = buildPresentedMaterialBaseline(
  recommendationState.reviews["olx:recommendation"],
  strongUpgradeInput,
  { surface: "current" }
);
const strongDeliveredState = normalizeFeedbackState({
  ...recommendationState,
  reviews: {
    ...recommendationState.reviews,
    "olx:recommendation": {
      ...recommendationState.reviews["olx:recommendation"],
      lastPresented: {
        presentedAt: "2026-09-18T13:00:00.000Z",
        baseline: strongPresented.baseline
      }
    }
  }
});
assert.equal(reviewedListingGate(strongDeliveredState, strongUpgradeInput, { surface: "current" }).decision, "suppress");
const blastUpgradeInput = {
  source: "olx",
  listingId: "recommendation",
  dealScore: { class: "🔥 GRANDA BLAST" },
  recommendationConfidence: "high",
  evaluationConfidence: "high"
};
const blastUpgrade = reviewedListingGate(strongDeliveredState, blastUpgradeInput, { surface: "current" });
assert.equal(blastUpgrade.decision, "emit");
assert.equal(blastUpgrade.deltas.some((delta) => delta.type === "RECOMMENDATION_UPGRADE"), true);

const blastPresented = buildPresentedMaterialBaseline(
  strongDeliveredState.reviews["olx:recommendation"],
  blastUpgradeInput,
  { surface: "current" }
);
const blastDeliveredState = normalizeFeedbackState({
  ...strongDeliveredState,
  reviews: {
    ...strongDeliveredState.reviews,
    "olx:recommendation": {
      ...strongDeliveredState.reviews["olx:recommendation"],
      lastPresented: {
        presentedAt: "2026-09-18T14:00:00.000Z",
        baseline: blastPresented.baseline
      }
    }
  }
});
assert.equal(reviewedListingGate(blastDeliveredState, blastUpgradeInput, { surface: "current" }).decision, "suppress");

assert.equal(reviewedListingGate(recommendationState, {
  source: "olx",
  listingId: "recommendation",
  recommendation: { value: "strong", confidence: "medium" },
  evaluationConfidence: "high"
}, { surface: "current" }).decision, "suppress");
assert.equal(reviewedListingGate(recommendationState, {
  source: "olx",
  listingId: "recommendation",
  recommendation: { value: "strong", confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "fresh" }).decision, "suppress");
assert.equal(reviewedListingGate(normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "olx:pass": {
      source: "olx",
      listingId: "pass",
      decision: "SKIP",
      reviewedAt: "2026-09-18T12:00:00.000Z",
      baseline: { recommendation: { value: "pass", confidence: "high" } }
    }
  }
}), {
  source: "olx",
  listingId: "pass",
  recommendation: { value: "strong", confidence: "high" },
  evaluationConfidence: "high"
}, { surface: "current" }).decision, "suppress");

assert.equal(reviewedListingGate(state, {
  source: "cex",
  listingId: "box-123",
  price: 10
}, { surface: "current" }).reason, "UNSUPPORTED_REVIEW_IDENTITY");

console.log("reviewed listing gate tests passed");
