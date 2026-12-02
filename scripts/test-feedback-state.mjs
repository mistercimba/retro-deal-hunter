import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  LISTING_FEEDBACK_STATUSES,
  getListingReview,
  LISTING_REVIEW_DECISIONS,
  upsertListingReview,
  getListingFeedback,
  getWantedTarget,
  isIgnoredSeller,
  isSearchDisabledByAcquiredTarget,
  isWantedTargetActive,
  listingFeedbackKey,
  normalizeFeedbackState,
  sellerFeedbackKey,
  shouldSuppressListing
} from "./feedback-state.mjs";

assert.equal(listingFeedbackKey(" VINTED ", 9301681419), "vinted:9301681419");
assert.equal(listingFeedbackKey("OLX", "abc-123"), "olx:abc-123");

for (const status of LISTING_FEEDBACK_STATUSES) {
  assert.doesNotThrow(() => normalizeFeedbackState({
    version: 1,
    listings: { [`olx:${status}`]: { source: "olx", listingId: status, status } },
    sellers: {},
    wantedTargets: []
  }));
}
assert.throws(() => normalizeFeedbackState({
  version: 1,
  listings: { "olx:bad": { source: "olx", listingId: "bad", status: "maybe" } },
  sellers: {},
  wantedTargets: []
}), /invalid status/);

const persisted = JSON.parse(await readFile(new URL("../config/feedback.json", import.meta.url), "utf8"));
const migrated = normalizeFeedbackState(persisted);
assert.equal(getListingFeedback(migrated, "Vinted", "9301681419")?.status, "acquired");
assert.equal(shouldSuppressListing(migrated, "vinted", "9301681419"), true);

for (const status of ["ignored", "rejected", "sold", "notInterested"]) {
  const state = normalizeFeedbackState({
    version: 1,
    listings: { [`olx:${status}`]: { source: "olx", listingId: status, status } },
    sellers: {},
    wantedTargets: []
  });
  assert.equal(shouldSuppressListing(state, "olx", status), true);
}
const watch = normalizeFeedbackState({
  version: 1,
  listings: { "olx:watch": { source: "olx", listingId: "watch", status: "watch" } },
  sellers: {},
  wantedTargets: []
});
assert.equal(shouldSuppressListing(watch, "olx", "watch"), false);
assert.equal(shouldSuppressListing(watch, "olx", "absent"), false);

const sellerKey = sellerFeedbackKey("VINTED", " Retro Seller ");
const state = normalizeFeedbackState({
  version: 1,
  listings: { "vinted:watched": { source: "vinted", listingId: "watched", status: "watch" } },
  sellers: { [sellerKey]: { source: "vinted", name: "Retro Seller", status: "ignoredSeller" } },
  wantedTargets: [
    { id: "zelda-tp-gc", name: "Twilight Princess GameCube" },
    { id: "silent-hill-2", name: "Silent Hill 2", state: "acquired" }
  ],
  auditMetadata: { owner: "collector" }
});
assert.equal(isIgnoredSeller(state, "vinted", "retro seller"), true);
assert.equal(shouldSuppressListing(state, "vinted", "watched"), false);
assert.equal(getWantedTarget(state, "ZELDA-TP-GC")?.state, "active");
assert.equal(getWantedTarget(state, "twilight princess gamecube")?.id, "zelda-tp-gc");
assert.equal(isWantedTargetActive(state, "silent-hill-2"), false);
assert.deepEqual(state.auditMetadata, { owner: "collector" });

const mapped = normalizeFeedbackState({
  version: 1, listings: {}, sellers: {}, wantedTargets: [
    { id: "dedicated", name: "Dedicated", state: "acquired", searchNames: { VINTED: ["Dedicated query"], olx: ["Dedicated OLX"] } },
    { id: "active", name: "Active", state: "active", searchNames: { vinted: ["Active query"] } },
    { id: "broad", name: "Broad target", state: "acquired" }
  ]
});
assert.equal(isSearchDisabledByAcquiredTarget(mapped, "vinted", "Dedicated query"), true);
assert.equal(isSearchDisabledByAcquiredTarget(mapped, "vinted", "Active query"), false);
assert.equal(isSearchDisabledByAcquiredTarget(mapped, "vinted", "Zelda GameCube"), false);
assert.throws(() => normalizeFeedbackState({ version: 1, listings: {}, sellers: {}, wantedTargets: [
  { id: "bad", name: "Bad", searchNames: { vinted: "not-an-array" } }
] }), /must be an array/);

const withHistory = normalizeFeedbackState({
  version: 1,
  listings: {
    "olx:history": {
      source: "olx",
      listingId: "history",
      status: "acquired",
      acquisition: { receipt: "kept", customHistory: { delivery: "complete" } }
    }
  },
  sellers: {},
  wantedTargets: []
});
assert.deepEqual(withHistory.listings["olx:history"].acquisition.customHistory, { delivery: "complete" });

for (const [source, id, status] of [
  ["vinted", "9725048680", "sold"],
  ["vinted", "9723438398", "notInterested"],
  ["olx", "IDIdlhr", "notInterested"]
]) {
  assert.equal(getListingFeedback(migrated, source, id)?.status, status);
  assert.equal(shouldSuppressListing(migrated, source, id), true);
}

console.log("feedback state tests passed");

const reviewState = normalizeFeedbackState({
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
      baseline: { price: { amount: 10, currency: "EUR" } },
      customAudit: { source: "issue-329" }
    }
  }
});
assert.deepEqual(getListingReview(reviewState, "vinted", "10018643770")?.customAudit, { source: "issue-329" });
assert.deepEqual(reviewState.reviews["vinted:10018643770"].baseline, { price: { amount: 10, currency: "EUR" } });
for (const decision of LISTING_REVIEW_DECISIONS) {
  assert.doesNotThrow(() => normalizeFeedbackState({
    version: 1, listings: {}, sellers: {}, wantedTargets: [],
    reviews: { "olx:r": { source: "olx", listingId: "r", decision, reviewedAt: "2026-09-18T12:00:00.000Z" } }
  }));
}
const upserted = upsertListingReview(
  normalizeFeedbackState({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }),
  { source: "olx", listingId: "durable", decision: "WATCH", reviewedAt: "2026-09-18T12:00:00.000Z" }
);
assert.equal(getListingReview(upserted, "olx", "durable")?.decision, "WATCH");
assert.equal(upserted.listings["olx:durable"], undefined);
assert.equal(shouldSuppressListing(upserted, "olx", "durable"), false);

console.log("review metadata tests passed");

for (const reviewedAt of [
  "2026-09-18",
  "2026-09-18T12:00:00",
  "not-a-time",
  "2026-02-30T12:00:00Z"
]) {
  assert.throws(() => normalizeFeedbackState({
    version: 1,
    listings: {},
    sellers: {},
    wantedTargets: [],
    reviews: { "olx:bad-time": { source: "olx", listingId: "bad-time", decision: "SKIP", reviewedAt } }
  }), /reviewedAt/);
}

const offsetTimestamp = normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "olx:offset": {
      source: "olx",
      listingId: "offset",
      decision: "WATCH",
      reviewedAt: "2026-09-18T13:00:00+01:00"
    }
  }
});
assert.equal(offsetTimestamp.reviews["olx:offset"].reviewedAt, "2026-09-18T12:00:00.000Z");

const deliveryTimestampState = normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "olx:delivery": {
      source: "olx",
      listingId: "delivery",
      decision: "WATCH",
      reviewedAt: "2026-09-18T12:00:00Z",
      baseline: { price: { amount: 10, currency: "EUR" } },
      lastPresented: {
        presentedAt: "2026-09-18T14:00:00+01:00",
        baseline: { price: { amount: 4, currency: "EUR" } }
      }
    }
  }
});
assert.equal(deliveryTimestampState.reviews["olx:delivery"].lastPresented.presentedAt, "2026-09-18T13:00:00.000Z");
assert.equal(deliveryTimestampState.reviews["olx:delivery"].decision, "WATCH");
assert.equal(deliveryTimestampState.reviews["olx:delivery"].baseline.price.amount, 10);
assert.throws(() => normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "olx:bad-delivery-time": {
      source: "olx",
      listingId: "bad-delivery-time",
      decision: "SKIP",
      reviewedAt: "2026-09-18T12:00:00Z",
      lastPresented: {
        presentedAt: "2026-09-18T13:00:00",
        baseline: { price: { amount: 4, currency: "EUR" } }
      }
    }
  }
}), /lastPresented\.presentedAt/);


// Regression: a presentation-only entry must not masquerade as a human review.
// Recording an alert without a decision/reviewedAt must never break both search pipelines.
assert.throws(() => normalizeFeedbackState({
  version: 1,
  listings: {},
  sellers: {},
  wantedTargets: [],
  reviews: {
    "olx:presentation-only": {
      source: "olx",
      listingId: "presentation-only",
      lastPresented: {
        presentedAt: "2026-10-18T07:07:52.000Z",
        baseline: { price: { amount: 30, currency: "EUR" } }
      }
    }
  }
}), /review olx:presentation-only has invalid decision: undefined/);

console.log("review timestamp validation tests passed");
