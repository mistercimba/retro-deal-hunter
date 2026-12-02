# Realtime alerts and unified discovery fan-in — proposal

**Status:** proposal for review only. No production implementation is included or authorized by this document.

## Goal and scope

Evaluate whether a compact shared discovery view and a Discord canary can reduce time from a qualifying listing becoming available to the user seeing it, without changing how any existing product decision is made. This proposal follows `docs/REALTIME_ALERTS_SPIKE.md` and treats current crawler, classification, safety, valuation and notification-state behavior as authoritative.

Initial source inputs are the existing outputs from **OLX Heavy** and **Vinted**. Their crawlers remain independent. The fan-in consumes already-produced candidate records; it must not issue marketplace requests, widen searches, change crawler schedules, or cause one crawler to invoke another. `source` is the marketplace identity: both OLX Heavy and OLX Fresh map to `olx`, while Vinted maps to `vinted`. Keep crawler provenance separately as a `surface` value (`olx-heavy`, `olx-fresh`, or `vinted`). This lets the same OLX listing dedupe across its independent crawlers. OLX Fresh is not an additional crawler input for the first canary, but its existing OLX observations must share the same identity namespace.

## Proposed boundaries

1. **Input projection:** read existing OLX Heavy and Vinted outputs after their normal processing. Project only candidates already admitted by the existing discovery/quality gates. Keep the shared view compact and use the existing `fresh-listings.json` publication contract if it can safely represent both sources; do not add a second persistent discovery store without a separately reviewed need.
2. **Identity and dedupe:** canonical key is `source + listingId`. Repeated observations of the same key coalesce; the same `listingId` from different sources remains distinct. Projection is idempotent and does not change candidate scores or ordering in existing outputs.
3. **Decision ownership:** alert eligibility is supplied as a final, already-computed classification plus existing hard-gate result. Only final `Strong Deal` and `GRANDA BLAST` records are in scope. `Watch`, `Pass`, uncertain identity/condition, valuation safety failures, repro/fake concerns, optical loose/disc-only exclusions and buyer-profile blockers remain ineligible. No raw score, title, or early discovery event may independently create an alert.
4. **First destination:** Discord is the sole initial canary. Use a dedicated test channel/webhook and an isolated test state path for canary verification. Do not send synthetic/test records to the production destination or production notification ledger.
5. **Delivery state:** reuse `data/notification-state.json` as the single notification ledger, with delivery state separated by channel and alert level. The current v1 fields `notifiedAt` and `lastNotification` record notification decisions/observations, not remote delivery; they must never be treated as a Discord acknowledgement. A later implementation must add an explicitly separate per-channel delivery state and prove it survives the existing merge/rebase path without changing current decision semantics. The precise schema and migration remain a design gate. Discovery, processing and webhook delivery remain at-least-once; processing is idempotent by marketplace `source + listingId`. Persist an acknowledgement only after an HTTP 2xx response. A timeout, network error, 3xx, 4xx or 5xx leaves the event unacknowledged and retryable on a later natural run. A crash after remote receipt but before Git commit may produce a duplicate; this is accepted over falsely recording a delivery.
6. **Material price drops:** reuse the current definition from the spike and existing marketplace policy: both an absolute decrease of at least **€5** and a relative decrease of at least **20%** are required. Do not add a realtime-only threshold. If the price change also upgrades classification, report the classification upgrade as the primary reason.

## Proposed bounded cost and latency guardrails

These are proposal limits for review, not current runtime configuration:

- Add no marketplace requests, scraping, browser work, enrichment calls, external valuation calls, schedule or workflow dispatch. Fan-in reads existing outputs only.
- Run fan-in/delivery inside an already scheduled workflow after its normal output and final classification are available; do not create a new recurring Actions workflow for the canary.
- At most **10 unique Discord delivery attempts per normal run**, with a **3-second request timeout per attempt** and a **30-second aggregate delivery wall-time ceiling**. Do not retry immediately in the same run; leave failures pending for a later natural run. Stop delivery work at the cap and retain unacknowledged state for later runs.
- Coalesce repeated source observations before delivery. Do not enqueue multiple messages for the same `source + listingId + channel + alert level` unless an existing semantic transition permits it (new Strong, new Blast, Strong→Blast, or a material price drop).
- The delivery component must not hold up crawler work or existing publication. On timeout or cap exhaustion, preserve the existing workflow result/publication semantics and leave delivery unacknowledged for retry.
- Measure end-to-end time-to-deal from the earliest existing eligible observation timestamp to Discord's successful 2xx response; report p50/p90 and duplicate/noise counts by source. Compare against a pre-canary baseline from existing timestamps. Proposed usefulness gate: reduce median notification latency for already-qualified records and do not worsen the crawler's existing runtime/budget envelope. Do not claim faster market discovery from faster notification alone.

The 10-attempt/30-second ceiling is intentionally a reviewable starting proposal, not a validated capacity. If the observed qualifying-event volume cannot fit that bound, stop and present measured volume/runtime before changing it. No cap may be addressed by increasing crawler budgets, cadence, concurrency or marketplace traffic.

## Notification state contract

A later implementation should preserve the monotonic delivered level per channel:

`observed → Strong delivered → Blast delivered`

- First transition to Strong may alert once; first transition to Blast may alert once.
- Strong→Blast may alert as a material upgrade.
- Repeated same-level observations with no material price drop remain silent.
- Downgrades remain silent.
- A material price drop may re-alert a previously delivered listing.
- Only HTTP 2xx commits the corresponding delivery acknowledgement. Failed attempts stay retryable; at-least-once semantics permit an occasional duplicate after a crash between remote receipt and state publication.

Discord formatting is presentation only. It consumes a normalized final alert intent and cannot calculate scores, re-evaluate hard gates, infer classification or alter retry eligibility.

## Deterministic proposal tests

`scripts/test-realtime-alerts-proposal.mjs` is an isolated reference-contract harness. It uses fixed fixtures and mocked delivery outcomes only. It tests source-qualified identity, repeated-observation coalescing, final-classification/hard-gate requirements, the existing €5-and-20% material-drop rule, retry/ack semantics, and immutability of existing decision inputs. It makes no network calls and is not imported by production code. CI runs it only as part of pull-request checks.

These tests validate this proposal's invariants; they do not claim that the proposed feature is implemented or live.

## Isolation and non-goals

This proposal does not change discovery, ranking, Deal Score, valuation, filters, safety gates, alert decisions, marketplace requests, crawler behavior, budgets, cadence, concurrency, output ordering or publication. It does not add a production webhook, modify production notification state, introduce a new persistent ledger/feed, add a job/dispatch, or create an urgent-discovery lane. Any future implementation requires a separately reviewed PR after the proposal's source mapping, state migration, runtime/cost measurements and canary UX are accepted.
