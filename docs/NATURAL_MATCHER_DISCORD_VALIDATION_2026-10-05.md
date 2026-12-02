# Natural matcher and Discord validation — 2026-10-05

## Scope and evidence boundary

Read-only inspection of main `b77a45a6c540e23a49072f6b7ba49c2205abdd3b` and all 113 main Actions runs created after PR #406 merged at 2026-10-01T15:15:33Z. The Actions collection was paginated (100 + 13); the latest observed producer publication is 2026-10-05T02:38:30.738Z. No dispatch, replay, rerun, retry, Discord request or operational change was performed for this inspection. This report contains run/commit references and aggregates; listing identifiers, titles, URLs and personal data are omitted.

PRs [#404](https://github.com/mistercimba/vinted-retro-search/pull/404), [#405](https://github.com/mistercimba/vinted-retro-search/pull/405) and [#406](https://github.com/mistercimba/vinted-retro-search/pull/406) are merged. The existing no-accepted-match audit is closed with its previously presented results: 1,608 rejected rows inspected; three corrected cases excluded, leaving 1,605 rows / 1,562 query-platform pairs; 1,292 explainable rejections, 16 inconclusive rows, 297 historical negatives accepted by offline m23 re-evaluation, and zero additional reproducible defects with an attested exact product. These historical classifications are not a claim that every missing product is absent from CeX. No additional matcher PR is justified by this record.

The sole operational action remains **Wire bounded Discord alerts to natural OLX and Vinted runs**. Direct OLX Deal Recall is closed; its maximum observation window is not reopened. Readiness remains **NOT READY**.

## Installed code, renewed cache and exercised paths

Main installs matcher policy `m23`. All 16 actual post-merge producer publications report `matcherVersion: m23` and `cexMatcher:m23` in the valuation policy. They contain 207 evaluated listing rows, 816 query occurrences, 259 new CeX requests and 509 cache hits; these are repeated observations, not unique listings/products. The 48-query difference between queries and requests-plus-hits includes budget deferral and must not be described as extra HTTP requests.

At inspected main, `data/cex-cache.json` contains 231 `m23|` keys and 259 retained `m21|` keys. Retention of old keys does not mean they were used by m23. Fresh m23 entries span 2026-10-01T17:34:21.315Z to 2026-10-05T02:38:29.677Z. The latest report records 14 queries, 2 requests, 12 cache hits and zero errors. Cache, review, v5 queue and `enrich-cex-generation.json` share generation `7faa94f6-a9e8-4091-892a-b2b4f83accf4`. The queue was updated at 2026-10-05T02:38:28.980Z.

| Path | Natural evidence | Limit |
|---|---|---|
| #404 explicit edition transport | Exercised: 24 Platinum lookup occurrences across eight producer publications, seven unique query strings and eight query/fetchedAt pairs. Visual edition, normalized component edition and persisted query agree. | Repeated/cache observations are not 24 fresh requests or unique listings. |
| Strict edition rejection | Exercised: these Platinum queries have no accepted match; same-platform ordinary-edition alternatives record `editionExact=false`. | Does not attest an exact Platinum catalog product or a successful Platinum valuation. |
| #404 incompatible editions | No explicit conflict observed in inspected producer reviews or post-merge queue observations. | Production blocking remains pending; merged deterministic regressions cover both observation orders. |
| #405 AND1 alias | No corresponding query observed in the inspected natural reviews, post-merge queue observations or renewed m23 cache. | Code installed and deterministic regression passed; natural alias path remains pending. |
| #406 platform/year annotation | No complete `[platform, year]` query observed in those sources. | Code installed and deterministic regression passed; natural metadata-year path remains pending. |

The explicit-edition path first has completed Platinum lookups in OLX producer `36968693375` (2026-10-02); its published review at `c0472611fbb0dedb9a11cfcbbc8d91f19d9d7750` retains the full visual-to-component-to-query chain. Later producer `37089568988` (2026-10-03) adds further fresh Platinum lookups; `37132563551` adds another fresh lookup and republishes cached ones. The latest queue retains two post-merge Platinum lookup observations; per-run committed reviews provide the broader evidence above. Absence from the latest queue alone is not evidence that a path was never exercised.

Unsupported-platform edition strings also occur in reviews; they are not counted as successful supported-platform valuation. No historical advertisement is required to reappear. Pending means not observed within this inspected sample, not a defect.

## Exact producer publications and associated delivery

Every row below is linked by the committed shortlist's `meta.publisherRun` (run ID, workflow ID, attempt, technical event, natural source and `forced=false`), producer publication log and delivery `accepted=true`. No association is based solely on temporal proximity. Files were inspected at the full publication commit, rather than reading the latest shared shortlist for older runs.

External-scheduler producers use the technical GitHub event `workflow_dispatch`; their effective source is `external_scheduler` in logs and publisher metadata. Native fallback producers use `schedule` and `native_schedule_fallback`. All are first attempts, successful, with effective search/enrichment and publication. Nine are OLX and seven Vinted.

| Producer run | Delivery run | Published commit | Effective source | Evaluated rows | Queries / requests / cache hits |
|---|---|---|---|---:|---:|
| 36898980487 | 36900427743 | `b192055029e9e89a2c23a43f241b939684c6e04f` | external_scheduler | 16 | 82 / 40 / 5 |
| 36913558834 | 36914171149 | `cc08472a9d10f1da75097cfe3d4432e0b19fe60a` | external_scheduler | 16 | 80 / 38 / 42 |
| 36940518085 | 36941699131 | `9a01d9017cfafe3c78af1d2a61cc022f48b0f412` | external_scheduler | 17 | 70 / 4 / 66 |
| 36968693375 | 36969796771 | `c0472611fbb0dedb9a11cfcbbc8d91f19d9d7750` | external_scheduler | 18 | 83 / 40 / 32 |
| 36978038171 | 36978506589 | `ff764514bdb7e33534fcaa012ff402573cefdc37` | external_scheduler | 18 | 76 / 18 / 58 |
| 37000709740 | 37001949257 | `bad50a2dd7b020a50813214c4971df1a4f7d2c24` | external_scheduler | 16 | 67 / 0 / 67 |
| 37076919658 | 37077303075 | `021f97cad3dde7d31f3f1500b96796c7be72d143` | native_schedule_fallback | 15 | 56 / 17 / 39 |
| 37089568988 | 37090353066 | `51bafd7bace9d6e919d6c5cab35ba940398c7665` | native_schedule_fallback | 13 | 44 / 28 / 16 |
| 37123937721 | 37124186170 | `3fcb237a57bcc0c5c41b97d5a8191ec9aa29cb0b` | native_schedule_fallback | 12 | 54 / 20 / 34 |
| 37132563551 | 37133413020 | `78ba03aaef790188f76d114fc1ee3bdfd2bbddc9` | native_schedule_fallback | 13 | 69 / 29 / 40 |
| 37158524035 | 37158784287 | `46236ff3b1e3e84a5b5f0ec5665600d6f2e25ce3` | native_schedule_fallback | 11 | 53 / 7 / 46 |
| 37172372445 | 37172977244 | `40a2d888ae64b5165d70c170acc3756688d1b32c` | native_schedule_fallback | 11 | 39 / 1 / 38 |
| 37205810094 | 37206052977 | `7c0170ba759e9ac0b4cf20a8fc437a56145ba619` | native_schedule_fallback | 8 | 10 / 3 / 7 |
| 37215092636 | 37215974000 | `5544d03a508205a5c3475b6c5f3f8ae9b7dd6536` | native_schedule_fallback | 6 | 6 / 5 / 1 |
| 37240439193 | 37240690846 | `1f52e11844758f19029036276927a27b7a8030db` | native_schedule_fallback | 8 | 13 / 7 / 6 |
| 37255365144 | 37256208384 | `31e14c7f8a719e98f24bfd74e06ea626ed8df6e7` | native_schedule_fallback | 9 | 14 / 2 / 12 |

All 16 matched deliveries report `accepted=true eligible=0 selected=0 suppressed=0` and `attempted=0 http=not attempted`. Their claim, send and outcome/acknowledgement steps are skipped: zero Discord POSTs and zero persisted acknowledgements for these deliveries. HTTP status and latency are unavailable because no request occurred, not measured as zero.

The 16 committed shortlists contain 14 surfaced rows: 13 Watch, one Strong Deal and no GRANDA BLAST. None has `shouldNotify=true`. The sole Strong Deal retains a prior reviewed decision timestamp, `shouldNotify=false` and empty deltas, so it cannot produce a current intent. This is an existing notification decision, not a new delivery acknowledgement or sender failure. No eligible intent was suppressed by the separate Discord delivery ledger (`suppressed=0`). Missing artifacts are not used as zero counts: eligibility comes from committed per-run shortlists and decoded delivery logs.

## Deduplicated checkpoints and failure investigation

Five other producer runs succeeded only at the cadence/deduplication checkpoint; search/enrichment and publication were skipped. They do not count among the 16 publications or their evaluated-row totals:

- OLX `36899858043`, `36956369649`, `37036640900`;
- Vinted `36940977675`, `37017986802`.

The remaining delivery runs `36900483934`, `36941035270`, `36956402169`, `37018068537`, `37036771061` report `accepted=false`, zero attempts and `http=not attempted`; their claim/send/acknowledgement steps are skipped. The checkout shortlists still identify prior publishers, while producer logs attest deduplicated work without a new publication. These rejection observations are not associated with a fresh current shortlist or interpreted as zero-intent new market samples. The public run metadata/logs do not expose the complete triggering event payload, so no exact upstream mapping is claimed for these five rejected deliveries.

All 21 inspected producer workflows and all 21 delivery workflows have successful conclusions. No concrete workflow/sender failure was found. Producer budget-deferred lookups are labelled deferred, not an empty CeX result. Natural HTTP delivery and latency remain unvalidated; the previously recorded synthetic canary (HTTP 204, one attempt, 1,194 ms, acknowledgement after 2xx) validates only its synthetic path.

## Review scope

Documentation only. No matcher, gates, scoring, thresholds, cache policy, data, workflow, cadence or budgets change. The existing roadmap contract check must retain exactly one action title. Hosted PR checks provide validation for the documentary change; deterministic matcher and bundle regression results are not presented as natural production coverage.
