# Fresh per-run deltas

`data/fresh-listings.json` remains the retained Fresh feed. It keeps the existing retention and `maxItems` behaviour and is the history-oriented surface.

Low-latency consumers use two independent source-owned outputs:

- `data/fresh-delta-vinted.json`
- `data/fresh-delta-olx.json`

A consumer such as Retro Games Hunter should read **both** files. There is intentionally no shared `data/fresh-delta.json`: a shared path would make OLX and Vinted last-writer-wins and could hide one source's new listings before the consumer runs.

## Contract

Each delta is generated only after that source's Fresh producer completed successfully and immediately before the retained feed is committed/pushed. The generator compares the newly written working-tree feed with the previously committed `HEAD:data/fresh-listings.json`, so it can distinguish genuinely new canonical keys from existing listings that were merely re-observed in the current run.

Example Vinted delta:

```json
{
  "version": 1,
  "meta": {"generatedAt":"2026-09-16T13:30:00.000Z","itemCount":2,"sourceCounts":{"olx":0,"vinted":2},"changeCounts":{"new":2,"updated":0},"observedThisRun":3,"changeSemantics":"new-additions-only","retainedFeedVersion":2,"itemProjection":"alert-v1","serialization":"one-item-per-line","producer":"vinted-fresh","provenance":{"workflow":"Vinted Retro Search","runId":"123456789","runAttempt":"1","githubSha":"...","publishBasisSha":"..."}},
  "items": [
    {"key":"vinted:123","source":"vinted","listingId":"123","title":"Example listing","price":25,"currency":"EUR","url":"https://example.test/item/123","changeType":"new"},
    {"key":"vinted:124","source":"vinted","listingId":"124","title":"Another listing","price":30,"currency":"EUR","platform":"PS2","url":"https://example.test/item/124","priority":70,"changeType":"new"}
  ]
}
```

Consumers should fail closed independently per file when JSON parsing fails, the version is unsupported, `meta.itemCount !== items.length`, a key is malformed/duplicated, the producer/source is unexpected, or required metadata is missing. `itemCount: 0` with `items: []` is a valid successful publication for that source and is intentionally distinguishable from a missing or malformed file.

The canonical identity remains `source + listingId` (`source:listingId`). `sourceCounts` counts only delta items, not retained-history items.

### Connector-readable representation

The delta is intentionally a **consumer projection**, not a second copy of the retained feed. Each item keeps only fields useful to the low-latency alert path when present:

- `key`, `source`, `listingId`
- `title`, `price`, `currency`, `platform`, `url`
- `category`, `priority`, `confidence`
- `detailStatus`, `evaluationConfidence`
- `evidenceVersion`, `evidence`, `isBundle`
- `changeType`

Retained-feed-only details such as per-item observation timestamps, local PriceCharting matches/FX values and arbitrary enrichment fields remain in `data/fresh-listings.json` or downstream/deep outputs instead of inflating the connector-facing delta. The source publication timestamp is already carried by `meta.generatedAt`, and version 1 contains new additions only.

The file remains ordinary valid JSON, but is serialized so `meta` occupies one line and **each item occupies one line** (`meta.serialization = "one-item-per-line"`). This is deliberate: connector consumers may read the file in bounded line ranges when a full-file response would exceed connector response limits. A consumer should prefer bounded ranged reads rather than treating response truncation as source failure.

## Source ownership

Vinted Fresh owns only `data/fresh-delta-vinted.json`. OLX Fresh owns only `data/fresh-delta-olx.json`.

Publishing one source never stages, clears or rewrites the other source's delta. Therefore an OLX publish cannot erase the last valid Vinted low-latency surface, and a Vinted publish cannot erase the last valid OLX surface. A successful zero-new run replaces only that source's file with a valid empty delta. A failed/incomplete run writes neither a misleading empty delta nor a partial replacement, preserving the last valid delta for that source.

## Change semantics

Version 1 publishes **new additions only**. A listing observed in the current run is classified as new only when its canonical key did not exist in the previously committed retained feed. Re-observed existing listings are therefore safely excluded from the delta even when `observedThisRun > addedThisRun`.

The current Fresh pipeline does not provide a trustworthy material-update signal, so version 1 does **not** claim that a price/title/detail change on an existing key is an `updated` event. `changeCounts.updated` remains `0`. A future update delta should only be added when the producer provides a reliable material-change signal.

The generator cross-checks its canonical-key classification against retained-feed metadata: the current observed surface for the publishing source must match `observedThisRun`, and the computed new-key count must exactly match `addedThisRun`. A disagreement fails closed.

## Publication safety

- `fresh-listings.json` keeps its existing retention/maxItems behaviour unchanged.
- Each source delta is naturally bounded by that source's current publication, not by a historical item cap.
- Delta writes use the existing atomic text writer and remain valid JSON.
- The publishing source's delta and retained feed are staged in the same Fresh publication commit; the other source delta is not staged or modified.
- The previous committed retained feed is required for new-key classification; failure to read/parse it aborts delta publication.
- Vinted publication keeps the existing publish-basis guard; the delta runtime files are publish-basis-invalidating inputs while generated delta files remain ordinary generated-data races.
- For Vinted, `new-candidates.json` must have a valid `triagedAt`, `meta.newCandidateCount === items.length`, and that count must match the retained feed's `observedThisRun` before an empty or non-empty Vinted delta may be published.
- OLX source-health failures already abort before the Fresh publisher reaches the push path, so they cannot produce a misleading empty OLX delta.

## Reviewed-listing gate

Retro Games Hunter must load the canonical `config/feedback.json` before emitting any current, Fresh, catch-up or backfill opportunity. The optional top-level `reviews` map is keyed by `source:listingId`; it is orthogonal to `listings[].status`. A missing review means no new gate, and existing listing suppression semantics remain unchanged. In particular, `listings[].status = "watch"` remains pipeline-visible.

Each review stores the durable human decision plus a usable human-reviewed `baseline` material snapshot. New Vinted/OLX reviews written through `recordListingReview()` are rejected unless that baseline contains at least one explicit comparable material field (price, condition, canonical identity, bundle evidence or recommendation); recommendation-only baselines additionally require a valid normalized recommendation with baseline confidence of at least `medium`, matching the recommendation comparator. A lower-confidence recommendation does not invalidate an otherwise usable price/condition/identity/bundle baseline. No missing evidence is invented. Legacy state normalization remains permissive, and the runtime gate fails open with `REVIEW_BASELINE_MISSING` if an injected/legacy review has no usable comparison baseline. Delivery state remains separate inside the same review record as optional `lastPresented: { presentedAt, baseline }`; it never overwrites `decision`, `reviewedAt` or the human baseline. The comparator uses `lastPresented.baseline` when present, otherwise the human baseline, for every Hunter surface:

- Reuse `detectMeaningfulPriceDrop` for ordinary price comparisons. A matching upstream `marketplaceEvent.type = "PRICE_DROP"` may carry an already-classified material price drop without recomputing its threshold; stale events whose previous/current prices do not match the durable comparison baseline/current observation are ignored.
- Compare condition, explicit resolved/canonical identity and bundle content only when the current value is explicit and at least as trustworthy as the reviewed baseline (minimum `medium` confidence). Raw marketplace listing-title wording is not canonical identity evidence. A Fresh observation is capped at `limited` confidence for non-price evidence.
- Bundle comparison is like-for-like: components compare only with components, fingerprints only with fingerprints, completeness only with completeness, and `isBundle` only when both sides explicitly provide it. Missing or richer alternate representations never count as a field disappearing or as a material delta.
- Missing or lower-confidence current condition/components/identity/recommendation never erase or downgrade the durable comparison baseline and never create a delta.
- Recommendation upgrades are conservative and use only explicit comparable Deal Score recommendation classes already present in the observation; the review gate does not recompute Deal Score. With at least `medium` confidence on both sides and current confidence at least as strong as the durable baseline, only `Watch -> Strong/GRANDA BLAST` or `Strong -> GRANDA BLAST` is material. A missing recommendation, `Pass -> *`, downgrade, same class, or Fresh-capped recommendation is non-material.
- A reviewed listing is suppressed when there is no material delta; a material delta re-opens delivery and must be labelled explicitly as `PRICE_DROP`, `CONDITION_CHANGE`, `IDENTITY_CHANGE`, `BUNDLE_CHANGE` or `RECOMMENDATION_UPGRADE`.
- After a material Vinted/OLX re-alert is actually presented, persist that delivered material state through `recordPresentedMaterialState()` as `lastPresented`. Re-observing the same state then suppresses; a later delta is measured against that last presented baseline, not repeatedly against the original human review.
- The same result must be used for current, Fresh, catch-up and backfill. If the feedback file is unreadable or invalid, the Hunter run is incomplete rather than treating review state as empty.

The repo-side implementation is `scripts/reviewed-listing-gate.mjs`; `scripts/feedback-write.mjs` is the durable read/normalize/atomic-write path for future human decisions. The Fresh delta schemas and notification-state semantics are otherwise unchanged.


### Reviewed-listing temporal and identity scope

Durable review records require `reviewedAt` and any `lastPresented.presentedAt` to be full timestamps with a calendar date, explicit time and explicit timezone (`Z` or numeric offset); accepted values are normalized to canonical UTC ISO. Date-only and timezone-less values are invalid. Catch-up/backfill observations at or before the later of `reviewedAt` and `lastPresented.presentedAt` are suppressed before material comparison; a historical observation with unknown time is conservatively suppressed. Only a later observation may produce a material delta. Component arrays are canonicalized as unordered sets before comparison, so equivalent component sets in different order do not create `BUNDLE_CHANGE`; representation-only fingerprint↔components changes are non-material unless another genuinely comparable bundle field changed.

This PR's reviewed-listing gate is intentionally scoped to Vinted/OLX identities keyed by `source:listingId`. CeX remains out of scope for #329 until the Hunter has a durable canonical identity of `boxId + exact variant/condition`; this PR must not project a CeX `boxId` into `listingId` or claim CeX reviewed-opportunity coverage.
