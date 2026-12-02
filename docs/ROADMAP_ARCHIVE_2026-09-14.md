# Retro Deal Hunter — Operational Source of Truth

> **This file is the single source of truth for what to do next in `mistercimba/vinted-retro-search`.**
>
> If another Markdown file, old PR description, generated report, chat message, or stale branch disagrees with this file about priority or next work, **this file wins**.

## HANDOFF CONTRACT

Any human-authored change that affects code, behavior, priorities, findings, work state, operational assumptions, or the next step is incomplete until this file is updated in the same branch/change.

Before selecting or resuming `NEXT ACTION`, and before claiming that no unblocked work exists, check GitHub for:

- open defects/issues;
- open PRs;
- running or queued workflows.

Actionable evidence-backed defects take priority over lower-risk roadmap work when appropriate. Keep exactly one `NEXT ACTION`. Routine bot-generated data refreshes are exempt unless they change an operational assumption or expose actionable evidence.

---

## NEXT ACTION

### 1. Collect and audit OLX aggregate → canonical identity resolutions in shadow

**Priority:** P2 — indexed-discovery lead-time evidence without changing production decisions
**State:** `ACTIVE — CONSERVATIVE RESOLVER VALIDATED; SHADOW EVIDENCE COLLECTION NEXT`

The hosted OLX migration is complete. PR #277 passed the full PR Checks gate and merged to `main` at `df04db549547f73d1712d609f4fd7753bc0380ad`, removing obsolete `olx-home` workflows, home-network probes, the superseded direct Edge `--dump-dom` transport and stale recovery regressions. The supported Heavy path is GitHub-hosted Windows + one reused ordinary headful Microsoft Edge browser/context.

PR #278 adds the first aggregate → canonical identity resolver. PR Checks run `34767772167` passed every gate. The resolver is deliberately precision-first and reuses only canonical OLX detail observations already returned inside the existing three-request Fresh SERP budget: **no extra provider or OLX requests are added**.

**Resolver v1 guardrails:**

- exact advertised price is mandatory;
- normalized title evidence must be strong; normalization is deterministic and only includes narrow spelling/frame cleanup such as `nitendo` → `nintendo`;
- an exact platform match or exact location match is required as corroboration; a known platform conflict rejects the candidate;
- candidates must remain inside a bounded observation-time window and the query family must agree when both sides expose one;
- exactly one canonical candidate may match; multiple plausible candidates remain unresolved/ambiguous;
- a resolved identity is stored only in `data/olx-serp-aggregate-shadow.json` with match provenance and aggregate-first → canonical lead time, and later aggregate observations preserve the identity;
- aggregate evidence still creates **0 notifications and 0 valuation requests**, never creates a synthetic Fresh listing and cannot affect BUY/WATCH scoring.

**Exact next step:** after the validated resolver lands on `main`, let normal Fresh shadow runs accumulate real resolutions/ambiguities. Manually audit the first representative sample and measure precision, false-match rate, resolution coverage and aggregate-first → canonical lead time. Do not loosen the matcher merely to increase resolution count, and do not promote aggregate evidence into valuation or alerts before the measured precision gate is satisfied.

---

# ACTION QUEUE


### OLX aggregate shadow → canonical identity resolution

**Priority:** P2 — indexed-discovery lead-time evidence
**State:** `ACTIVE — 24H CHECKPOINT PASSED; CANONICAL RESOLVER VALIDATED IN SHADOW`

The 24-hour checkpoint after PR #262 is complete. The window produced at least 18 state-changing shadow publications. In the audited normal run the Fresh lane used exactly 3/3 Scrappa requests with 0 search errors; aggregate rows remained isolated from valuation, notification state and BUY/WATCH scoring.

Observed aggregate state at the checkpoint: **4 unique leads / 33 observations** — 3DS XL 18, Wii unlocked 10, Pokémon SoulSilver DS 4, Sega Game Gear 1. Continued normal shadow runs later increased those observations without producing valuation requests or notifications. Before the resolver, all rows remained `listingId: null` / `detailUrl: null`; the signal was technically useful but identity-poor.

**Decision:** KEEP SHADOW. Do not change the slot-3 query and do not promote aggregate snippets to valuation/alerts. Resolver v1 is validated with exact price, strong normalized title, platform/location corroboration, bounded time, same-family evidence where available and a unique-candidate requirement. Collect and manually audit real resolutions/ambiguities, then quantify precision, false-match rate, coverage and lead time before any promotion discussion.

### Vinted observed-market valuation source

**Priority:** P2 — proprietary European market evidence / valuation quality  
**State:** `QUEUED — DESIGN READY; START AFTER THE ACTIVE OLX DEFECT/CHECKPOINT`

Build a first-party Vinted market-evidence layer from listings the pipeline already observes. The goal is not to pretend we know private transaction prices; the goal is to accumulate reliable **last-observed public asks + listing lifecycle evidence** and turn that into a conservative European market signal that complements PriceCharting PAL and CeX Portugal.

Core product idea:

`PriceCharting PAL + CeX Portugal + Vinted observed-market`

This is intentionally independent of Prixel. PixelCote/Prixel or another external source may later be useful for benchmarking or licensing, but the first-party ledger must remain useful without any third-party dependency.

---

# VINTED OBSERVED-MARKET ROADMAP

## Principle: evidence, not invented sold prices

Never label a disappearance from search as a confirmed sale. Use explicit terminology:

- `active` — listing is still observed as available;
- `confirmed_sold` — only when Vinted exposes explicit sold evidence that the pipeline can legitimately observe;
- `departed` — listing was previously active and later became unavailable, but sale is not proven;
- `removed_or_unknown` — deletion, moderation, inaccessible listing, ambiguous disappearance or another unsupported state.

The price stored for lifecycle evidence is **`lastObservedAskEur`**, not `soldPrice`, unless an explicit final sale price is genuinely available. Search absence alone is never enough to create a sale event.

## Phase 0 — audit and storage design

**Goal:** reuse the current Vinted state machinery before adding new requests or duplicate state.

1. Audit `vinted-listing-state.json`, detail/cache data, price-drop state and current Fresh/heavy lifecycle to identify which fields already exist: listing ID, first/last seen, price history, URL, title, platform, condition, region/edition hints and availability state.
2. Define one canonical identity key for market aggregation: exact game + platform + region + edition/variant + condition bucket where confidence permits.
3. Design bounded storage before implementation. Avoid an unbounded append-only Git log that worsens generated-data churn; prefer compact current state plus rollups/events that can be pruned or aggregated deterministically.
4. Do not expand seller/personal-data collection merely for valuation. Keep only listing/product fields required for market evidence.

**Exit criterion:** schema and retention policy are documented, deterministic and compatible with existing publication/state guards.

## Phase 1 — observation ledger in shadow mode

**Goal:** start accumulating useful history without changing alerts or valuation.

For each eligible game listing already seen by normal Vinted discovery, persist at least:

- source + listing ID;
- canonical URL;
- first seen / last seen timestamps;
- first observed ask / last observed ask;
- bounded price history or material price-change events;
- normalized title + platform;
- region / edition / variant evidence when known;
- condition bucket + confidence;
- current lifecycle state;
- identity confidence and matching provenance.

No extra high-volume polling is allowed in the first implementation. Prefer observations naturally produced by existing Vinted runs. If later status verification needs extra requests, add a separate explicit budget and measure it first.

**Exit criterion:** several weeks of stable observations can accumulate without changing BUY/WATCH/GRANDA BLAST decisions and without material Git/runtime growth.

## Phase 2 — lifecycle / departure classifier

**Goal:** distinguish useful market exits from noise.

1. Detect transitions from active to unavailable using legitimate evidence already available to the pipeline.
2. Separate explicit sold evidence from generic unavailability/deletion.
3. Require repeated or direct evidence before classifying an ambiguous listing as departed; never classify from one missing search result.
4. Detect relists where practical so a seller relisting the same copy is not counted as multiple independent market exits.
5. Freeze deterministic fixtures for each lifecycle class before using the data in aggregates.

**Required quality metric:** manually audit a representative lifecycle sample and quantify false `confirmed_sold` / false `departed` classifications.

## Phase 3 — exact game / variant / condition matching

**Goal:** make the evidence comparable rather than mixing unlike products.

Reuse the existing conservative matching philosophy from CeX/PriceCharting:

- exact platform is mandatory for high-confidence aggregates;
- PAL/European evidence is preferred and non-PAL copies must not silently contaminate PAL estimates;
- Player's Choice / Platinum / Classics / Limited / Collector / Steelbook and other material editions remain separate when they affect value;
- loose vs CIB vs new/sealed must remain distinct;
- repro/fake/custom/box-only/manual-only/parts listings are excluded from normal game-price aggregates;
- bundles are not converted into per-game prices unless component pricing is explicit and trustworthy.

Low-confidence identity remains visible for research but must not enter the high-confidence valuation sample.

## Phase 4 — Vinted market statistics

**Goal:** produce a useful reference from high-confidence evidence.

For each canonical game/variant/condition bucket, compute when sample size permits:

- observations / departures / confirmed sold count;
- 7 / 30 / 90-day median last-observed ask;
- range and preferably IQR / robust dispersion;
- median time-to-departure;
- recent sample count / liquidity indicator;
- age of newest observation;
- confidence grade based on sample size, identity quality and lifecycle evidence quality.

Do not emit a single authoritative number when the sample is thin. A title with `n=2` should expose uncertainty rather than look as trustworthy as one with `n=40`.

## Phase 5 — shadow valuation comparison

**Goal:** prove the signal before it can influence deal decisions.

Run the Vinted observed-market estimate beside, but not inside, production scoring. Compare a representative sample across:

- Vinted observed-market;
- PriceCharting PAL;
- CeX Portugal exact sell reference;
- current OLX/Vinted asks;
- manual market checks for selected high-value/priority titles.

Prioritise Zelda, GameCube, PS1/PS2, Nintendo handhelds and a mixture of common, mid-value and scarce games.

Measure:

- coverage rate;
- disagreement vs PriceCharting/CeX;
- false-match/variant contamination rate;
- stability across time windows;
- whether the signal catches obvious European overvaluation/undervaluation cases better than the current stack.

**Promotion gate:** require enough high-confidence titles and lifecycle evidence to demonstrate useful non-redundant signal. Do not promote merely because a handful of examples look good.

## Phase 6 — conservative production integration

**Initial policy:** use Vinted observed-market as a **confidence / reality-check signal**, not as a standalone BUY generator.

Safe first integration:

- when PriceCharting/CeX suggest a strong BUY but recent high-confidence Vinted evidence is materially lower, downgrade confidence or BUY → WATCH;
- when Vinted agrees with the existing valuation, increase explanatory confidence but do not inflate the reference price merely to create a deal;
- do not promote WATCH → BUY solely because the Vinted sample is high until a later validation proves this is safe;
- expose sample size, window and confidence in audit/report output so every decision remains explainable.

Only after a substantial shadow period should we consider using high-confidence Vinted medians directly in the conservative reference calculation.

## External-source side track

PixelCote is worth contacting/rechecking for an official API, feed or data licence because its product is close to this target. Prixel remains blocked without official machine-readable access / written permission. External access is **optional acceleration**, never a blocker for the first-party ledger.

Any future external provider must satisfy all of:

1. legitimate automated access / licence;
2. Vinted or other relevant European marketplace evidence;
3. exact platform/region/variant/condition fidelity;
4. sample-size/confidence transparency;
5. acceptable latency, cost and maintenance burden.

---

### OLX Fresh search latency

**Priority:** P3  
**State:** `DEPENDENT — HEAVY OPTIMIZATION EVIDENCE FIRST`

A measured Fresh run spent about 2m19s on 40 serial search requests. After heavy concurrency is proven stable, evaluate a small bounded Fresh search pool while preserving the same request budget, evidence filters and independent Fresh lane.

### Generated-data Git churn audit

**Priority:** P4  
**State:** `QUEUED — SECONDARY`

OLX publication can rewrite very large generated-data diffs and frequently rebase across `notification-state.json`. Measure checkout/commit/rebase/push cost and repository growth before changing representation or publication granularity. Preserve atomic generation, stale-generation guards and notification-ledger correctness. The Vinted observed-market storage design must account for this risk and must not introduce an unbounded raw-history file by default.

---

# OLX TIMING BASELINE — COMPLETE

Instrumentation PR #218 (`317a685b33ccd9b4b521defe8359c15b28b8dfd8`) added observation-only timings for `search`, `detail`, `visual`, `core`, `postprocess`, `cex`, and `publish`. Request budgets, pacing, retries, ordering and concurrency remained unchanged during all baseline samples.

### Sample 1 — manual full production run

Run `34487854171` / job `102906645155`:

- search: **270,887 ms**, request time 198,602 ms, 100/100 calls, `maxConcurrent=1`;
- detail: **148,830 ms**, request time 68,366 ms, 90/90 calls, `maxConcurrent=1`, 90 successes, 0 failures, 6,776 deferred;
- visual: **114,571 ms**, 33/33 completed, 231 deferred;
- core: **536,368 ms**;
- postprocess: **523 ms**;
- CeX: **5,864 ms**;
- publish: **9,133 ms**;
- `searchErrors`: empty.

### Sample 2 — normal external-scheduler run

Run `34507886564` / job `102974454632`:

- search: **324,819 ms**, request time 252,507 ms, 100/100 calls, `maxConcurrent=1`;
- detail: **180,224 ms**, request time 99,778 ms, 90/90 calls, `maxConcurrent=1`, 90 successes, 0 failures, 6,771 deferred;
- visual: **49,131 ms**, 26/26 completed, 262 deferred;
- core: **556,226 ms**;
- postprocess: **539 ms**;
- CeX: **5,739 ms**;
- publish: **9,216 ms**;
- `searchErrors`: empty.

### Sample 3 — normal external-scheduler run

Run `34574128594` / job `103182640620`:

- search: **286,883 ms**, request time 214,626 ms, 100/100 calls, `maxConcurrent=1`;
- detail: **151,467 ms**, request time 70,998 ms, 90/90 calls, `maxConcurrent=1`, 90 successes, 0 failures, 7,134 deferred;
- visual: **52,996 ms**, 52/52 completed, 97 deferred;
- core: **493,324 ms**;
- postprocess: **388 ms**;
- CeX: **7,894 ms**;
- publish: **8,559 ms**.

### Baseline summary

Across the three comparable runs:

- search median **286,883 ms**, range **270,887–324,819 ms**;
- detail median **151,467 ms**, range **148,830–180,224 ms**;
- serial search + detail median **438,350 ms (~7m18s)**, range **419,717–505,043 ms (~7.0–8.4 min)**;
- visual median **52,996 ms**, range **49,131–114,571 ms**;
- core median **536,368 ms**, range **493,324–556,226 ms**;
- postprocess median **523 ms**, range **388–539 ms**;
- CeX median **5,864 ms**, range **5,739–7,894 ms**;
- publish median **9,133 ms**, range **8,559–9,216 ms**.

All three runs had **100/100 search calls, 90/90 detail calls, zero detail failures, empty `searchErrors`, and `maxConcurrent=1` for both search and detail**. Serial HTTP was therefore confirmed as the dominant processing bottleneck before the 2-worker change.

---

# BLOCKED / WAITING FOR EVIDENCE

### Prixel automated valuation access

**Priority:** P4 — optional external dependency  
**State:** `BLOCKED — NEEDS OFFICIAL API / WRITTEN DATA-USE PERMISSION`

Issue #223's read-only spike found useful European completed-sale signal, condition buckets, region separation and confidence/liquidity metadata, but no documented public API or supported bulk export. Prixel's public legal terms require prior written authorization for reproduction/publication/adaptation of site content. Do **not** add scraping, browser automation, private-endpoint access or production caching from the public site. Re-open integration work only if Prixel provides an official machine-readable interface or explicit written permission covering automated lookup and caching. See `docs/PRIXEL_SPIKE.md`.

### Pre-valuation visual-bundle deep-discovery signal

**Priority:** P4  
**State:** `BLOCKED — NEEDS REAL MISSED/DELAYED PRODUCTION FIXTURE`

When evidence appears, preserve listing ID plus Fresh/review/visual/valuation timestamps and freeze the smallest deterministic regression before changing behavior. Do not increase visual budgets speculatively or weaken GRANDA BLAST / `blockingAutomatedValuation` / authenticity / packaging safeguards.

### CeX `no accepted match` audit

Wait for a real offered target producing a genuine no-accepted-match result, and prove the intended exact CeX product exists before changing matcher behavior.

### Dragon Ball Z: Budokai Tenkaichi 3 PS2

Visual evidence identifies the marketplace copy as Platinum, but edition metadata is not yet safely transported into the bundle CeX lookup target. Do not relax the matcher until edition transport is safe and tested.

### GBA SP / `GBA Consolas`

Need a genuine production console fixture.

### Wii / `Wii Consolas`

Need a genuine production fixture isolating category mapping from model/variant/residual differences.

### Future fast-lane filter changes

Add filters only from a real observed leak with positive controls proving valid games/bundles remain eligible.

---

# CURRENT BASELINE / INVARIANTS

- `docs/ROADMAP.md` is the single source of truth; before changing `NEXT ACTION`, check open issues, open PRs and running/queued workflows. Keep exactly one active next action.
- Issue #230 is closed. PR #276 and production run `34765216924` proved the normal OLX Heavy path on GitHub-hosted Windows with one reused ordinary headful Microsoft Edge browser/context; PR #277 then removed the obsolete `olx-home` recovery/diagnostic surface. The home desktop is no longer required for production OLX runs.
- Normal OLX Heavy request budget remains 100 searches, detail ceiling 90, search pacing 700 ms, detail pacing 900 ms and default detail concurrency 2.
- The permanent Heavy architecture is **GitHub-hosted Windows + one reused headful Microsoft Edge browser/context per run**. Full-budget transport evidence includes run `34762683930` with 100/100 searches, 0 search errors, 2,182 direct links and 89 usable details plus one terminal HTTP 410 Gone listing, followed by production run `34765216924` with 100/100 searches, 0 search errors and 90/90 detail successes. Terminal 404/410 churn is not a transport failure.
- Headless hosted browser evidence remains negative; ordinary headful Edge with browser-native identity is positive. Do not generalize the headless result to headful.
- Hosted browser reuse matters: launching a new Edge per request was unstable at scale; one reused ordinary browser/context is the validated architecture.
- Block-page validation must use visible/title evidence rather than arbitrary tokens inside raw application HTML. Normal OLX pages containing `forbidden` in scripts/content must not be rejected, while visible Human Verification, CAPTCHA and explicit access-denied pages continue to fail closed.
- No proxy, VPN/IP rotation, runner rotation as an avoidance strategy, custom/fake User-Agent, header spoofing, stealth fingerprint masking, private endpoints or CAPTCHA bypass.
- Hosted Fresh remains the independent Scrappa/Google SERP lane: exactly 3 provider queries every 30 minutes for scheduled recovery, with aggregate slot-3 evidence shadow-only. Aggregate rows cannot notify, score or request valuation.
- PR #262's 24-hour aggregate checkpoint is complete: 4 unique leads / 33 observations, 0 aggregate valuation requests and 0 aggregate notifications. PR #278 adds shadow-only canonical identity resolution without extra requests; promotion remains blocked pending manual precision/false-match/lead-time evidence.
- Vinted visual budget starvation (#264) and visual-only same-run valuation (#268) are fixed and production-validated. Existing Vinted request/visual/CeX ceilings remain unchanged absent new evidence.
- OLX Heavy detail production default remains 2 workers with safety cap 3; all retries share pacing/budget gates and output/cache/failure ordering remains deterministic.
- `cex-shared-state` remains a correctness invariant. Marketplace PriceCharting HTTP budget remains 0 in the normal marketplace hot path. Marketplace Reality Check remains downgrade-only (`BUY → WATCH`).
- PSP remains excluded. Ordinary console-only hardware is suppressed from interesting alerts unless collectible/special; mixed console+games bundles need games-alone deal evidence unless safe GRANDA BLAST criteria already apply.
- Generated-output publishers retain stale-generation guards and semantic notification-ledger conflict handling. An empty, truncated or unindexed catalog read is never evidence of product absence.

---

# RECENTLY COMPLETED

### OLX GitHub-hosted Heavy migration and self-hosted cleanup / PR #276 + PR #277

**Decision:** `COMPLETED`  
**Migration merge:** PR #276 -> `9c8317244728d841c63197e439c7acd7491bdf7d`; final PR Checks run `34765105632` green.  
**Production proof:** hosted Heavy run `34765216924` completed 100/100 searches, 0 search errors, 2,174 direct links, 90/90 details, CeX/post-processing and publication successfully.  
**Cleanup merge:** PR #277 -> `df04db549547f73d1712d609f4fd7753bc0380ad`; PR Checks run `34767363363` green.

The supported OLX Heavy transport is now GitHub-hosted Windows with one reused ordinary headful Edge browser/context. The always-on `olx-home` dependency, obsolete home probes/workflows and superseded direct Edge `--dump-dom` recovery path are removed. No production request budgets, concurrency, pacing, scoring or notification behavior were increased by the migration/cleanup.

### Vinted visual-only discoveries into same-run valuation / issue #268 — fixed and production-validated

**Decision:** `COMPLETED`  
**Merge:** PR #269 -> `df4a4121bd0c04ee237c106c692d70ad7685e888`; PR Checks #476 passed.  
**Production validation:** normal Vinted Retro Search run #119 (`34744986943`) completed successfully on 2026-09-13. Budgets stayed at search 6, detail 1, visual 6 listings / 10 API calls / 180 seconds, CeX 40 and marketplace PriceCharting HTTP 0. The visual stage selected 6 from 1 detail-backed + 123 fresh-thumbnail inputs, completed 3 analyses, recorded 1 per-listing timeout and promoted **2 visual-only discoveries** into the same review generation: the €65 GameCube Donkey Kong/Bongos whole lot (`9964067076`) and €54.99 Zelda: A Link to the Past SNES (`9971214989`). Downstream CeX valuation evaluated 2 Vinted report listings with 4 queries / 4 requests and 0 errors; the shortlist was 0/2 Watch-or-better and 0 globally notifiable. This closes the stranded-visual-discovery defect; the single timeout does not justify increasing budgets from this sample.


### Vinted visual/deep evaluation budget starvation / issue #264 — fixed and production-validated

**Decision:** `COMPLETED`  
**Merge:** PR #266 -> `d2800e287a8022e8517c16a172dd213503f63388`; PR Checks #474 passed.  
**Production validation:** Vinted Retro Search run #117 (`34713888382`) completed successfully on 2026-09-12. Production used the intended 6-listing / 10-API-call / 180-second caps. Across 206 eligible visual inputs, 6 were selected and 3 completed with 0 listing timeouts. Priority telemetry selected Zelda NES 1, other Zelda 2, GameCube 1, PS1/PS2 1 and bundle 1; completed discoveries included Zelda NES and a GameCube whole lot. The downstream shortlist produced 0 Watch-or-better / 0 globally-notifiable listings in that run. The protected-selection starvation defect is therefore closed; the newly exposed downstream promotion gap is tracked separately as #268.


### OLX saved-search Android push probe / PR #248 — rejected

**Decision:** `CLOSED WITHOUT MERGE — NOT VIABLE FOR NEAR-REAL-TIME DISCOVERY`  
**Evidence:** real-device OLX saved-search notifications are aggregated daily and only indicate that there may be listings of interest, rather than sending one push per listing with a stable listing identifier/link.

The local Android notification listener experiment therefore fails its promotion gate. It remains useful historical evidence, but it must not be treated as an active recovery path or blocker. No production behavior was changed.

### OLX Fresh keyboard accessory safety gate / PR #247 + PR #249

**Validation:** production run `34638029794` green after the missing publisher-trigger path was fixed.  
**Incident:** issue #230 remains open because direct OLX/Heavy access is still unavailable.

Added `teclado` / `keyboard` to the obvious accessory-only Fresh filter while preserving legitimate game/console/bundle mentions, then corrected the workflow path trigger so the intended automatic post-merge gate actually ran. The live gate stayed at 3 Scrappa provider requests / 0 direct OLX requests, produced 0 globally-notifiable items and completed Fresh publication plus isolated valuation successfully. Historical notification state for `IDyQ6QX` is intentionally retained.

### OLX SERP recall / index-delay shadow measurement / PR #246

**Merge:** `b1b08afa63cf7b9a6d22bae57338df83335a9742`  
**Validation:** PR Checks green; first post-merge production run `34632626599` / publish job `103372884320` green.  
**Incident:** issue #230 remains open because direct OLX/Heavy access is still unavailable.

Added bounded 14-day / 3000-listing SERP observation state, provider age/date provenance, query-family overlap and directional historical comparison without changing discovery traffic. First production audit correctly emitted `exactRecallPercent: null`, status `collecting`, historical direct profile and provider-age metrics. The same gate exposed the subsequent keyboard false-notification defect now closed by PR #247/#249's validated safety gate.

### OLX indexed SERP Fresh recovery / PR #241

**Merge:** `c708e0802c083088a34965d969ca372423996353`  
**Validation:** PR Checks #380/#387 green; post-merge production run `34626002137` / job `103351141221` green.  
**Incident:** issue #230 remains open because direct OLX/Heavy access is still unavailable.

Restored OLX Fresh discovery without direct OLX traffic through the existing Scrappa/Google Search access. Production used exactly 3 provider requests, returned 7 parser-visible cards / 2 evidence-backed candidates, published 1 new listing and pushed on attempt 1. The path preserves card filters, dedupe and the global notification ledger and runs every 30 minutes while the direct-source incident remains active.

### Emergency 30-minute OLX Fresh cadence / PR #239

**Merge:** `972f2039d7454a9984e9288025a4c56486513360`  
**Validation:** PR Checks #363 — green.  
**Production result:** post-merge run `34622880314` correctly exercised direct category-only mode but failed closed because all three then-configured narrow subcategories returned 403.

Made Fresh independent of the roughly two-hour Heavy trigger cadence during the active incident. Scheduled/post-merge runs skipped known-blocked normal-search probes and used direct category-card discovery at that stage; the first live run exposed that the narrow category targets were unsuitable and directly led to the subsequent diagnosis and SERP recovery work.

### OLX Fresh bounded category-card fallback / PR #238

**Merge:** `f378ab643b1b5dca0c0fc0249005f5e864d21032`  
**Validation:** PR Checks #360/#361 — green.  
**Incident:** issue #230 remains open; this direct category fallback was later superseded for scheduled recovery by PR #241's SERP lane.

Added `scripts/run-olx-fresh.mjs` as the independent Fresh recovery/fallback orchestrator. It preserved the existing 3 normal-search probes and normal search authority, but on total probe failure could route Fresh through configured queryless public videogame category pages. The category adapter reused the existing search-card parser and Fresh publisher/evidence/state path, kept the existing 40-request ceiling, added no detail/CeX/PriceCharting/visual work, left Heavy untouched, and preserved fallback behavior on source-specific push regeneration.

### OLX access-surface diagnostic / PR #237

**Merge:** `f06549911c81b26b820b3ec3498480d824ef3f2f`  
**Validation:** PR Checks #356/#359 — green.  
**Incident:** issue #230 remains open; diagnosis narrowed the failure to specific public surfaces.

A temporary branch-scoped four-GET matrix used the exact current production request identity from a GitHub-hosted `westus2` runner. Homepage returned 403, the Nintendo videogames category returned 200, canonical `/ads/q-gamecube/` search returned 403, and a live GameCube detail page returned 200. This disproved both a global hosted-runner block and a blanket detail-page block. The temporary diagnostic script/workflow hook were removed before merge.

### OLX bounded recovery circuit / PR #234

**Merge:** `b67049104b7eb57ea5a0a674175927667d105aff`  
**Validation:** PR Checks #351 — green.  
**Incident:** issue #230 remains open.

Added a 3-request preflight probe to both OLX lanes so a persistent source outage stops before Heavy detail/visual work or Fresh publication. The probe consumes, rather than increases, existing request ceilings. Request shape, headers and access-control behavior remain unchanged.

### OLX total-source outage fail-closed mitigation / PR #232

**Merge:** `701149b0112e9e79df3148cfc1049241896e31f0`  
**Validation:** PR Checks #348/#349 — green.

Added a shared OLX search-health classifier and fail-closed gates so a run where every attempted discovery request fails can no longer masquerade as an empty market. Heavy stops before downstream enrichment/publication; Fresh stops before feed or notification-ledger mutation. Successful empty responses and partial failures remain valid.

### Prixel European valuation spike / issue #223

**Research:** `docs/PRIXEL_SPIKE.md`  
**Decision:** `NO-GO FOR AUTOMATED INTEGRATION WITHOUT OFFICIAL ACCESS`

Prixel is a credible European cross-check: its published methodology uses completed sales from European marketplaces, separates Loose/CIB/New and regions, and exposes stability/recent-sales warnings that could improve confidence handling. A small PAL sample shows meaningful, non-redundant differences from PriceCharting. However, no documented public API/supported export was found, and the site's legal terms require prior written authorization for reuse/publication/adaptation. Keep Prixel manual/research-only; do not scrape or depend on undocumented endpoints. If official access is offered later, run a larger 20–30-title exact platform/region/edition/condition validation before proposing production code.

### Bounded OLX heavy-detail concurrency / PR #227

**Merge:** `d9bea8c926e975d4f1b9a9154c2aed46e97ae6ea`  
**Validation:** PR Checks #343/#344 — green.

Introduced two-worker heavy-detail fetching behind one shared start-rate limiter without increasing request budgets or retry limits. Added async attempt gates so retries obey the same pacing, kept cache/result/failure state deterministic despite response-order changes, left search/Fresh/shared-state ownership unchanged, and added regression coverage for worker bound, global pacing, budget safety and out-of-order completion.

### Games-only console alert policy / PR #225 / issue #222

**Merge:** `8c329e9eb038a1d2654d5429c1ae27560ba6ebb8`  
**Validation:** PR Checks #339/#340 — green.

Added shared marketplace buyer-profile classification and notification enforcement, bumped Deal Score to v4, suppressed ordinary console-only and low-value mixed-console alerts, preserved games-alone and safe GRANDA BLAST overrides, preserved special/collectible hardware, and added deterministic regressions around the real GameCube + controller + two common games ~€70 incident. Issue #222 closed automatically on merge.

- **OLX timing baseline:** 3 comparable pre-change production samples confirmed serial HTTP as the dominant wall-clock bottleneck.
- **PR #218:** OLX production phase instrumentation, validated by PR Checks #333/#334.
- **PR #217:** throughput sequence established: instrument → baseline → bounded heavy detail concurrency → post-change measurement → Fresh optimization.
- **PR #215 / issue #211:** Vinted authoritative platform precedence / fail-closed Zelda provenance.
- **PR #214 / issue #212:** description-aware marketplace evaluation for broken/parts-only listings.
- **PR #210 / issue #195:** OLX non-PAL region filtering.

Git/PR history is the archive. **This file is the live plan.**