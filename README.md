# Vinted Retro Search

> **What should be done next?** Open [`docs/ROADMAP.md`](docs/ROADMAP.md). It is the single operational source of truth for the current next action, prioritized actionable queue, blocked items, and durable invariants.

Deal-hunting utility for retro games in Portugal. It collects Vinted and OLX listings, filters obvious noise, spends detail/valuation requests on the most useful candidates, compares asking prices with CeX Portugal and PriceCharting, ranks deals, resurfaces meaningful price drops, and persists human feedback between runs.

Searches cover every supported console equally: there are no dedicated Zelda, lot or console searches (#42). PSP is excluded. Any new Vinted game that looks cheap against the local CeX catalog is valued against live CeX data and can raise a 🔥 alert (#44).

## Final architecture

`COLLECT → NORMALIZE → FILTER → PRE-SCORE → QUEUE → DETAIL → VALUE → DEAL SCORE → ALERT → FEEDBACK`

| Stage | Responsibility | Main implementation |
|---|---|---|
| **COLLECT** | Fetch current marketplace listings within hard request budgets. | `search-vinted.mjs`, `search-with-retry.mjs`, `search-olx.mjs` |
| **NORMALIZE** | Convert source-specific data into stable listing shapes and separate offered inventory from wanted/trade text. | marketplace collectors, `semantic-listing-parser.mjs` |
| **FILTER** | Reject obvious accessories, packaging, unsupported platforms, ignored listings/sellers and other low-value noise before expensive work. | Vinted/OLX filters, `feedback-integration.mjs` |
| **PRE-SCORE** | Apply cheap objective priority before details: target group, bundle/console signals, source confidence and price context. | `triage.mjs`, OLX triage, `vinted-review-queue.mjs` |
| **QUEUE** | Persist deferred Vinted review work and apply bounded aging/fairness so useful medium-priority candidates cannot starve forever. | `vinted-review-queue.mjs`, `vinted-review-version.mjs` |
| **DETAIL** | Fetch scarce item details only after early rejection/ranking. Vinted reuses its direct-browser detail cache; OLX reuses page-detail cache. | `enrich-new-versioned.mjs`, OLX detail collection |
| **VALUE** | Match offered items to CeX Portugal and PAL PriceCharting references, infer loose/CIB/new condition and build a conservative reference. | `enrich-cex-semantic.mjs` → `enrich-cex.mjs`, `marketplace-valuation.mjs`, `marketplace-pricecharting-cache.mjs` |
| **DEAL SCORE** | Produce deterministic 0–100 ranking plus `🔥 GRANDA BLAST`, `🔥 Strong Deal`, `👀 Watch` or `Pass`. | `deal-score.mjs` |
| **ALERT** | Write current review surfaces and resurface meaningful price drops. The CeX Value Scout independently surfaces CeX-vs-PriceCharting opportunities. | `data/*review*`, price-drop outputs, `cex-value-scout.mjs` |
| **FEEDBACK** | Human decisions become durable input to the next run; explicit suppression wins over seen state and price-drop resurfacing. | `config/feedback.json`, `feedback-state.mjs`, `feedback-integration.mjs` |

### Semantic listing handling

Marketplace text can contain both an item for sale and an item the seller wants in exchange. The shared parser recognizes explicit wanted/trade language including Portuguese, English, French, Italian and Spanish forms such as `troco por`, `procuro`, `compro`, `Wanted:`, `looking for`, `échange contre` and `cerco`.

Wanted-only listings are excluded from valuation. Mixed sale/trade listings are valued only from the offered text. Product titles such as **Need for Speed: Most Wanted** and **Wanted: Dead** are protected from false wanted-intent detection.

## Valuation rules

CeX Portugal enrichment uses the public search endpoint `https://search.webuy.io/1/indexes/*/queries` with the `prod_cex_pt` index. No CeX secret is required.

For accepted CeX matches the pipeline keeps:

- `sellPrice` — primary Portugal customer-sale reference;
- `cashPrice` — CeX cash liquidity reference;
- `exchangePrice` — CeX voucher liquidity reference.

PriceCharting matching uses PAL pages where a PAL platform mapping exists and selects the reference that matches inferred condition: **Loose**, **CIB** or **New**. Marketplace valuation requires full coverage for bundle totals.

The conservative realizable reference is:

- the lower of CeX sell and the selected PriceCharting reference when both have full usable coverage;
- CeX sell when CeX alone has full accepted coverage;
- unavailable when the listing has PriceCharting-only evidence.

PriceCharting-only evidence can still be useful for review, but it is not treated as a realizable Portugal reference and cannot by itself justify a `GRANDA BLAST` classification. CeX cash/voucher support liquidity assessment but never replace the conservative sale reference.

## Feedback state

`config/feedback.json` is the versioned, human-maintained source of truth for listing feedback, ignored sellers, wanted targets and acquisitions. Listing keys are canonical `<source>:<listingId>` values.

Listing statuses:

- `acquired`, `ignored`, `rejected`, `sold`, `notInterested` — suppress the exact listing;
- `watch` — keep the listing visible/reviewable.

Seller feedback is independent and can mark a canonical source/seller as `ignoredSeller`. Wanted targets use explicit stable IDs/mappings; acquiring one target must not disable broad platform searches by fuzzy matching.

Suppressed listings are filtered early enough to avoid unnecessary detail/CeX/PriceCharting work, are removed from the persistent Vinted review queue, and are not resurrected by price drops. If suppression is later removed or changed to `watch`, the listing can become reviewable again.

## Workflows and budgets

### Vinted Retro Search

> **Status: ACTIVE — DIRECT PROVIDER VALIDATED.** Normal external-scheduler run #131 / Actions `35068025938` completed end-to-end on 2026-09-16 using the first-party browser provider for both discovery and detail, published Fresh and heavy outputs, and used zero Scrappa requests/credits. Scrappa is not part of the normal Vinted path.

**Since 2026-12-02 (public repository):** Vinted runs from the native GitHub cron `20 7-23 * * *` — hourly at :20 from 07 to 23 UTC. The external scheduler is optional; manual dispatch still works. The text below describes the earlier private-repository cadence.

The primary production clock is an external scheduler dispatch at **07:20 and 19:20 UTC**. GitHub Actions retains `50 7,19 * * *` at **07:50 and 19:50 UTC** only as a 30-minute-late fallback. Manual `workflow_dispatch` remains supported and defaults to a forced run. There is deliberately no push-triggered Vinted scan.

Successful external/manual production runs persist `data/vinted-production-run.json`. A same-slot external retry deduplicates only against a valid successful production run for that slot; a prior-slot success never suppresses the next slot. The native fallback skips when successful external/manual state covers its current slot. Missing, invalid, stale, failed, or future state, a newer failed/cancelled dispatch, and an unavailable Actions API all execute conservatively so deduplication cannot lose a scan.

Production and manual live-run budgets remain:

- 6 direct-browser catalogue navigations maximum per run;
- 1 direct-browser item-detail navigation maximum per run;
- 40 new CeX queries maximum, with a 24-hour freshness TTL;
- 0 marketplace PriceCharting HTTP attempts per run; valuation uses the local PAL catalog plus read-only legacy cache fallback.

Vinted discovery rotates the configured searches under the fixed budget rather than running every query on every execution. Operational details are in [`docs/workflow-status.md`](docs/workflow-status.md).

The persistent detail queue keeps at most 300 candidates by retention tier and objective priority. Queue age breaks equal-priority storage ties and provides the existing bounded fairness bonus for detail selection; an old lower-priority candidate cannot evict a higher-priority fresh lead merely through accumulated deferrals.

### OLX Retro Search

**Since 2026-12-02 (public repository):** OLX runs from the native GitHub cron `23 2-23/3 * * *` — every 3 hours at :23. The text below describes the earlier cadence.

OLX production is externally dispatched at **05:23, 11:23, 17:23 and 23:23 UTC**. `.github/workflows/olx-search.yml` retains GitHub-native recovery checkpoints at **11:53 and 23:53 UTC**; each runs a Linux policy gate and only starts the Ubuntu 24.04 Heavy with Xvfb and headful Edge when recovery is required. It supports forced manual runs and conservatively executes when the corresponding external production state is missing, stale or failed. There is deliberately no push-triggered OLX production scan.

OLX fetches use explicit timeout plus retry/backoff. Each Heavy has a **38-query selection limit** and a separate **60-request HTTP ceiling**: searches with configured priority **≥120** are always selected, while 16 lower-priority searches rotate deterministically by six-hour slot from the current 40-search pool. First-page coverage therefore leaves up to 22 requests for depth; existing pagination ordering gives strategic full-page searches their page two before lower-priority depth (unless an earlier page terminates). The workflow allows up to 90 detail fetches per run and reuses the OLX detail cache. Marketplace valuation may select up to **80 listings per run** so CeX cache hits and local work do not waste capacity, while live CeX HTTP remains hard-capped at **40 new queries** and marketplace PriceCharting HTTP remains **0**. Selected work that still requires CeX after the live-request budget is exhausted is deferred safely for a later run.

### CeX Value Scout

`.github/workflows/cex-value-scout.yml` is scheduled six times per day at **01:40, 05:40, 09:40, 13:40, 17:40 and 21:40 UTC** (`40 1,5,9,13,17,21 * * *`), keeping the scheduled gap at four hours across the full 24-hour day. Manual runs remain supported and there is deliberately no push-triggered CeX production scan. It scans an explicit allowlist of supported **game** categories, excluding controller/accessory/console categories and applying a second title-level peripheral guard.

The Value Scout resolves PriceCharting against the local PAL catalog and performs **zero PriceCharting HTTP requests** during normal production scans. Its local miss/coverage report is reused when CeX identity plus the PriceCharting main catalog/supplement fingerprint is unchanged, while any relevant identity/catalog change forces a full recompute. The versioned CeX reference catalog keeps all valid **web-visible** game products, including currently out-of-stock products, so other consumers can still use CeX sell/cash/voucher prices as references. Scout BUY/WATCH evaluation and marketplace local-first valuation remain **online-stock only**. `Switch 2` remains excluded until it has an explicit supported valuation mapping rather than being treated as ordinary Switch.

Shared CeX/PriceCharting state writers are serialized through the `cex-shared-state` job concurrency group with `cancel-in-progress: false` and `queue: max`: Vinted's heavy `enrich` job, OLX heavy search, and the CeX Value Scout. Vinted's fast `discover` job uses its separate `vinted-fresh-discovery` lane and publishes Fresh before heavy CeX work; the independent OLX Fresh lane likewise does not wait on `cex-shared-state`. Pending shared-state writer jobs are retained up to GitHub's queue limit instead of a newer contender replacing the single pending job. This is a retention guarantee, not a guarantee of strict dispatch-time execution ordering.

## Configuration

- `config/searches.json` — Vinted search/query rotation and target metadata.
- `config/olx-searches.json` — OLX search definitions and priorities.
- `config/feedback.json` — persistent listing/seller/target/acquisition feedback.

Vinted does not use Scrappa. `SCRAPPA_API_KEY` is retained only for the deliberately manual OLX SERP recovery fallback and must exist only as a GitHub Actions secret; never commit it to the repository.

## Canonical scripts

The active CeX implementations have definitive, unversioned filenames:

- `scripts/enrich-cex.mjs` — marketplace CeX enrichment core;
- `scripts/enrich-cex-semantic.mjs` — live semantic guard/entrypoint around the enrichment core;
- `scripts/cex-value-scout.mjs` — CeX Portugal vs PriceCharting Value Scout.

Obsolete `enrich-cex-v2/v3` and `cex-value-scout-v2` paths have been removed. `test-canonical-script-paths.mjs` prevents those stale names from returning to package/workflow entrypoints.

## Versioned operational state

GitHub Actions runners are stateless, so selected state under `data/` intentionally remains committed. Removing all caches would cause old listings to become new again or unnecessarily repeat paid/rate-limited requests.

The full policy is documented in [`docs/data-policy.md`](docs/data-policy.md). In short:

- durable seen histories remain versioned and are **not** arbitrarily capped by item count;
- Vinted Item Details remain cached so the one-navigation detail budget is not wasted on repeated pages;
- OLX detail cache entries expire from the repository after 30 days;
- marketplace CeX query cache entries expire after 7 days;
- shared PriceCharting cache entries untouched for 180 days may be removed;
- current JSON/Markdown review/report snapshots remain versioned;
- retired one-off snapshots are removed from the current tree and remain recoverable through Git history.

Retention is implemented by `scripts/prune-operational-state.mjs` and runs from the normal pipeline entrypoints.

## Main outputs

### Vinted

- `data/latest.json` / `.md` — current normalized broad-search snapshot;
- `data/new.json` — newly surfaced broad-search listings;
- `data/candidates.json` / `.md` — mechanically triaged candidate context;
- `data/new-candidates.json` / `.md` — current new candidate queue;
- `data/new-review.json` / `.md` — preferred detail-validated daily review surface;
- `data/review.json` / `.md` — on-demand manual backlog recovery/sweep output (not a valuation input);
- `data/seen.json` — durable seen history;
- `data/detail-cache.json` — Vinted direct-browser Item Details cache;
- `data/vinted-review-queue.json` — persistent deferred review queue when backlog exists.

### OLX

- `data/olx-candidates.json` / `.md` — current candidate context;
- `data/olx-new-review.json` / `.md` — preferred new OLX review surface;
- `data/olx-price-drops.json` / `.md` — meaningful price-drop events;
- `data/olx-seen.json` — durable listing/price history;
- `data/olx-quality-seen.json` — refinement state;
- `data/olx-detail-cache.json` — retained OLX detail cache.

### CeX / PriceCharting

- `data/cex-review.json` / `.md` — marketplace valuation/ranking output for current Vinted and OLX review items;
- `data/cex-cache.json` — shared marketplace CeX query cache;
- `data/cex-value-cache.json` — shared PriceCharting result + FX cache;
- `data/cex-value-scout.json` / `.md` — current CeX-vs-PriceCharting opportunity report.
- `data/reference/cex-lookup/manifest.json` + `<platform>/<bucket>.json` — derived lightweight CeX price lookup. Each shard contains only product identity, sell/cash/voucher prices, online flag and direct CeX URL; it is regenerated from the complete `cex-pt-catalog.json` and is not a second source of truth.

## Local usage

Requires Node.js 20+.

```bash
# Full Vinted pipeline (direct browser provider; Microsoft Edge + playwright-core required)
npm run search

# OLX pipeline
npm run search:olx

# Mechanical Vinted triage only
npm run triage

# Enrich the current Vinted detail queue through the direct browser provider
npm run enrich:new

# CeX/PriceCharting marketplace enrichment only
npm run enrich:cex

# CeX Value Scout
npm run scout:cex

# Bounded CeX lookup: reads manifest + one small platform/initial shard, never the full catalog
npm run lookup:cex -- --platform PS1 --title "Tombi"

# Apply all operational cache retention policies
npm run prune:state

# Offline syntax/regression suite
npm run check
```

Candidate triage and automated valuation are intentionally conservative. A candidate is an item worth reviewing, not an automatic buy recommendation. Low-confidence matches, edition/region/completeness ambiguity, authenticity risk, marketplace fees and actual resale liquidity still matter before purchasing.

### Vinted detail cache

`npm run enrich:new` is the single supported Vinted detail-enrichment path. It merges new candidates into the bounded persistent queue, applies fairness/retention, reuses `data/detail-cache.json`, and spends only the configured direct-browser detail budget. The former Scrappa-only manual sweep and its `data/review.*` snapshots are retired; Git history preserves them for archaeology.
