# Deal recall / time-to-deal audit

Generated: 2026-09-17T09:43:31.421Z
Trigger: workflow_dispatch
Budgets/capacity: CeX 8; PriceCharting 0; queue 24
Queue selection: eligible 0; selected 0; deferred 0
Reconciled: eligible true; selected true; deferred true

## 🚨 Strategic same-run SLO violations

> Delayed strategic candidates are shown before aggregate metrics. A delayed candidate is not a false negative: the system found it, but detail selection missed its first Heavy run.

No strategic same-run violations in the currently instrumented sample.

## Monotonic T0 → T4 timing sample

- **Rigorous sample starts at:** 2026-09-14T14:06:35.000Z
- **Current known timing rows:** 0
- **Current post-deploy instrumented rows:** 0
- **Persisted snapshot/history rows considered:** 0
- **Known timing timelines (historical + rigorous):** 0
- **Excluded pre-deploy timing timelines:** 0
- **Unique post-deploy instrumented timelines:** 0
- **Complete T0 → T4 timelines:** 0 / 30 minimum
- **Volume gate:** COLLECTING
- **Normal Heavy run gate:** tracked separately; do not infer scheduled-run count from listing timestamps

| Stratum | timed | complete | same-run detail | T0→T1 p90 h | T0→T4 p90 h |
|---|---:|---:|---:|---:|---:|
| All eligible | 0 | 0 | — | — | — |
| High Priority | 0 | 0 | — | — | — |
| Zelda NES | 0 | 0 | — | — | — |
| Zelda | 0 | 0 | — | — | — |
| GameCube | 0 | 0 | — | — | — |
| PS1/PS2 | 0 | 0 | — | — | — |
| Bundles | 0 | 0 | — | — | — |

## Run metrics

- **eligible_total:** 0
- **selected_total:** 0
- **deferred_total:** 0
- **fresh_unattempted_total:** 0
- **fresh_unattempted_selected:** 0
- **fresh_unattempted_deferred_by_capacity:** 0
- **never_attempted_deferred_total:** 0
- **never_attempted_deferred_zeldas:** 0
- **never_attempted_deferred_gamecube:** 0
- **never_attempted_deferred_ps1_ps2:** 0
- **never_attempted_deferred_bundles:** 0
- **never_attempted_deferred_high_priority:** 0
- **never_attempted_deferred_max_capacity_deferrals:** 0
- **strategic_high_priority_deferred_gt_1_run:** 0
- **first_valuation_gt_1_run:** 0
- **first_valuation_gt_2_runs:** 0
- **cex_deferred:** 0
- **pricecharting_deferred:** 0
- **bundle_deferred:** 0
- **eligible_retry_state_cex_deferred:** 0
- **eligible_retry_state_pricecharting_deferred:** 0
- **eligible_retry_state_partial_bundle:** 0
- **pc_only_incomplete_but_already_alertable:** 0
- **retry_selected_total:** 0
- **retry_selected_share:** unknown

## Latency distributions (hours)

| Path | count | p50 | p75 | p90 | max |
|---|---:|---:|---:|---:|---:|
| discovery_to_queue | 0 | — | — | — | — |
| queue_to_first_valuation_attempt | 0 | — | — | — | — |
| discovery_to_first_reference_found | — | — | — | — | — |
| discovery_to_shortlist_watch_or_better | — | — | — | — | — |
| t0_to_t1_detail_selection | 0 | — | — | — | — |
| t1_to_t2_detail_fetch | 0 | — | — | — | — |
| t2_to_t3_first_reference | 0 | — | — | — | — |
| t3_to_t4_final_decision | 0 | — | — | — | — |
| t0_to_t4_time_to_deal | 0 | — | — | — | — |

## PriceCharting backlog / debt

- **pc_backlog_total:** 0
- **pc_backlog_with_known_cex_reference:** 0
- **pc_backlog_with_full_cex_coverage:** 0
- **pc_backlog_without_cex_reference:** 0
- **pc_backlog_already_watch_or_better:** 0
- **pc_backlog_already_strong_or_better:** 0
- **pc_backlog_already_granda_blast:** 0
- **pc_backlog_already_pass_low_opportunity:** 0
- **pc_backlog_cex_discount_ge_35:** 0
- **pc_backlog_cex_discount_ge_50:** 0
- **pc_backlog_cex_discount_ge_70:** 0
- **pc_backlog_age_gt_1_run:** 0
- **pc_backlog_age_gt_2_runs:** 0
- **pc_backlog_age_gt_6_runs:** 0
- **pc_pass_total:** 0
- **pc_pass_score_0_19:** 0
- **pc_pass_score_20_24:** 0
- **pc_pass_score_25_29:** 0
- **pc_pass_with_full_cex_coverage:** 0
- **pc_pass_with_cex_cash_below_ask:** 0
- **pc_pass_tiny_absolute_spread:** 0
- **pc_pass_disc_only_or_foreign_penalty:** 0
- **pc_pass_unknown_condition_only_penalty:** 0
- **pc_pass_high_priority_targets:** 0
- **pc_pass_age_gt_6_runs:** 0

### Pass audit buckets

> Observability only. These buckets do not participate in scheduling, retries, scoring, or shortlisting.

- **SAFE_PASS:** 0
- **BORDERLINE_PASS:** 0
- **UNKNOWN_PASS:** 0

### Every PriceCharting-backlog Pass

| bucket | listing id / title / platform | ask | age / runs | attempts | priority | score | conservative ref | CeX sell | CeX cash | CeX discount | CeX coverage/confidence | PC ref | Watch threshold / distance | max score (+PC) | current Pass reasons |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|

### Top 20 BORDERLINE_PASS

> Audit ordering only: highest score, strongest CeX economics, highest target priority, then oldest.

| bucket | listing id / title / platform | ask | age / runs | attempts | priority | score | conservative ref | CeX sell | CeX cash | CeX discount | CeX coverage/confidence | PC ref | Watch threshold / distance | max score (+PC) | current Pass reasons |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|

### Debt classification

- **PC required for deal detection:** 0
- **PC only required for valuation completeness:** 0
- **already classified Pass / low-opportunity PC debt:** 0
- **unknown due insufficient persisted evidence:** 0

### age runs buckets

- **0-1:** 0
- **2-6:** 0
- **7+:** 0
- **unknown:** 0

### attempts buckets

- **0:** 0
- **1:** 0
- **2-3:** 0
- **4+:** 0

### target priority buckets

- **0:** 0
- **1-4:** 0
- **5+:** 0

### cex discount pct buckets

- **<35:** 0
- **35-49:** 0
- **50-69:** 0
- **70+:** 0
- **unknown:** 0

### Top 20 PriceCharting debt by economic opportunity

> Audit ordering only: strongest known CeX discount first, then oldest. This does not affect scheduling.

| age h | runs waited | attempts | target priority | ask | last CeX sell | last CeX cash | CeX discount | last deal class | PC status | classification | title |
|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|

## Top 20 never-attempted deferred listings (base queue priority)

> Measurement only. Every row was never attempted before this run and was not selected this run. Ordering uses the shared queuePriority comparator.

| id | title | platform | ask | target | identified target priority | discovery priority | bundle status | first queued | capacity deferrals | queue lane | base queue rank | defer reason |
|---|---|---|---:|---|---:|---:|---|---|---:|---|---:|---|

## Top 20 deferred listings (base queue priority)

> Ordered with the shared queuePriority comparator. Scheduling lane is shown separately because lane quotas, lane-local ordering, and age-based spillover also affect actual dispatch order.

| age h | runs waited | lane | priority | attempts | ask | known CeX / PC signal | defer reason | title |
|---:|---:|---|---:|---:|---:|---|---|---|

## Data limitations

- floor(queue age / 2-hour OLX Heavy cadence); exact same-run detail selection uses persisted detailDeferredRunsBeforeSelection for instrumented rows.
- T0 is the Direct review-queue firstDiscoveredAt captured before detail selection; olx-seen.firstSeenAt is not used for T0 because it is written only after detail/triage.
- For timingVersion=1 rows, firstReferenceFoundAt is monotonic and set only when a conservative reference first exists; legacy rows remain unknown.
- For timingVersion=1 rows, firstDecisionAt / firstWatchOrBetterAt are monotonic and set only on a final valuation outcome; legacy rows remain unknown.
- null means the required timestamp or value is not reliably persisted.
- dealTiming.version=1 may preserve trustworthy pre-deploy Direct discovery timestamps when an old queue entry is selected later; the rigorous sample explicitly requires firstDirectObservedAt >= 2026-09-14T14:06:35.000Z. Earlier timing rows remain historical diagnostics only and are excluded from strata, latency percentiles, SLO violations and the volume gate.
- Completed instrumented timelines are read from the valuation queue snapshots/snapshotHistory for aggregate timing only; current run backlog/selection metrics continue to use only the current eligible queue population.
