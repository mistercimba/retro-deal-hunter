# Realtime alerts — historical shadow gate closure proposal

> Historical proposal snapshot. The bounded natural one-message delivery design in [REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md](REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md) supersedes its no-integration/no-send status; broader fan-in and extended canary gates remain outside that implementation.

**Status:** bounded proposal for review; no integration or production behavior is included.  
**Basis:** `docs/REALTIME_ALERTS_SPIKE.md`, `docs/REALTIME_ALERTS_PROPOSAL.md`, `docs/REALTIME_ALERTS_REVIEW.md`, and the current `notification-state` normalization/merge behavior on `main`.

## Exact next step

Close four design/evidence gates with a deterministic contract before considering an implementation PR:

1. approve a versioned delivery-state contract that survives normalization, concurrent writer merge and pruning;
2. establish a Discord canary with a dedicated test destination and isolated test state;
3. collect an observation-only baseline through final classification, and separately measure canary time to HTTP 2xx once a canary is explicitly authorized;
4. measure qualifying event volume, runtime headroom and account-level cost without extra marketplace traffic or manually dispatched workflows.

This PR specifies testable acceptance criteria. It does not close the human/configuration gates that require a Discord destination, secret ownership decision, or billing evidence.

## Proposed source and event contract

- Inputs are existing artifacts only: OLX Heavy output and Vinted output. Canonical marketplace source is `olx` or `vinted`; crawler surface is provenance (`olx-heavy`, `vinted`). Any OLX Fresh observation, if already present in an existing artifact, has source `olx` and surface `olx-fresh`.
- Identity is exactly `source + listingId`. Repeated observations from OLX Heavy and OLX Fresh of one listing coalesce to one OLX identity; Vinted listing IDs remain distinct from OLX IDs.
- Heavy admission/projection stage remains a design choice. It may read already-produced output only and may not trigger search, detail fetch, or any other marketplace request.
- Discovery records and alert intents remain distinct. Only already-final `Strong Deal` / `GRANDA BLAST` records which passed existing hard gates can become candidate intents. No score, valuation, filter, safety gate, or classification is recomputed.
- Reuse the existing material price-drop rule: both absolute drop >= €5 and relative drop >= 20%. No realtime-only threshold.

## Notification-state recommendation and unresolved migration

Recommend retaining the existing notification state as the decision ledger and adding a **separately versioned, bounded delivery substate** keyed by canonical `source + listingId` and destination/channel. Keep decision fields (`notifiedAt`, `lastNotification`, `notificationCount`) byte/semantic compatible. A decision observation is never a remote acknowledgement.

The candidate per-channel record has fixed-size fields only: last acknowledged semantic level/reason and timestamp, plus at most one pending intent (stable intent key, level/reason, created timestamp, attempt count, last outcome). Do not append an unbounded attempt history. A delivery acknowledgement is recorded only after HTTP 2xx. Timeouts, network errors and every non-2xx outcome remain pending for a later natural run. No same-run retry; at-least-once allows a duplicate if the remote accepts a message but the state commit crashes.

The migration is **not yet proven safe**. Current v1 normalization and semantic merge rebuild a fixed allowlist of decision fields and discard unknown fields. Before implementation, deterministic tests must prove that (a) a versioned migration preserves legacy decision fields, (b) merge/rebase of simultaneous decision and delivery updates preserves both, and (c) pruning/cap behavior cannot silently erase pending delivery. Pending delivery must be protected from ordinary age/size pruning; on hard capacity exhaustion, fail closed, retain existing state, and surface overflow for review instead of silently dropping intents. Confirm the durable maximum and upgrade/rollback format before integration. No production file or merge code is changed here.

## Discord canary isolation gate

Discord is the first and only proposed canary destination. Before any authorized canary:

- provision and name a dedicated test channel/webhook; production webhook credentials are not eligible;
- use a separate test-only state path and explicit test-mode switch, both asserted distinct from production destinations/state;
- send only a clearly marked synthetic fixture; never publish test messages to the production channel;
- keep the canary in an already-existing normal workflow after current output/final classification; no new scheduled workflow and no manual dispatch;
- test transport outcomes through deterministic mocks in this proposal. This PR makes zero HTTP calls.

The repository alone cannot confirm the channel, secret, or approver. Until those are recorded and reviewed, the canary gate remains open.

## Shadow measurement protocol

Shadow collection is a deterministic measurement contract over existing artifacts and natural executions. It makes no webhook or marketplace request and cannot claim delivery latency:

- record source, listing identity hash, surface, earliest existing observation timestamp, final-classification timestamp, eligibility reason, and whether duplicate/coalesced;
- count input rows and unique identities per source, eligible intents, repeated observations, suppressed/ineligible rows, and cap-deferred intents;
- record shadow runtime with a monotonic clock and runtime delta against the same workflow's existing run; no added crawler phase or wait;
- set `http2xxAt = null` and delivery outcome = `not-attempted-shadow`. Do not label shadow time as alert-to-2xx latency.

After a separately approved isolated canary, record attempt start, response status and `http2xxAt` only on 2xx. Report observation→final-classification and final-classification→2xx separately, including p50/p90, per-source volume, duplicates/noise, failures and cap deferrals. Report actual HTTP 2xx latency only from the isolated canary sample; do not infer it from T0→T1 or whole-run duration.

## Cost, runtime and volume bounds

- No added marketplace requests, enrichment calls, crawlers, schedule, workflow dispatch, or publication work.
- Proposed ceiling for a future canary: at most 10 unique Discord attempts per natural run; 3 seconds per HTTP attempt; 30 seconds aggregate delivery wall time; no same-run retries. This is a candidate cap, not a validated capacity.
- At the ceiling, delivery consumes at most 30 seconds of a run. Keep delivery outside existing crawler budgets and ensure it cannot hold up existing publication/result semantics. When capped, keep pending intents for later natural runs.
- First collect qualifying-intent counts per natural run and per source, dedupe ratio, cap deferrals, elapsed shadow runtime, total workflow runtime and runtime delta. Evaluate whether the observed backlog drains under 10 attempts/run without raising cadence/budgets.
- Whole-run durations previously reviewed were only a few samples, not p95 or a billing measure. Runtime is not monetary cost. Keep issue #324 as the separate account-level Actions spend/headroom source; obtain actual billing-period evidence there. Do not claim cost neutrality from the 30-second bound alone.
- Time-to-deal usefulness is unproven until canary delivery data exists. Compare against the observation→classification baseline, then separately report classification→2xx. Faster notification alone does not establish faster market discovery or a completed deal.

## Deterministic acceptance tests

The proposal harness must cover:

1. OLX Heavy + OLX Fresh coalesce by `olx + listingId`; Vinted remains a distinct source identity.
2. A fixed-size versioned per-channel delivery record preserves legacy decision state; concurrent semantic merge preserves both decision and delivery updates; no unbounded attempt array; pending state survives pruning or fails closed at capacity.
3. Discord test destination/state are explicitly isolated; mock canary requests only, with no production webhook or state path.
4. Only HTTP 2xx acknowledges; 3xx/4xx/5xx/timeouts remain retryable; crash after remote receipt permits a duplicate (at-least-once).
5. Shadow records contain no HTTP 2xx timestamp and generate zero marketplace/Discord traffic.
6. The 10 × 3-second and 30-second ceilings, volume counters, cap-deferral and runtime-delta fields are explicit; price-drop remains €5 AND 20%.
7. Frozen decision inputs remain unchanged; no production module consumes the proposal model.

The deterministic tests establish these contracts only. They are not a live canary, cost measurement, migration proof against production merge code, or authorization to change behavior.

## Rollback and stop conditions for a future, separately approved canary

Disable the test-mode canary switch and stop attempts on destination misconfiguration, any non-test destination/state path, aggregate 30-second ceiling, unexpected marketplace request, or cap/state overflow. Keep the isolated test ledger for diagnosis; do not write it into production notification state. If implementation is later proposed, rollback must remove the optional delivery hook and preserve existing notification decisions, publication and workflow outcomes.

## Current decision

**NEXT ACTION:** review/accept this bounded shadow gate contract and obtain the missing canary/billing decisions/evidence. Until then, documentation and deterministic tests only. No production implementation is authorized.
