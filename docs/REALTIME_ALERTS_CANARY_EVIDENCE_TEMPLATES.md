# Realtime alerts — read-only evidence templates

These are empty recording forms. **All evidence cells are deliberately blank** and must stay blank until the named evidence owner supplies real, reviewable observations. Do not fill them with examples, synthetic fixtures, guessed IDs/URLs, or expected values. The forms make no request, write no state, and grant no authorization.

Never record secret values, webhook URLs, tokens, private invite links, or personal listing payloads.

## A. Natural source/run volume and runtime

Use only existing successful natural runs. Do not dispatch, change cadence, or add marketplace requests. One row per source/run. Require ≥20 successful natural runs per source before reporting run-level p50/p90; report N and raw ranges before that.

| Source | Existing workflow/run reference | Start UTC | End UTC | Input rows | Unique `source + listingId` | Coalesced duplicates | Existing-final-eligible count | Suppressed/ineligible count | Existing total workflow runtime (s) | Shadow projection runtime (s), only if separately authorized/wired | Evidence reference |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
|  |  |  |  |  |  |  |  |  |  |  |  |

Compare total workflow runtime against a matched baseline. The ≤1% median delta and ≤5s shadow-processing ceiling remain proposed review limits, not validated results or permission to wire.

## B. HTTP 2xx delivery latency

Do not populate this from a mock. Fill only after verified external configuration, separately authorized wiring and separately authorized real sending. One row per actual attempt; use hashed identity only and no listing payload fields.

| Source | Hashed event key | Existing observation UTC | Existing final eligibility UTC | Attempt start UTC | HTTP status | Response UTC | `http2xxAt` UTC (only 200–299) | Outcome | Natural run reference |
|---|---|---|---|---|---:|---|---|---|---|
|  |  |  |  |  |  |  |  |  |  |

Only HTTP 200–299 acknowledges. Failed/timeouts remain unacknowledged and retry only on a later natural run. Require ≥30 eligible and successfully acknowledged HTTP 2xx observations per source before event-level p50/p90. Keep eligibility→attempt, eligibility→2xx, and observation→2xx separate; mark unavailable if a required timestamp does not exist.

## C. Existing time-to-deal / lifecycle timing

Use the existing Deal Recall audit's lifecycle fields and inclusion rules. Do not create or infer timestamps; preserve missing/untrustworthy fields as null in the source audit. T0→T4 is pipeline timing only, not evidence of purchase, sale, or a completed deal.

| Source | Hashed/canonical audit key | T0 first direct discovery UTC | T1 detail selection UTC | T2 detail fetch UTC | T3 first conservative reference UTC | T4 first final decision UTC | T0→T1 (h) | T1→T2 (h) | T2→T3 (h) | T3→T4 (h) | T0→T4 pipeline time-to-deal proxy (h) | Missing-stage reason | Evidence reference |
|---|---|---|---|---|---|---|---:|---:|---:|---:|---:|---|---|
|  |  |  |  |  |  |  |  |  |  |  |  |  |  |

Keep lifecycle timing distinct from notification latency and any later human purchase/sale outcome. Compare only compatible naturally observed samples; do not manufacture overlap by changing discovery or processing.

## D. Billed cost

Populate only from account-level billing evidence reviewed by the billing owner and tracked through issue #324. Runtime seconds are not billed dollars; do not estimate.

| Window start UTC | Window end UTC | Workflow | Runner class | Successful natural run count | Billed minutes from source | Billed amount and currency from source | Billing report reference | Matched baseline window | Allocation/uncertainty notes |
|---|---|---|---|---:|---:|---|---|---|---|
|  |  |  |  |  |  |  |  |  |  |

## E. Readiness and evidence review

Gate categories below are labels only. Status, owner identity, evidence reference, sample count and reviewer/date remain blank until verified.

| Gate category | Status (`BLOCKED` / `PENDING` / `CLOSED`) | Owner role/identity | Nonsecret evidence reference | Sample N / threshold | Reviewer/date UTC |
|---|---|---|---|---|---|
| Environment capability/protection/permissions |  |  |  |  |  |
| Private Discord destination/webhook custody |  |  |  |  |  |
| Authorization to prepare wiring |  |  |  |  |  |
| Authorization for a real send |  |  |  |  |  |
| Natural volume/runtime |  |  |  |  |  |
| HTTP 2xx latency |  |  |  |  |  |
| Existing time-to-deal |  |  |  |  |  |
| Billed cost |  |  |  |  |  |

These forms are read-only review aids, not operational ledgers. They do not authorize wiring or sending.
