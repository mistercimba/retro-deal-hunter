import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { atomicWriteJson } from "./atomic-write.mjs";
import { getListingReview, normalizeFeedbackState, upsertListingReview } from "./feedback-state.mjs";
import {
  buildPresentedMaterialBaseline,
  hasUsableMaterialBaseline,
  REVIEW_GATE_SUPPORTED_SOURCES
} from "./reviewed-listing-gate.mjs";

export const DEFAULT_FEEDBACK_PATH = fileURLToPath(new URL("../config/feedback.json", import.meta.url));

export async function readFeedbackState(filePath = DEFAULT_FEEDBACK_PATH) {
  const parsed = JSON.parse(await fs.readFile(filePath, "utf8"));
  return normalizeFeedbackState(parsed);
}

export async function writeFeedbackState(filePath, state) {
  const normalized = normalizeFeedbackState(state);
  await atomicWriteJson(filePath, normalized);
  return normalized;
}

export async function recordListingReview(filePath, review, { clock = () => new Date() } = {}) {
  const reviewedAt = review?.reviewedAt ?? clock().toISOString();
  const source = String(review?.source ?? "").trim().toLowerCase();
  const listingId = String(review?.listingId ?? "").trim();
  const baseline = review?.baseline ?? review?.lastReviewedSnapshot ?? review?.materialState;
  if (
    REVIEW_GATE_SUPPORTED_SOURCES.includes(source) &&
    !hasUsableMaterialBaseline(baseline, { source, listingId })
  ) {
    throw new TypeError("Vinted/OLX listing review requires a usable material baseline");
  }
  const current = await readFeedbackState(filePath);
  const next = upsertListingReview(current, { ...review, reviewedAt });
  await writeFeedbackState(filePath, next);
  return next;
}


export async function recordPresentedMaterialState(
  filePath,
  input,
  { surface = "current", presentedAt = null, clock = () => new Date() } = {}
) {
  const current = await readFeedbackState(filePath);
  const review = getListingReview(current, input?.source, input?.listingId ?? input?.id);
  if (!review) throw new TypeError("presented material state requires an existing listing review");

  const { baseline, deltas } = buildPresentedMaterialBaseline(review, input, { surface });
  if (!baseline || !deltas.length) {
    throw new TypeError("presented material state requires a material delta against the durable comparison baseline");
  }

  const nextReview = {
    ...review,
    lastPresented: {
      presentedAt: presentedAt ?? clock().toISOString(),
      baseline
    }
  };
  const next = upsertListingReview(current, nextReview);
  await writeFeedbackState(filePath, next);
  return next;
}