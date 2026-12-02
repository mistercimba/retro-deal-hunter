# Discord shadow canary — administrator input reconciliation

**Review date:** 2026-09-25  
**Provenance:** administrator-supplied configuration confirmation dated 2026-09-25. No secret, private URL, private channel identifier, or listing payload is included.

## Superseding authorization — 2026-09-30

The repository administrator explicitly authorized this bounded PR to send actual current OLX/Vinted listing alerts after merge, using the existing `discord-shadow-canary` Environment and its already configured webhook. Scope is at most one message for one newly eligible intent per qualifying natural producer run, with zero Discord retries. PR development and checks must make no Discord POST and dispatch no workflow. This instruction supersedes the historical send-authorization status below for this specific flow; it does not authorize synthetic sends, replays, producer runs, or broader destinations.

## Confirmed nonsecret inputs

| Gate | Supplied input | State |
|---|---|---|
| Ownership and acceptance | Mário Paredes is the sole owner across the canary roles. This assignment was supplied as the accepted owner configuration. | CLOSED |
| GitHub Environment | Existing Environment name: discord-shadow-canary. Deployment branch restriction: main only. | CLOSED |
| Environment credential scope | DISCORD_SHADOW_WEBHOOK_URL is reported present as an Environment secret and is also stored as a secret. Its value is neither requested nor recorded. | CLOSED |
| Discord destination and custody | Private server membership is limited to Mário Paredes and Inês; the dedicated private test channel and exclusive webhook are reported created. The webhook URL/value and channel name/ID are intentionally omitted. | CLOSED |
| Wiring preparation | Explicitly authorized by the administrator for a separate bounded PR. | CLOSED |
| Real alert sending | Explicitly authorized on 2026-09-30 for the bounded post-merge natural flow described above. No message is sent by this PR or its checks. | AUTHORIZED — NOT YET SENT |

The Environment deployment restriction and runtime guard are complementary. The isolated workflow first performs a read-only existence check before a job references the Environment. The delivery job fails closed if the secret is absent or invalid. The code grants no permissions to production workflows and does not change the Environment or secret.

## Existing manual shadow canary — unchanged

The workflow in .github/workflows/discord-shadow-canary.yml is manually triggerable only; it has no schedule, workflow_run, crawler dependency, or production-workflow call. It requires main, references only discord-shadow-canary, and passes the Environment secret to the runtime by environment-variable reference without echoing it. Its intent list is hard-coded empty for this step; it does not read OLX/Vinted files, artifacts, or operational state.

That manual workflow remains a synthetic/no-send path, unchanged by the natural-delivery PR. The new natural workflow has no workflow_dispatch trigger; it consumes only a successful producer's exact current publication and sends at most one listing message after its one-shot claim is persisted.

The sender enforces at most 10 alerts per run, a 3-second per-request timeout, and a 30-second aggregate deadline. It stops immediately on a transport error or any HTTP status outside 200–299. It performs no retry and writes no notification or operational state. Deterministic tests use only a mocked transport and synthetic in-memory inputs.

## Evidence remains uncollected

| Measurement | Current evidence state |
|---|---|
| HTTP 2xx latency | PENDING — no real delivery has been observed yet. |
| Natural volume/runtime | PARTIAL — 19 current shortlist snapshots (2026-09-27–30), 1,126 evaluated rows and 3 `shouldNotify=true` rows across all surfaced classes (2 OLX, 1 Vinted); only one also passed the Strong Deal/GRANDA BLAST gate (OLX Strong Deal). No GRANDA BLAST. Short window; not a sustained-rate estimate. |
| T0→T4 time-to-deal | Existing Deal Recall figures remain pipeline-timing proxy evidence only (17/30 complete chains in the closed audit). They are not proof of purchase, sale, a completed deal, or canary delivery. Do not copy them into the canary evidence form as new observations. |
| Billed cost | PENDING — actual account billing evidence via issue #324 has not been supplied. Runtime is not cost. |

All data rows in docs/REALTIME_ALERTS_CANARY_EVIDENCE_TEMPLATES.md remain blank until actual, reviewable observations exist.

## Next gate

After merge, observe the next qualifying natural producer completion. Record aggregate eligibility, the single attempted-message count, the HTTP status and whether the acknowledgement was persisted; keep failures and uncertain outcomes terminal without retry. Delivery reads already-final eligible intents and does not modify OLX Heavy, Vinted, discovery, ranking, valuation, filtering, publication, budgets, cadence, or product decisions.
