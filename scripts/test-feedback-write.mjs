import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { recordListingReview, recordPresentedMaterialState, readFeedbackState, writeFeedbackState } from "./feedback-write.mjs";
import { reviewedListingGate } from "./reviewed-listing-gate.mjs";

const directory = await mkdtemp(path.join("/tmp", "feedback-write-"));
const filePath = path.join(directory, "feedback.json");
try {
  await writeFeedbackState(filePath, {
    version: 1,
    listings: {},
    sellers: {},
    wantedTargets: [],
    auditMetadata: { owner: "collector" },
    reviews: {
      "vinted:existing": { source: "vinted", listingId: "existing", decision: "WATCH", reviewedAt: "2026-09-18T12:00:00.000Z", reason: "kept" }
    }
  });
  await assert.rejects(() => recordListingReview(
    filePath,
    { source: "vinted", listingId: "new", decision: "SKIP", reason: "explicit" },
    { clock: () => new Date("2026-09-18T12:34:56.000Z") }
  ), /usable material baseline/);

  const afterRejectedReview = await readFeedbackState(filePath);
  assert.deepEqual(afterRejectedReview.auditMetadata, { owner: "collector" });
  assert.equal(afterRejectedReview.reviews["vinted:existing"].decision, "WATCH");
  assert.equal(afterRejectedReview.reviews["vinted:new"], undefined);

  await assert.rejects(() => recordListingReview(filePath, {
    source: "olx",
    listingId: "recommendation-missing-confidence",
    decision: "WATCH",
    baseline: { recommendation: { value: "watch" } }
  }), /usable material baseline/);

  await assert.rejects(() => recordListingReview(filePath, {
    source: "olx",
    listingId: "recommendation-limited",
    decision: "WATCH",
    baseline: { recommendation: { value: "watch", confidence: "limited" } }
  }), /usable material baseline/);

  await recordListingReview(filePath, {
    source: "olx",
    listingId: "recommendation-medium",
    decision: "WATCH",
    baseline: { recommendation: { value: "watch", confidence: "medium" } }
  });
  await recordListingReview(filePath, {
    source: "olx",
    listingId: "recommendation-high",
    decision: "WATCH",
    baseline: { recommendation: { value: "watch", confidence: "high" } }
  });
  await recordListingReview(filePath, {
    source: "olx",
    listingId: "price-plus-low-recommendation",
    decision: "WATCH",
    baseline: {
      price: { amount: 20, currency: "EUR" },
      recommendation: { value: "watch", confidence: "limited" }
    }
  });

  await recordListingReview(filePath, {
    source: "vinted",
    listingId: "price-only",
    decision: "WATCH",
    reason: "explicit-price",
    baseline: { price: { amount: 12, currency: "EUR" } }
  }, { clock: () => new Date("2026-09-18T12:34:56.000Z") });

  const loaded = await readFeedbackState(filePath);
  assert.equal(loaded.reviews["vinted:price-only"].decision, "WATCH");
  assert.equal(loaded.reviews["vinted:price-only"].reviewedAt, "2026-09-18T12:34:56.000Z");
  assert.equal(loaded.reviews["vinted:price-only"].baseline.price.amount, 12);
  assert.equal(loaded.reviews["olx:recommendation-medium"].baseline.recommendation.confidence, "medium");
  assert.equal(loaded.reviews["olx:recommendation-high"].baseline.recommendation.confidence, "high");
  assert.equal(loaded.reviews["olx:price-plus-low-recommendation"].baseline.price.amount, 20);
  assert.equal(loaded.reviews["olx:price-plus-low-recommendation"].baseline.recommendation.confidence, "limited");
  const raw = JSON.parse(await readFile(filePath, "utf8"));
  assert.equal(raw.reviews["vinted:existing"].reason, "kept");
  assert.equal(raw.reviews["vinted:price-only"].reason, "explicit-price");

  await recordListingReview(filePath, {
    source: "vinted",
    listingId: "priced",
    decision: "SKIP",
    reviewedAt: "2026-09-18T12:00:00Z",
    baseline: { price: { amount: 10, currency: "EUR" } }
  });
  await recordPresentedMaterialState(filePath, {
    source: "vinted",
    listingId: "priced",
    price: 4,
    currency: "EUR",
    evaluationConfidence: "high"
  }, {
    presentedAt: "2026-09-18T14:00:00+01:00"
  });
  const afterDelivery = await readFeedbackState(filePath);
  const durableReview = afterDelivery.reviews["vinted:priced"];
  assert.equal(durableReview.decision, "SKIP");
  assert.equal(durableReview.reviewedAt, "2026-09-18T12:00:00.000Z");
  assert.equal(durableReview.baseline.price.amount, 10);
  assert.equal(durableReview.lastPresented.presentedAt, "2026-09-18T13:00:00.000Z");
  assert.equal(durableReview.lastPresented.baseline.price.amount, 4);
  assert.equal(reviewedListingGate(afterDelivery, {
    source: "vinted",
    listingId: "priced",
    price: 4,
    currency: "EUR",
    evaluationConfidence: "high"
  }, { surface: "current" }).decision, "suppress");
  await assert.rejects(() => recordPresentedMaterialState(filePath, {
    source: "vinted",
    listingId: "priced",
    price: 4,
    currency: "EUR",
    evaluationConfidence: "high"
  }), /material delta/);
} finally {
  await rm(directory, { recursive: true, force: true });
}

console.log("feedback write tests passed");
