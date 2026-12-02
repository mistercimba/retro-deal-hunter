# Pre-alert funnel audit — 2026-10-05

## Scope and conclusion

Read-only audit of the same 16 producer publications recorded in [the post-#406 validation](NATURAL_MATCHER_DISCORD_VALIDATION_2026-10-05.md), using their exact publication commits, producer discovery/enrichment logs, committed source reviews, valuation reports, Deal Recall selection/outcome audit, notification ledgers and associated Discord delivery logs. Main was `bd86d088acec462f664134e246e460d1eacb14a8` (#412 merged). No production execution, dispatch, replay, rerun, retry or Discord request was initiated.

The fall from 16–18 to 6–9 **report rows is not a collapse in discovery**. Reports combine currently selected valuation work with durable fully-valued snapshots. Across this sample, 150 queue selections produced 207 report-row occurrences, including 57 carried snapshot occurrences. Rows are repeated observations, not unique advertisements. There are 57 distinct source-qualified listings in the report sample (38 OLX / 19 Vinted); only 52 have a persisted presentation-ledger record at the final inspected publication, because buyer-profile rejections need not create one.

The selected valuation population falls from 14–16 in the first five publications to 3–5 in the last four. All eligible valuation work was selected in every run: zero queue-capacity deferrals and zero current-run priority deferrals. Existing partial-bundle work drains into terminal deliberately-unknown snapshots after bounded no-progress attempts; missing references and eligibility gates remain substantial. Discovery rotation and bounded detail/visual coverage limit what reaches valuation, but cannot alone explain the report-row change.

Two concrete information-loss defects are attested below: budget gates bypassing an existing exact-context visual cache result, and active legacy work retaining an obsolete policy label after current-policy valuation. Their deterministic corrections are separate from any claim of production validation or a missed eligible Discord message.

## Discovery and detail coverage

OLX uses 38 selected queries per run (22 always-on plus 16 rotating from 40), a 60-request search ceiling and 90 detail attempts. Rotation offsets vary; pagination is bounded. Direct-link counts remain 1,403–1,573. The durable detail backlog grows from 13,025 to 13,494; it includes carried work and must not be subtracted from current discovery as if these were disjoint populations. Detail selection mixes current discoveries with older queue entries. Card exclusions and post-detail quality exclusions are separate, potentially overlapping populations, not a single subtraction equation.

| OLX producer | Direct links | Card exclusions | Detail attempts / successes | Quality eligible / rejected / unconfirmed | Published new/review rows | Detail backlog |
|---|---:|---:|---:|---:|---:|---:|
| 36898980487 | 1403 | 219 | 90 / 90 | 89 / 75 / 0 | 15 | 13025 |
| 36940518085 | 1522 | 227 | 90 / 90 | 75 / 55 / 0 | 20 | 13114 |
| 36968693375 | 1490 | 212 | 90 / 90 | 89 / 60 / 0 | 30 | 13129 |
| 37000709740 | 1502 | 196 | 90 / 89 | 99 / 73 / 1 | 19 | 13132 |
| 37089568988 | 1532 | 221 | 90 / 89 | 46 / 43 / 1 | 11 | 13307 |
| 37132563551 | 1507 | 182 | 90 / 90 | 65 / 25 / 0 | 13 | 13358 |
| 37172372445 | 1412 | 209 | 90 / 90 | 36 / 54 / 0 | 17 | 13383 |
| 37215092636 | 1491 | 208 | 90 / 88 | 36 / 52 / 2 | 13 | 13443 |
| 37255365144 | 1573 | 252 | 90 / 89 | 62 / 27 / 1 | 31 | 13494 |

OLX visual completions per run are 40, 5, 95, 2, 59, 58, 28, 27 and 27; deferrals are 80, 109, 49, 114, 30, 32, 62, 62 and 61. These include cache reuse and are not counts of Gemini requests. Eight of nine runs consume 8/8 configured API requests; the remaining run consumes 6/8 and exceeds the 180-second phase budget. No visual result is fabricated from deferred work.

Vinted uses six discovery requests per run, rotating five or six query lanes. All seven runs use 6/6 requests. Discovery stays at 510–546 unique actionable results; plausible candidates stay at 275–376. The detail budget is one attempt per run, with a 300-item review queue. Each run leaves 299 detail candidates deferred and evicts 212–286 over capacity, with zero age-based evictions. This is real **bounded coverage and candidate retention loss**, not evidence that evicted candidates were successfully valued or had no opportunity. One detail attempt encounters a terminal failure; visual promotion still produces its separate reviews.

| Vinted producer | Discovery unique / new | Triage plausible / new | Details selected / reviewed | Queue cap evictions | Visual completed / promotions | Published review rows | Fresh decisions true |
|---|---:|---:|---:|---:|---:|---:|---:|
| 36913558834 | 533 / 399 | 362 / 268 | 1 / 1 | 265 | 1 / 1 | 2 | 245 |
| 36978038171 | 517 / 409 | 352 / 280 | 1 / 1 | 274 | 6 / 2 | 3 | 232 |
| 37076919658 | 510 / 449 | 275 / 247 | 1 / 1 | 244 | 5 / 5 | 6 | 241 |
| 37123937721 | 541 / 398 | 371 / 294 | 1 / 1 | 286 | 5 / 3 | 4 | 293 |
| 37158524035 | 534 / 357 | 376 / 249 | 1 / 0 | 244 | 5 / 5 | 5 | 247 |
| 37205810094 | 527 / 394 | 320 / 244 | 1 / 1 | 241 | 1 / 1 | 2 | 231 |
| 37240439193 | 546 / 336 | 333 / 213 | 1 / 1 | 212 | 3 / 1 | 2 | 201 |

The seven Vinted publications make 6 successful detail reviews plus 18 visual-only review promotions (24 source review rows). Visual timeouts are bounded and remain deferred; the terminal detail failure is an ordinary unavailable-detail outcome, not a successful review. Fresh decisions true are global presentation decisions, **not HTTP deliveries**.

Before valuation, the semantic guard excludes unsafe catalogue/non-functional offers; it removes 0–4 OLX rows and 0–1 Vinted rows from the selected review inputs per publication. There are no wanted-only removals in these 16 invocations; one Vinted input is semantically sanitized in each of the last two invocations. Inputs from the non-producing source may be carried from its prior completed generation. Repeated filtering counts are not unique listings.

## Valuation, classifications and notification decisions

Queue selection is global across OLX/Vinted, independently of the producer source. The current work total is 150: 12 CeX-budget-deferral outcomes, 79 partial-bundle outcomes, 8 fully-valued outcomes and 51 deliberately-unknown outcomes. These are run outcomes and include repeated retries. Three no-progress attempts terminate partial bundle work under the existing rule; terminal unknown observations are retained in snapshots/history but are not carried as fully-valued report rows. The 12 deferred listing outcomes and 48 budget-deferred query occurrences are not catalogue negatives; the first and fourth publications reach 40/40 CeX requests. All later four publications are well below that budget.

Across adjacent reports there are 52 row departures and 45 arrivals, yielding 16 → 9 rows overall. Of departures, 47 follow an explicitly terminal deliberately-unknown outcome in the preceding selected work. The other five are investigated using retained snapshots: one obsolete-policy finalized result, one pre-lookup no-target observation, and three reobservations losing visual targets. These categories explain report membership; they do not prove advertisement sale/removal or natural market churn.

The report aggregate is **144 OLX rows: 132 Pass, 11 Watch, 1 Strong Deal; 63 Vinted rows: 61 Pass, 2 Watch, 0 Strong Deal**. No GRANDA BLAST occurs. Missing realizable reference affects 97 OLX + 45 Vinted row occurrences; condition-verification gates affect 56 + 32; buyer-profile gates affect 21 + 8. These reasons overlap and must not be added as exclusive causes. Missing/condition-incompatible valuation is a visibility limit, not proof that the marketplace contained no good deal.

The ledger distinguishes 161 no-material-delta observations and 29 buyer-profile rejections. Another 17 observations have a fresh deep-review notification decision, but **all 17 are Pass** and cannot enter the final shortlist. Per-run counts below are reconstructed from exact ledger observation/decision timestamps and reconcile against buyer-profile gates; no missing record is treated as zero.

| Producer | Lane | Queue selected / carried | OLX Pass / Watch / Strong | Vinted Pass / Watch / Strong | OLX false: no delta / buyer | Vinted false: no delta / buyer | Deep true: OLX / Vinted (all Pass) |
|---|---|---:|---:|---:|---:|---:|---:|
| 36898980487 | OLX | 16 / 0 | 11 / 0 / 0 | 5 / 0 / 0 | 8 / 3 | 4 / 1 | 0 / 0 |
| 36913558834 | Vinted | 14 / 2 | 9 / 0 / 1 | 6 / 0 / 0 | 8 / 2 | 4 / 1 | 0 / 1 |
| 36940518085 | OLX | 15 / 2 | 11 / 0 / 0 | 6 / 0 / 0 | 6 / 2 | 5 / 1 | 3 / 0 |
| 36968693375 | OLX | 16 / 2 | 15 / 1 / 0 | 2 / 0 / 0 | 12 / 2 | 2 / 0 | 2 / 0 |
| 36978038171 | Vinted | 15 / 3 | 13 / 1 / 0 | 4 / 0 / 0 | 12 / 2 | 3 / 0 | 0 / 1 |
| 37000709740 | OLX | 12 / 4 | 13 / 1 / 0 | 2 / 0 / 0 | 12 / 2 | 2 / 0 | 0 / 0 |
| 37076919658 | Vinted | 11 / 4 | 8 / 1 / 0 | 6 / 0 / 0 | 8 / 1 | 3 / 1 | 0 / 2 |
| 37089568988 | OLX | 9 / 4 | 8 / 1 / 0 | 4 / 0 / 0 | 6 / 1 | 3 / 1 | 2 / 0 |
| 37123937721 | Vinted | 7 / 5 | 5 / 1 / 0 | 6 / 0 / 0 | 6 / 0 | 4 / 1 | 0 / 1 |
| 37132563551 | OLX | 8 / 5 | 9 / 2 / 0 | 2 / 0 / 0 | 9 / 1 | 2 / 0 | 1 / 0 |
| 37158524035 | Vinted | 6 / 5 | 5 / 1 / 0 | 5 / 0 / 0 | 5 / 1 | 2 / 0 | 0 / 3 |
| 37172372445 | OLX | 6 / 5 | 6 / 1 / 0 | 4 / 0 / 0 | 6 / 1 | 4 / 0 | 0 / 0 |
| 37205810094 | Vinted | 3 / 5 | 3 / 1 / 0 | 4 / 0 / 0 | 4 / 0 | 4 / 0 | 0 / 0 |
| 37215092636 | OLX | 3 / 3 | 5 / 0 / 0 | 1 / 0 / 0 | 3 / 1 | 1 / 0 | 1 / 0 |
| 37240439193 | Vinted | 4 / 4 | 5 / 0 / 0 | 2 / 1 / 0 | 4 / 1 | 2 / 1 | 0 / 0 |
| 37255365144 | OLX | 5 / 4 | 6 / 0 / 0 | 2 / 1 / 0 | 5 / 1 | 2 / 1 | 0 / 0 |

All 14 surfaced shortlist-row occurrences have `shouldNotify=false` and empty deltas. They comprise four unique listings: 11 occurrences of an earlier OLX Watch, one earlier OLX Strong, one OLX price-drop Watch, and two Vinted Watch occurrences. None matches a timestamped human review in `config/feedback.json`. The previous report's “prior reviewed decision timestamp” means an earlier **global notification decision**, not an explicit human review or a confirmed Discord delivery. Earlier timestamps are 17/09, 27/09 and 28/09; the current-window price-drop Watch decision is made on 03/10 before deep valuation.

## Dedupe versus delivery

`observeNotification()` persists the latest observation, `notifiedAt`, deltas and decision count before transport. Fresh discovery, price-drop and deep-review surfaces share this presentation ledger. This can consume a material presentation delta before Discord: the real current-window price-drop Watch is marked notifiable by the price-drop surface, then deep review reports no new delta. It remains Watch and is **not** an eligible Strong/GRANDA BLAST opportunity, so this is not evidence of a lost eligible message.

A first deep recommendation from an absent recommendation is deliberately not a recommendation-upgrade delta; the current comparator allows a Watch → Strong/Blast upgrade. Therefore first enrichment alone must not be assumed to produce an intent. Changing that presentation policy or converting earlier decisions into backfill is outside this correction.

The separate Discord ledger reserves a selected eligible intent before one POST and acknowledges only after 2xx. A claim left by an uncertain outcome remains terminal by design. In these 16 exact delivery runs, `accepted=true eligible=0 selected=0 suppressed=0 attempted=0`; claim/send/acknowledgement steps are skipped. No HTTP occurred and no acknowledgement was persisted. Prior presentation decisions are not Discord acknowledgements. The sample proves no eligible intent suppressed by the delivery ledger; it does **not** prove that global presentation and successful delivery have identical semantics.

## Reproduced defects and bounded correction

1. **Exact visual cache bypass.** Publications `9a01d901…` (run 36940518085), `5544d03a…` (37215092636) and `31e14c7f…` (37255365144) retain four deferred reobservations with exact matching fallback cache entries already present in the same commits. Their contexts include unchanged advertised title/platform, description and ordered stable image URLs. The visual budget gate runs before the provider cache read; the resilient primary path also misses reusable fallback-model results when no fallback activation occurs. Visual targets disappear and the valuation queue finalizes no-target observations as unknown.

   The frozen fixture `test/fixtures/olx-visual-cache-budget-loss.json` projects the real two-component Watch reobservation and its matching cache entry from run 37215092636. The regression fails before the correction (`deferred` instead of `completed`) and preserves both targets afterwards with zero image/API transport, zero retries and no cache timestamp/write changes. Cache-only lookup retains provider/model/context/image-order keys, rejects changed inputs, normalizes cached findings through the existing evidence boundary, and leaves cache misses under the existing budget/circuit gates. Shared cache state prevents primary/fallback cache-only preloading from later overwriting each other's entries.

2. **Old policy on newly evaluated work.** The active item published by 36898980487 has `cexMatcher:m21`; run 36913558834 evaluates it with m23 and produces a Strong classification, but finalization stores its inherited m21 label. The next publication retains that fully-valued snapshot with m21 and excludes it from the m23 report. This is incorrect policy bookkeeping, independently of its earlier no-delta notification decision.

   `test/fixtures/valuation-queue-legacy-policy-finalization.json` freezes the real active queue item and evaluated-result projection. Active-work normalization now adopts the installed valuation policy and recomputes the policy-bearing observation fingerprint. Retry timing, attempts, targets, queue order and classifications remain unchanged. Completed old snapshots are never relabelled without evaluation. The regression fails before the correction and confirms the newly evaluated snapshot survives the following report.

Neither correction relaxes matching, condition checks, scoring, thresholds, budgets, retention, sender eligibility or notification dedupe. No real data or workflow changes are included. Deterministic fixture recovery is not a production publication and does not create intents.

The sole roadmap `NEXT ACTION` remains **Wire bounded Discord alerts to natural OLX and Vinted runs**. Direct OLX Deal Recall stays closed; readiness stays **NOT READY**.
