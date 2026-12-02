# Discord shadow canary — offline preflight

> Historical offline preflight snapshot. The deterministic mock-only checks remain useful; this PR adds the bounded natural delivery implementation and does not use live Discord transport in development or checks. See [REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md](REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md).

**Status:** bounded proposal and deterministic test model only. This does not configure or activate a canary.

## What this step validates locally

`scripts/test-realtime-alerts-proposal.mjs` extends the existing PR check with an in-memory model of the readiness contract. It validates:

- `off` remains the default; only the named shadow configuration shape is accepted for local projection. A future canary still requires external owner assignment and explicit authorization.
- environment, secret *name*, destination class, and state path must identify the isolated test lane (`realtime-alerts-canary`, `DISCORD_REALTIME_ALERTS_CANARY_WEBHOOK`, dedicated private test channel, and `data/realtime-alerts-canary-state-v2.json`) and differ from production identifiers.
- wrong environment/secret/destination/path, non-shadow mode, missing owner, or missing authorization fails closed.
- the deterministic projection contains source, a truncated SHA-256 listing identity, final classification, bounded reason, and existing timestamps. It excludes listing ID, title, seller, URL, image, ask, valuation, and score.
- eligibility consumes the final classification and existing hard-gate result; the harness does not recalculate ranking, valuation, filters, or deal decisions.
- only a mocked 200–299 outcome sets `http2xxAt` and acknowledges; non-2xx, timeout/network-error sentinels stay pending for a later natural run. No same-run retry is modeled, and at-least-once permits duplicate delivery if remote acceptance precedes a failed state commit.
- source identities remain `source + listingId`; OLX Heavy/Fresh representations coalesce under OLX, while Vinted remains a separate source. The existing material drop rule remains €5 AND 20%.
- shadow counters remain zero for marketplace requests, Discord requests, and operational state writes; `http2xxAt` remains null.

This is a pure test model: it uses no HTTP client, global `fetch`, filesystem state writer, workflow, secret value, live webhook, or Discord destination. It creates no operational state and sends no notification.

## Readiness boundary

| Gate | Local result | Remaining evidence / owner |
|---|---|---|
| v2 envelope and migration semantics | Contract and deterministic reference tests exist | Production migration/writers are not implemented; requires separate authorization and coordinated cutover review |
| Shadow projection/redaction and fail-closed target checks | Deterministically modeled | Named repository/cutover owner, canary operator, Discord webhook custodian, and GitHub Environment admin remain unassigned in repository evidence |
| Discord test environment | Names and isolation rules only | Repository Environment availability/protection, dedicated private test channel, webhook secret provisioning/rotation, and explicit send approval remain external |
| HTTP 2xx latency | Not validated | Requires an explicitly authorized isolated canary; record eligibility, attempt, status, and 2xx response timestamps |
| Natural volume/runtime | Not validated | Observe at least 20 successful natural runs per source without dispatch or cadence change; report raw sample and supported p50/p90 |
| Event latency / time-to-deal | Not validated | Requires at least 30 eligible and successful observations per source; alert latency is not sale latency or proof of faster deal capture |
| Actual cost | Not validated | Use billed account evidence from issue #324; runtime is only a proxy |

## Proposed bounds retained from the roadmap

- Shadow work adds no marketplace traffic, Discord requests, or dependency in discovery, ranking, valuation, publication, or existing notification decisions.
- Candidate delivery ceiling remains 10 attempts/run, 3 seconds/attempt, 30 seconds aggregate, no same-run retry; shadow projection ceiling remains 5 seconds and candidate median workflow-runtime delta remains at most 1%. These are review limits, not measured or configured capacity.
- Keep delivery storage limits at 30,000 identities / 8 MiB and total v2 state below 16 MiB as proposal constraints; no real state is read or written by this test.
- Preserve the existing €5 AND 20% material price-drop threshold and existing OLX Heavy/Vinted inputs.

## Next authorization gates

1. Record named owners for repository/cutover, Discord channel/webhook, canary operation, and account billing.
2. Confirm GitHub Environment protection capability and create/provision any test resources only under separately explicit authorization.
3. Authorize a separate implementation proposal before any instrumentation or wiring; then separately authorize any actual test delivery.
4. Collect natural-run, HTTP 2xx, time-to-deal, runtime, and billed-cost evidence at the sample gates above.

Until those gates are met, this remains documentation and deterministic test coverage only. The offline model does not demonstrate a real Discord delivery, natural workflow overhead, real HTTP 2xx latency, or actual cost.
