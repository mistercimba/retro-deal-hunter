import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { compareFeedbackMigration, inspectFeedbackMigration, MAX_FEEDBACK_BYTES, runFeedbackPreflight } from "./retro-hub-feedback-preflight.mjs";
import { isIgnoredSeller, isSearchDisabledByAcquiredTarget, normalizeFeedbackState, shouldSuppressListing } from "./feedback-state.mjs";

function fixture() {
  return {
    version: 1,
    listings: {
      "vinted:fixture-ignore": { source: "vinted", listingId: "fixture-ignore", status: "ignored", notes: "private-note-sentinel" },
      "olx:fixture-watch": { source: "olx", listingId: "fixture-watch", status: "watch" },
    },
    sellers: { "olx:fixture seller": { source: "olx", identifier: "Fixture Seller", status: "ignoredSeller" } },
    wantedTargets: [{ id: "fixture-target", name: "Fictional Game", state: "acquired", searchNames: { olx: ["Fictional Search"] } }],
    reviews: {
      "vinted:fixture-ignore": { source: "vinted", listingId: "fixture-ignore", decision: "SKIP", reviewedAt: "2026-10-01T10:00:00Z", baseline: { price: 20, identity: { title: "Fictional Game", platform: "PS2", confidence: "high" } }, lastPresented: { presentedAt: "2026-10-02T10:00:00Z", baseline: { price: 15, evidence: ["fixture"] } } },
    },
    futureDomain: { ownerNote: "private-extension-sentinel", sequence: [2, 1], exactPrice: 15 },
  };
}
const json = value => JSON.stringify(value);

test("inventory preserves legacy suppression/watch/seller/target semantics without returning private records", () => {
  const source = fixture(), text = json(source), report = inspectFeedbackMigration(text);
  assert.equal(report.status, "available");
  assert.deepEqual(report.counts, { listings: 2, sellers: 1, wantedTargets: 1, reviews: 1 });
  assert.deepEqual(report.statuses, { ignored: 1, watch: 1 });
  assert.equal(report.reviewsWithLastPresented, 1);
  assert.equal(report.additionalTopLevelFields, 1);
  assert.equal(json(source), text);
  const state = normalizeFeedbackState(source);
  assert.equal(shouldSuppressListing(state, "vinted", "fixture-ignore"), true);
  assert.equal(shouldSuppressListing(state, "olx", "fixture-watch"), false);
  assert.equal(isIgnoredSeller(state, "olx", "Fixture Seller"), true);
  assert.equal(isSearchDisabledByAcquiredTarget(state, "olx", "Fictional Search"), true);
  for (const privateValue of ["private-note-sentinel", "private-extension-sentinel", "fixture-ignore", "Fixture Seller", "Fictional Game", "futureDomain"]) assert.equal(json(report).includes(privateValue), false);
});

test("comparison permits whitespace and object-key order but retains all JSON values", () => {
  const source = fixture();
  const reorder = value => Array.isArray(value) ? value.map(reorder) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).reverse().map(key => [key, reorder(value[key])])) : value;
  const report = compareFeedbackMigration(json(source), JSON.stringify(reorder(source), null, 2));
  assert.equal(report.equivalent, true);
  assert.notEqual(report.source.byteSha256, report.candidate.byteSha256);
});

test("loss of reviews, lastPresented, statuses, seller/target state or unknown data blocks parity", () => {
  for (const mutate of [
    state => { state.reviews = {}; },
    state => { delete state.reviews["vinted:fixture-ignore"].lastPresented; },
    state => { state.reviews["vinted:fixture-ignore"].lastPresented.baseline.price = 14; },
    state => { state.listings["vinted:fixture-ignore"].status = "watch"; },
    state => { state.sellers = {}; },
    state => { state.wantedTargets[0].state = "active"; },
    state => { delete state.futureDomain; },
    state => { state.futureDomain.sequence.reverse(); },
  ]) {
    const candidate = fixture(); mutate(candidate);
    assert.equal(compareFeedbackMigration(json(fixture()), json(candidate)).equivalent, false);
  }
});

test("missing/truncated/invalid payload is unavailable, never an empty state", () => {
  for (const value of [undefined, "", "{", "null", "[]", '{"version":1}', '{"version":1,"listings":{},"sellers":{},"wantedTargets":[],"reviews":[]}', json({ ...fixture(), version: 2 })]) {
    assert.equal(inspectFeedbackMigration(value).status, "unavailable");
    const comparison = compareFeedbackMigration(json(fixture()), value);
    assert.equal(comparison.status, "unavailable");
    assert.equal(comparison.equivalent, undefined);
  }
  assert.equal(inspectFeedbackMigration(json({version: 1, listings: {}, sellers: {}, wantedTargets: []})).status, "available");
});

test("existing validator rejects invalid statuses, canonical keys and review timestamps without echoing them", () => {
  for (const mutate of [
    state => { state.listings["vinted:fixture-ignore"].status = "private-invalid-status"; },
    state => { state.listings["private-invalid-key"] = state.listings["vinted:fixture-ignore"]; },
    state => { state.reviews["vinted:fixture-ignore"].reviewedAt = "2026-10-01"; },
    state => { state.reviews["vinted:fixture-ignore"].lastPresented.presentedAt = "2026-02-30T10:00:00Z"; },
  ]) { const state = fixture(); mutate(state); assert.deepEqual(inspectFeedbackMigration(json(state)), {status: "unavailable", reason: "invalid-state"}); }
});

test("byte and nesting limits fail closed", () => {
  assert.equal(inspectFeedbackMigration(" ".repeat(MAX_FEEDBACK_BYTES + 1)).reason, "too-large");
  const state = fixture(); let nested = state.futureDomain;
  for (let i = 0; i < 40; i++) { nested.more = {}; nested = nested.more; }
  assert.equal(inspectFeedbackMigration(json(state)).reason, "limits");
});

test("duplicate/escaped duplicate keys and unrepresentable numbers cannot silently pass parity", () => {
  const source = fixture(); delete source.futureDomain;
  for (const suffix of [',"version":1', ',"futureDomain":{"same":1,"s\\u0061me":2}', ',"futureDomain":{"number":1e999}', ',"futureDomain":{"number":9007199254740993}']) {
    const text = json(source).slice(0, -1) + suffix + "}";
    assert.deepEqual(inspectFeedbackMigration(text), {status: "unavailable", reason: "invalid-state"});
  }
  const safe = json(source).slice(0, -1) + ',"futureDomain":{"number":1000,"text":"{not,a,key}"}}';
  assert.equal(inspectFeedbackMigration(safe).status, "available");
  const text = json(fixture()).slice(0, -1) + ',"__proto__":{"private":"kept"}}';
  const changed = text.replace('"private":"kept"', '"private":"changed"');
  assert.equal(inspectFeedbackMigration(text).status, "available");
  assert.equal(compareFeedbackMigration(text, changed).equivalent, false);
  assert.equal({}.private, undefined);
});

test("explicit file reads never write; missing/oversized/invalid UTF-8 files return sanitized failures", async () => {
  const directory = await mkdtemp(join(tmpdir(), "feedback-preflight-"));
  try {
    const source = join(directory, "source.json"), candidate = join(directory, "candidate.json");
    const text = json(fixture());
    await writeFile(source, text); await writeFile(candidate, text);
    assert.equal((await runFeedbackPreflight([source, candidate])).equivalent, true);
    assert.equal(await readFile(source, "utf8"), text);
    assert.equal(await readFile(candidate, "utf8"), text);
    assert.deepEqual(await runFeedbackPreflight([join(directory, "private-missing-path")]), {status: "unavailable", reason: "read-failed"});
    await writeFile(candidate, " ".repeat(MAX_FEEDBACK_BYTES + 1));
    assert.equal((await runFeedbackPreflight([candidate])).reason, "too-large");
    await writeFile(candidate, Buffer.from([0xff]));
    assert.equal((await runFeedbackPreflight([candidate])).reason, "read-failed");
    assert.deepEqual(await runFeedbackPreflight([]), {status: "unavailable", reason: "usage"});
  } finally { await rm(directory, {recursive: true, force: true}); }
});
