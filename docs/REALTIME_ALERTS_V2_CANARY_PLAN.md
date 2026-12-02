# Realtime alerts — v2 state and isolated shadow canary contract

**Review base:** `main` at `3e485817bb072d8dcf5f119a2c0137407375bdf8` after PR #357.  
**Status:** design/test proposal only. No migration, webhook, environment, workflow, or production behavior is changed.

## 1. State v2 envelope

Keep one `data/notification-state.json` file and one canonical listing identity (`source + listingId`). Add a versioned delivery collection next to the existing decision collection:

```json
{
  "version": 2,
  "updatedAt": "ISO-8601",
  "items": {
    "olx:123": {
      "snapshot": {},
      "firstObservedAt": "ISO-8601",
      "lastObservedAt": "ISO-8601",
      "notifiedAt": "ISO-8601",
      "lastNotification": {},
      "notificationCount": 1
    }
  },
  "deliveries": {
    "olx:123": {
      "discord": {
        "deliveredLevel": "none",
        "ackStrongAt": null,
        "ackBlastAt": null,
        "lastPriceDropAck": null,
        "pending": null
      }
    }
  }
}
```

- `items` remains the current v1 decision record shape and keeps its current semantic merge and 30,000-identity policy. Delivery code never writes `notifiedAt`, `lastNotification` or `notificationCount`.
- `deliveries` is a delivery subcollection in the same ledger, not a second identity or discovery ledger. Each record is keyed by the same canonical `source:listingId`; channel keys are from a fixed allowlist, initially only `discord`.
- Each channel record has fixed-size fields: `deliveredLevel` (`none|strong|blast`), per-level acknowledgement timestamps, one latest price-drop acknowledgement fingerprint/time, and at most one `pending` object.
- A pending object is limited to `intentKey`, level, a sorted unique set from fixed reasons (`strong`, `blast`, `price-drop`), latest eligible observation timestamp, attempt count, last attempt timestamp, and last outcome/status. No unbounded attempt/message history or listing payload is stored.
- `intentKey` is deterministic over canonical identity, effective level, fixed reason set and the relevant final-decision/price-drop fingerprint. It is an idempotency key, not a new eligibility rule.

### Migration and merge contract

1. V1→v2 migration copies `updatedAt` and the normalized `items` decision records with their current semantics, sets `version: 2`, and initializes `deliveries: {}`. It never infers Discord acknowledgement from `notifiedAt` or `lastNotification`.
2. V2 normalization validates the version and the fixed delivery schema while normalizing `items` exactly as current v1 does. Unknown versions fail closed; they must not be silently rewritten as v1.
3. Semantic merge applies the existing v1 merge to the two `items` maps, then merges `deliveries` separately and emits v2. A v1 side is treated as having an empty delivery map. Merge is commutative for delivered level/timestamps and deterministic for pending coalescence.
4. Acknowledgement is monotonic: delivered level only advances; per-level acknowledgement time only advances; the latest price-drop ack is selected by acknowledgement time. Only HTTP 2xx updates acknowledgement fields.
5. A retry records attempt count/outcome but leaves the intent pending for a later natural run. No same-run retry. If an HTTP 2xx returns for intent A while the stored pending intent has advanced to B, record A's acknowledgement but clear pending only if its key still equals A.
6. Pending intents coalesce per identity/channel. Strong→Blast upgrades the pending level. Same-listing price-drop observations coalesce to the latest price-drop fingerprint, with the fixed reason set retained. A higher pending level subsumes a lower-level alert for that same listing. This is delivery coalescing only; it cannot create or change an eligible intent.
7. The decision `items` map keeps its existing 30,000 identity cap/order. The proposed `deliveries` map is separately capped at 30,000 identities and 8 MiB serialized; the whole file must stay below 16 MiB. Prune oldest acknowledged-only delivery records first; never prune a pending record. If all available slots/bytes are occupied by pending state, reject new canary admission, surface a cap/byte overflow counter, and leave the existing decision map and publication result untouched. These size limits are proposed and must be checked against measured volume before implementation.

### Safe cutover and rollback

A migration cannot be enabled while v1 writers or v1 merge code can overwrite it. A future, separately authorized implementation must:

- cover `notification-state.mjs`, `notification-state-merge.mjs`, `pull-rebase-notification-state.sh`, all state readers/writers (including `publish-fresh-listings.mjs` and `deal-shortlist.mjs`), and deterministic regressions in one coordinated code change;
- support v1 input and v2 input during read/merge, but never downgrade a v2 payload to v1 or discard its delivery collection;
- first ship compatibility while the committed ledger remains v1; only after old in-flight workflow revisions have drained on their normal schedules may a gated migration write v2;
- reject unsupported/stale state writes before publication while leaving existing product decisions and publication semantics unchanged;
- disable the canary before rollback, retain a copy of the v2 ledger, and use a v2-aware decision projection. Never roll back by writing a v1-normalized copy over the v2 source.

This proposal does not perform these operations or establish that the repository has a suitable in-flight-run drain signal.

## 2. Discord ownership, credential and environment contract

Names below are proposals, not resources created by this PR:

| Responsibility | Required owner |
|---|---|
| Product/repository approval and cutover | Repository maintainer / roadmap owner |
| Test-channel creation, webhook rotation/revocation | Discord workspace/channel administrator |
| Secret and environment protection | GitHub repository/environment administrator |
| Canary run review and stop decision | Named canary operator, recorded before enablement |
| Account-level billed spend | Billing owner tracking issue #324 |

Proposed configuration for a later separately authorized canary:

- Protected GitHub Actions Environment: `realtime-alerts-canary`; require reviewer approval where repository plan/settings allow it.
- Environment-scoped secret: `DISCORD_REALTIME_ALERTS_CANARY_WEBHOOK`, pointing only to a dedicated private test channel. Never reuse or expose the production webhook. No secret value is stored in Git or test output.
- Mode default: `REALTIME_ALERTS_MODE=off`; explicit `shadow` mode may produce local measurements only. A separately approved `canary` mode may post a redacted, clearly prefixed `[SHADOW — NOT A BUY RECOMMENDATION]` copy to the test channel.
- State path: production remains `data/notification-state.json`; test canary uses `data/realtime-alerts-canary-state-v2.json` with the same schema and an independent identity map. Assert destination, GitHub Environment and state path are test-only before any request.
- Use an already-existing natural workflow only after its normal outputs and final classifications exist. No new workflow, schedule, dispatch, crawler request, enrichment or publication dependency.
- Canary messages contain source, hashed listing identity, final class, bounded reason and timestamps only; omit title, seller, image and listing URL. Canary state is never read by discovery, ranking, valuation, filters, publication or normal notification decisions.

The responsible people, actual channel and repository Environment availability are not present in repository evidence. These are assignment gates, not inferred defaults.

## 3. Shadow and canary measurement protocol

### Shadow (zero requests)

Use existing OLX Heavy and Vinted outputs. Canonical identity is `source + listingId`; OLX Heavy/Fresh surface provenance does not create a second identity. Reuse already-computed final classification/hard gates and the material price-drop threshold (absolute decrease >= €5 **and** relative decrease >= 20%). Shadow adds no market or Discord requests.

For every natural run, record a compact aggregate by source/surface: source rows, unique identities, coalesced duplicates, eligible intents, ineligible counts/reasons, existing/pending intents, cap-deferred count, shadow processing wall time, and full workflow runtime. Record earliest existing observation time and final eligibility time only where both already exist. Set `http2xxAt: null` and delivery outcome `not-attempted-shadow`. Do not claim a notification or deal latency.

Baseline protocol: collect at least 20 successful natural runs per input workflow without dispatching or changing cadence. Report sample counts and p50/p90 for run-level volume/runtime only when there are at least 20 observations; otherwise report the raw range and mark the percentile gate insufficient. Per-event p50/p90 requires at least 30 eligible observations per marketplace source; no event population means no claimed improvement.

### Isolated Discord canary (after explicit approval only)

The future canary is shadow delivery: observe already-eligible records but send only a redacted copy to the dedicated test channel. It cannot consume delivery state from or write delivery state into the product decision path. Record eligible timestamp, attempt start, HTTP status, and response timestamp; set `http2xxAt` only for status 200–299. 3xx, 4xx, 5xx, timeouts and network failures stay unacknowledged and retry only on a later natural run.

Measure separately by source:
- observation→final eligibility;
- final eligibility→attempt;
- final eligibility→HTTP 2xx;
- observation→HTTP 2xx;
- unique/duplicate/suppressed counts, HTTP outcomes, retry count and cap deferrals.

Report p50/p90 only with at least 30 successful 2xx observations per source; otherwise show N and mark insufficient. These are notification latency metrics, not marketplace time-to-sale or proof of faster deal discovery.

### Cost/runtime limits and stop rules

- Proposed delivery cap: 10 unique Discord attempts per natural run; 3-second per-request timeout; 30-second aggregate delivery wall time; no same-run retry. Candidate cap is not validated capacity.
- Shadow projection/dedupe gets a 5-second wall-time ceiling per run; stop shadow work at the ceiling. No added marketplace traffic under any outcome.
- Pair each run's runtime with the same workflow's existing total runtime; report runtime delta and p50/p90. Do not exceed a 1% median total-runtime delta without review.
- Obtain billed-minute/account-dollar comparison from the account-level billing source tracked in #324, segmented by workflow/runner over the same time window. Runtime seconds are only a proxy; do not estimate dollars from them.
- If cap, storage bound, environment identity, or test webhook validation fails, suppress the canary post, record the reason, retain pending state and preserve all existing product and publication outcomes. Stop and disable canary on any production destination/path, unexpected market request, missing 2xx timestamp/status pair, or overflow.

All bounds above are proposal values for review. This PR makes no HTTP request, adds no telemetry to a production run, writes no state, and changes no workflow.
