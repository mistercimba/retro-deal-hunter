# Workflow status

## Vinted Retro Search

**Operational state: active; external production clock with native GitHub fallback.**

The normal external-scheduler run #131 / Actions `35068025938` on 2026-09-16 validated the production direct-browser cutover end to end: discovery consumed 6/6 public-catalogue navigations, returned 524 unique actionable listings / 386 new, published Fresh, handed state between two Windows runners, completed the direct detail/enrichment path, persisted `status: success`, and used zero Scrappa requests/credits. Vinted no longer has a Scrappa production or fallback provider path.

### Production clocks

**Since 2026-12-02 (public repository):** Vinted runs from the native GitHub cron `20 7-23 * * *` — hourly at :20 from 07 to 23 UTC. The external scheduler is optional; manual dispatch still works. The text below describes the earlier private-repository cadence.

- **Primary:** an external scheduler dispatches `vinted-search.yml` at **07:20 and 19:20 UTC** with `trigger_source=external_scheduler` and `force=false`.
- **Fallback:** native GitHub cron `50 7,19 * * *` runs at **07:50 and 19:50 UTC**, 30 minutes after each primary slot.
- **Manual:** `workflow_dispatch` remains available with `trigger_source=manual`; its `force` input defaults to `true`, so an ordinary UI dispatch always executes.
- **Push:** there is no push trigger and therefore no push-triggered live Vinted scan.

Successful external-scheduler and manual scans write `data/vinted-production-run.json`, including the schema version, success status, normalized trigger source, completion time, and GitHub run ID. Non-forced external retries deduplicate only when a successful scan covers the current production slot and is no more than 20 minutes old. Native fallback skips only when a successful external/manual scan covers the latest applicable slot. A successful previous slot never suppresses a new slot.

The policy fails open: missing, malformed, failed, stale, unsupported-source, or future-dated state executes; a newer failed/cancelled dispatch executes; and an unavailable or invalid GitHub Actions API response executes. Running or queued work without persisted success cannot suppress the fallback.

### Live execution and failure safety

When the scheduling policy says to execute, production is deliberately split into a fast `discover` job and a later heavy `enrich` job rather than one monolithic pipeline.

The `discover` job owns the `vinted-fresh-discovery` concurrency lane and never waits on shared CeX state. It spends the six-navigation direct-browser Vinted search budget, runs search plus triage, prepares the Fresh feed, and publishes that feed immediately. Only after the Fresh publication succeeds does it upload a short-lived artifact containing the exact discovery state for the heavy job. Search/triage and the Fresh preparation/publication/handoff stages are failure-classified: if any of them fails, partial generated data is discarded, only `data/vinted-run-status.json` is persisted as diagnostics when needed, and the workflow fails instead of entering heavy enrichment.

The `enrich` job runs only after a successful discovery handoff. It restores the exact same-run artifact and is the only Vinted job that enters the shared `cex-shared-state` concurrency group (`cancel-in-progress: false`, `queue: max`). Heavy enrichment spends the one-navigation direct-browser Vinted detail budget, performs bounded visual analysis, CeX/local valuation work and final status/persistence. If heavy enrichment fails, the already-published Fresh discovery remains available; partial heavy generated data is discarded and only failure diagnostics are committed. On success, the enriched Vinted/CeX/valuation outputs are committed, and successful external/manual production runs also record the production-run state.

This split keeps new discovery responsive even when older CeX-heavy work is queued, while preserving single-writer protection for shared CeX/valuation state.

The live budgets remain exactly:

- `VINTED_SEARCH_REQUEST_BUDGET=6`;
- `VINTED_DETAIL_REQUEST_BUDGET=1`;
- `CEX_MAX_QUERIES=40`;
- `CEX_CACHE_TTL_HOURS=24`;
- `PC_MARKETPLACE_REQUEST_BUDGET=0` — marketplace PriceCharting network refresh is retired; valuation uses the local PAL catalog and read-only legacy cache fallback;
- `PRICE_DROP_MIN_EUR=5`;
- `PRICE_DROP_MIN_PERCENT=20`.

### External scheduler request

Dispatch `POST /repos/mistercimba/vinted-retro-search/actions/workflows/vinted-search.yml/dispatches` on both primary times with:

```json
{"ref":"main","inputs":{"trigger_source":"external_scheduler","force":"false"}}
```

The token used by the scheduler must be permitted to dispatch GitHub Actions workflows. Keep the two cron-job.org jobs at 07:20 and 19:20 UTC; GitHub supplies only the later fallback.

### Scheduler recovery and queue retention — 2026-10-15

The scheduler credential expired on October 2 and both external jobs eventually became disabled after repeated HTTP 401 responses. Native GitHub fallbacks continued. The administrator replaced the credential; both jobs passed read-only authenticated repository GET tests and were re-enabled at their existing times. First-failure, recovery and disable notifications are enabled. Restored natural OLX dispatch [38726951560](https://github.com/mistercimba/vinted-retro-search/actions/runs/38726951560) completed successfully and published `d3dbd6109100ec8ccd7bae42326f3017c41c9cda`; its persisted production marker confirms the same run and external source at 11:34:43.727 UTC. Vinted's next external slot is 19:20 UTC. Its first restored external publication remains pending in [`ROADMAP.md`](ROADMAP.md).

Vinted detail retention policy v2 keeps the existing 300-item cap and retention tiers, but compares objective priority before accumulated age. The same bounded age bonus continues to order actual detail attempts. Frozen production evidence reproduces the previous 299-carried/1-fresh retention and demonstrates 268-carried/32-fresh with the repair, without changing the one-detail navigation budget. This is an offline regression result; the next natural policy-v2 publication remains the verification step.
