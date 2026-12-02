# Realtime alerts / unified discovery — proposal review

> Historical review snapshot (2026-09-25). The bounded natural Discord alert flow prepared in this PR supersedes this document's “not authorized/no integration” conclusions for that specific scope; the broader unified fan-in and other readiness gates remain separate. See [REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md](REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md) and the updated [administrator input reconciliation](REALTIME_ALERTS_ADMIN_INPUT_RECONCILIATION.md).

**Review basis:** `main` at `401822060c74789f03631649dd725e0b9954d0de`, including the proposal merged in PR #354.  
**Conclusion:** proposal direction is coherent, but implementation is not ready. Corrected identity guidance and deterministic regression are included; decisions and a time-to-deal baseline are still missing. This review changes documentation and proposal tests only.

## Findings from the current code and workflows

### Source mapping and candidate stages

- `scripts/publish-fresh-listings.mjs` already writes Vinted discoveries from `data/new-candidates.json` to `data/fresh-listings.json` with `source: vinted`.
- The existing OLX Fresh publisher performs its own SERP searches and writes OLX discoveries with `source: olx` to the same feed. It is an independent crawler and currently uses its own search budget.
- OLX Heavy writes `data/olx-candidates.json` and `data/olx-new-review.json`; `scripts/refine-olx-output.mjs` reads the Heavy generation and writes refined/quality-gated outputs. Heavy does not currently project records into `fresh-listings.json`.
- `scripts/fresh-listings.mjs` already defines marketplace identity as `source + listingId`. The feed is bounded to 14 days and 1,500 items.

Therefore the canonical `source` must be the **marketplace** (`olx` or `vinted`), while crawler provenance belongs in a separate field such as `surface` (`olx-heavy`, `olx-fresh`, `vinted`). This makes one OLX listing seen by Heavy and Fresh coalesce instead of appearing as two source identities. The deterministic proposal test now covers that cross-crawler duplicate. Heavy's admission stage into any shared feed remains a design choice; it must consume existing artifacts and must not add SERP/detail requests.

Keep discovery projection and alert eligibility separate. A discovery-feed record is not an alert intent. Discord alerts may only use final classifications and the current hard-gate outcome already computed by the normal product path.

### Notification decision state is not delivery acknowledgement

- `scripts/notification-state.mjs` is version 1 and caps the ledger at 30,000 item identities.
- `observeNotification()` records `notifiedAt`, `lastNotification` and `notificationCount` when existing semantic deltas say `shouldNotify`. It does not know whether a Discord/Telegram destination received a message.
- Vinted Fresh and OLX Fresh use this state while publishing their existing notifications/observations. It is shared operational decision state, not a per-channel webhook delivery log.
- The current state has no per-channel delivery acknowledgement. Treating `notifiedAt` as a Discord 2xx would incorrectly suppress delivery. A later implementation needs a separate channel-delivery substate (or a separately justified state file), version/migration rules, and deterministic merge/rebase tests for concurrent Vinted/OLX writers. Existing decision fields and semantics must remain untouched.

The material price-drop rule is confirmed in `scripts/marketplace-price-drop.mjs`: both a drop of at least **€5** and at least **20%** are required. Existing workflows set those same environment values.

### Current budgets, cadence and runtime evidence

Current configuration is explicit and must remain unchanged in this proposal phase:

| Workflow | Existing cadence | Existing marketplace budgets | Workflow timeout |
|---|---|---|---:|
| OLX Heavy | `53 11,23 * * *` UTC fallback | 60 search requests; 90 detail attempts | 30 min |
| Vinted | `50 7,19 * * *` UTC fallback | 6 search requests; 1 detail request | 12 min |

The Actions API shows recent successful completed run durations measured from `run_started_at` to `updated_at`: OLX Heavy run `36033928913` about **16m23s** and `35992705240` about **14m49s**; Vinted run `36047480640` about **5m28s** and `35969084936` about **5m00s**. These are a few whole-run observations, not a runtime distribution or p95; run time can also include non-work phases. The proposed 10 posts × 3 seconds = 30-second ceiling would be roughly 3–4% of those Heavy samples and 9–10% of those Vinted samples. That arithmetic suggests it is worth evaluating, but does not validate headroom or the 10-attempt batch size.

The roadmap's existing Deal Recall evidence measures OLX discovery-to-detail timing (p90 T0→T1 76.936h overall; 70.001h for High Priority). It does **not** measure final-classification-to-Discord-2xx latency, actual alert delivery, duplicate rate or Discord noise. Existing records do not provide a comparable historical delivery baseline. Do not label the proposed canary as a time-to-deal improvement until that measurement exists.

## Decisions and measurements still required

1. Confirm marketplace `source` mapping and crawler `surface` provenance; use `olx` for both Heavy and Fresh, `vinted` for Vinted.
2. Choose the exact Heavy projection stage and feed contract. The feed and alert lane have different admission timing and must not be collapsed into one decision.
3. Define separate per-channel delivery acknowledgement state and safe concurrent-write/merge behavior without changing existing notification decisions.
4. Select an isolated Discord test destination and secret/config approach; this cannot be inferred from repository state. Test state must be separate from the production notification state.
5. Establish a natural-run baseline for timestamped candidate observation → final classification → hypothetical/real delivery acknowledgement; report event volume, latency percentiles, duplicate/noise counts and per-source counts. Existing T0→T1 audit data is not a substitute.
6. Recheck whether the proposed 10-attempt/30-second envelope fits actual event volume and workflow headroom using that evidence. Failure/cap behavior must retain pending delivery without unbounded state or dropping silently.

## Updated NEXT ACTION

Resolve the source/provenance mapping, choose a delivery-state design and isolated Discord test setup, and define the missing shadow measurement before preparing an implementation PR. Until these gates are closed, limit work to analysis, documentation and deterministic tests. No production integration, webhook, notification-state migration, feed publication change, new Actions schedule, marketplace traffic, scoring/valuation/filter change, or budget/cadence change is authorized by this review.
