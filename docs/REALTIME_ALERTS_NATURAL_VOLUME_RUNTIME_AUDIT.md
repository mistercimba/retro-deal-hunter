# Natural OLX/Vinted run-volume and runtime audit

## Scope and method

This is a read-only observation of GitHub Actions runs already completed. No workflow was dispatched, no marketplace or Discord request was made for this audit, and no production files or settings were changed.

- **Observation window:** 2026-09-18 10:05 UTC–2026-09-25 10:05 UTC.
- **Run source:** GitHub Actions run and job metadata for the repository.
- **Natural runs:** OLX rows named `OLX (external_scheduler)` plus completed `schedule` runs named `OLX (native schedule fallback)`; Vinted completed `schedule` runs plus `workflow_dispatch` runs started at its documented external cadence slots (07:20 or 19:20 UTC, within five minutes).
- **OLX implementation boundary:** only observations after PR #340 merged at 2026-09-22 15:03:51 UTC are grouped for the current Linux Heavy implementation.
- **Runtime:** workflow wall time is `updated_at - run_started_at`; job execution time is the sum of each non-skipped job's `completed_at - started_at`. These are runtime observations, not billed dollars. Percentiles use nearest-rank ordering.
- **Success counts and percentiles** exclude failed, cancelled, skipped, queued and pull-request/manual investigation runs.

The Vinted workflow run summaries do not expose a distinct source label for `workflow_dispatch`; the external-cadence classification is inferred from the repeated documented time slots. That classification is recorded as a limitation.

## Natural run volume and runtime

| Source / operating lane | Successful natural runs | Other completed outcomes | Workflow wall-time p50 / p90 | Summed job runtime p50 / p90 | Sample status |
|---|---:|---:|---:|---:|---|
| OLX external Heavy, post-#340 | 11 | 0 | 904 s / 948 s | 896 s / 933 s | Below 20-run gate |
| OLX native schedule fallback, post-#340 | 6 | 0 | 27 s / 29 s | 22 s / 24 s | Below 20-run gate |
| Vinted external cadence | 13 | 1 cancelled | 261 s / 331 s | 250 s / 321 s | Below 20 for this lane |
| Vinted native scheduled fallback | 13 | 1 cancelled | 43 s / 48 s | 37 s / 44 s | Below 20 for this lane |
| Vinted combined source (both lanes) | 26 | 2 cancelled total | 50 s / 328 s | 44 s / 316 s | Meets source count, but mixed runtime modes |

The Vinted combined source percentiles describe a bimodal mix: the full external path and the short native fallback path. Use the lane-specific rows when comparing runtime. Neither Vinted lane has 20 successful observations yet.

OLX has 17 successful natural runs across the two lanes after #340; this is below the 20-run source threshold. Neither OLX lane has enough observations for validated p50/p90. The displayed quantiles are descriptive summaries of the small observed samples only.

This table measures natural **run volume** and execution runtime. It does not count listings, eligible alert intents, deliveries, purchases or sales. The separate authorized Discord no-send run produced 0 intents and is not included as a natural observation.

## Billed Actions cost — issue #324

Issue #324 contains a historical account-level billing snapshot dated **2026-09-17**: **$15 spent / $15 budget**, after which the budget was raised to **$25** while Stop usage remained enabled.

On **2026-09-25**, the repository administrator supplied actual Actions billing values as daily aggregates for **2026-09-17 through 2026-09-25 inclusive**. The two columns and order are preserved as presented; the source transcription did not provide column labels, so they are not interpreted or renamed. Both columns are in USD.

| Date as supplied | Column 1 | Column 2 |
|---|---:|---:|
| 2026-09-17 | $1.89 | $1.88 |
| 2026-09-18 | $2.02 | $2.02 |
| 2026-09-19 | $2.00 | $2.00 |
| 2026-09-20 | $2.52 | $2.52 |
| 2026-09-21 | $2.04 | $2.03 |
| 2026-09-22 | $1.30 | $1.30 |
| 2026-09-23 | $0.63 | $0.62 |
| 2026-09-24 | $0.64 | $0.63 |
| 2026-09-25 | $1.02 | $1.02 |
| **Total, nine daily values** | **$14.06** | **$14.02** |

The displayed column totals differ by **$0.04** (Column 1 is higher). The administrator-supplied statement and daily figures were recorded in [issue #324](https://github.com/mistercimba/vinted-retro-search/issues/324#issuecomment-5840132595) on 2026-09-25. The dashboard capture timestamp and source column labels were not separately provided.

The nine-day values above preserve the original administrator transcription. On **2026-09-25**, the administrator also supplied a detailed GitHub Actions usage-report CSV. It contains daily UTC buckets dated **2026-09-18 through 2026-09-25** and explicit `gross_amount`, `discount_amount`, and `net_amount` fields. The report's `net_amount` is the billed amount after discounts.

For the closest seven-calendar-day comparison to the audit, sum the complete UTC daily buckets **2026-09-18 through 2026-09-24** (inclusive):

| Scope | Gross | Discount | Net billed |
|---|---:|---:|---:|
| All repositories in the account, GitHub Actions | $11.137590254 | $0.009590254 | **$11.128 USD** |
| `vinted-retro-search` repository, GitHub Actions | $10.942338788 | $0.000338788 | **$10.942 USD** |

The report's net amounts for the repository break down to **$1.884 Linux + $9.058 Windows = $10.942 net**; Actions storage has zero net after the displayed discount. Account-level Linux is **$2.070**, Windows **$9.058**, and storage **$0** net. The report records actual usage by daily UTC date, repository, SKU and workflow, but does not provide time-of-day within each date.

This is actual billed evidence for the **seven complete UTC calendar days 2026-09-18–24**, a comparable seven-day window. It is **not** the exact audit interval **2026-09-18 10:05 UTC–2026-09-25 10:05 UTC**: daily buckets cannot apportion the partial days at either boundary. Therefore the comparable-window cost evidence gate is met, while the exact shifted-hour interval amount remains unavailable. The prior two displayed-column totals remain preserved as originally supplied; this detailed CSV provides named gross/discount/net fields and its totals are calculated from the unrounded row values. No billed dollars are inferred from workflow/job runtime.

## Remaining evidence gates

> Historical snapshot from the initial audit, superseded by the deterministic reassessment dated 2026-09-27 below. The 20-per-lane count is now informational, not a readiness prerequisite; comparable seven-day billing is available, while the exact shifted-hour amount remains unavailable.

- Reach at least 20 successful natural observations per operating lane before treating lane-specific p50/p90 as adequate evidence.
- Obtain actual billed Actions usage for a matching time window through issue #324 / the account billing dashboard.
- Natural listing-volume and eligible-intent counts remain unmeasured in this audit.
- HTTP 2xx notification latency remains blocked until separate real-send authorization.
- T0→T4 is only a pipeline timing proxy, never proof of purchase, sale or a completed deal.


## Post-window evidence review after PR #376

PR #376 is merged at `05dc4d88ca7ab6f8a4f0730a1600192e6f7db208`. Its attestation accepts run [36179076104](https://github.com/mistercimba/vinted-retro-search/actions/runs/36179076104) as an external-scheduler execution despite GitHub reporting `workflow_dispatch`: the run's `triggerSource`, prior successful state and run metadata matched the reviewed external-retry path. This is one successful Vinted external-lane observation after the fixed audit window ended at 2026-09-25 10:05 UTC.

- Workflow wall time: **303 s** (`run_started_at` 19:20:30 UTC to `updated_at` 19:25:33 UTC).
- Summed non-skipped job runtime: **292 s** (discover 143 s; enrich 149 s).
- The 7-day matrix above remains a fixed-window baseline. Its Vinted external-cadence count was 13/20; with this separately reported attested observation, 14 successful observations are now evidenced for that lane. This still does not meet the 20-run gate. The baseline p50/p90 values are not recomputed by adding a post-window sample.
- The run's observer result remains **0 eligible intents** (0 OLX, 0 Vinted): aggregate-only, not a positive-intent validation.

### Actions billing and readiness decision

The only actual account-level billing evidence found remains the **2026-09-17** point-in-time snapshot: **$15 spent / $15 budget**, followed by a budget increase to **$25** with Stop usage still enabled. Daily actual billing evidence is now recorded above and in issue #324. The actual billed amount for the 2026-09-18 10:05–2026-09-25 10:05 UTC audit window is **not available**; the daily evidence does not provide that exact amount (or an exact hourly replacement). Workflow and job durations cannot establish dollars billed; the GitHub Actions run API does not expose the account ledger.

**Decision: readiness is NOT ESTABLISHED.** OLX Heavy (11/20), OLX native fallback (6/20), Vinted external cadence (14/20 including the attested supplement), and Vinted native fallback (13/20) remain below the per-lane sample threshold. The 303-second run is one runtime observation, not validated lane percentiles. Actual daily billing evidence is available; the exact matched-window amount remains unavailable. HTTP 2xx notification latency remains unmeasured because no real-send observation exists and none is authorized here. No runtime-cost estimate is promoted to billed spend.

This review is read-only evidence accounting. No Actions run was dispatched or replayed; no producer, budget, cadence or sender was changed; no webhook/secret was read; no HTTP request was made.


## Deterministic readiness reassessment — 2026-09-27

This reassessment uses only already completed natural-run observations and the actual Actions billing evidence already integrated above. It does not dispatch or replay workflows, measure synthetic latency, or change producers.

| Natural operating lane | Successful observations currently evidenced | Remaining to 20 (informational) |
|---|---:|---:|
| OLX Heavy | 20/20 | 0 |
| OLX native fallback | 7/20 | 13 |
| Vinted external cadence | 14/20 | 6 |
| Vinted native scheduled fallback | 15/20 | 5 |

### Is 20 successes a necessary readiness threshold?

**No, not as a universal binary rule for deciding bounded realtime readiness.** A fixed count of 20 is a coarse review checkpoint, not a statistical guarantee or a demonstrated operational boundary. With nearest-rank p90, a sample of 20 selects the 18th ordered observation, leaving only two observations above it; at 7 observations p90 is the sample maximum, and at 14–15 it remains near the uppermost observations. Counts alone cannot validate a stable lane-specific tail estimate. Do not label p50/p90 adequate solely because a lane reaches 20; retain sample sizes and describe runtime summaries as descriptive unless uncertainty and operational coverage are separately addressed.

The current counts support a **bounded decision** without waiting for every lane to reach 20: **realtime readiness remains NOT ESTABLISHED, and real-send remains NOT AUTHORIZED.** OLX Heavy has 20 observations, while both fallback lanes and Vinted external cadence remain materially smaller; the supplied counts do not establish stable per-lane tail latency. The billing evidence closes the comparable-cost question for the seven complete UTC dates 2026-09-18–24 ($11.128 net account-wide; $10.942 net for this repository), but does not provide the exact shifted interval 2026-09-18 10:05–2026-09-25 10:05 UTC. Natural listing/eligible-intent volume is still unmeasured. HTTP 2xx delivery latency has no real-send observations and remains blocked pending separate authorization. These independent gaps are sufficient to keep the decision NOT READY regardless of a universal 20-run threshold.

**Decision on the threshold:** stop treating 20 per lane as a prerequisite for making a bounded readiness decision. Keep 20 as a visible sample checkpoint only; it neither authorizes a send nor certifies p90. Readiness may be reconsidered from the combined evidence and explicit uncertainty without waiting solely for that count. Real-send, wiring and HTTP 2xx latency remain blocked by their separate gates.

This is a documentation-only reassessment. No dispatch, replay, producer/cadence/budget/sender change, webhook or secret access, HTTP request, or artificial latency measurement occurred.
