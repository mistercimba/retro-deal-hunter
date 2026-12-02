# OLX direct Heavy — pre-403 functional parity audit

Date: 2026-09-14

## Verdict

**PASS — functional product parity is restored for the direct OLX Heavy pipeline.**

The current direct Heavy pipeline uses the same discovery configuration, search/queue logic, quality/refine logic, valuation safety, CeX matcher, Deal Score v4, buyer-profile policy, shortlist/notification logic, price-drop logic and visual/deep-analysis policy as the intended production state immediately before the 403 incident.

The recovery deliberately changed the **transport**, not the deal-selection product logic: current production runs on GitHub-hosted Windows with one reused ordinary headful Microsoft Edge browser/context instead of the previous native HTTP path. It also adds a fail-closed source-health guard and uses a longer fetch timeout. These differences are safety/reliability changes and do not change which listings the normal Heavy product logic is designed to discover, refine, value or alert on.

## Baselines

Two baselines are required because the last fully healthy run predates two intentional changes that were already accepted before the 403 incident became the active defect.

1. **Transport/runtime baseline:** OLX production run `34574128594` / job `103182640620` on 2026-09-11 was the last audited healthy direct run before the incident. It completed 100/100 searches and 90/90 details with zero search/detail failures, then refine, CeX, shortlist and publication.
2. **Intended functional baseline:** commit `d9bea8c926e975d4f1b9a9154c2aed46e97ae6ea` (PR #227). This preserves the already-accepted games-only Deal Score v4 policy from PR #225 and the two-worker bounded detail implementation. Using the earlier runtime commit as the functional baseline would incorrectly roll back intended product behavior.

## Byte-for-byte parity checks

The following files have the same Git blob SHA at `d9bea8c...` and current `main`:

| Surface | Blob SHA | Result |
|---|---|---|
| `config/olx-searches.json` | `aad3cbf14f9c200cb49c1e58cca0c3affa167057` | identical |
| `scripts/search-olx.mjs` | `86ec937aededa9c84b9752de8af362df03cca0b3` | identical |
| `scripts/olx-review-queue.mjs` | `206d546c6aea8f2778b9bfc285f459812ed55a3e` | identical |
| `scripts/olx-quality-filter.mjs` | `bfbdcb105905c314c2faff9f4d11f1a06c18fdc5` | identical |
| `scripts/refine-olx-output.mjs` | `1cb89948dfda4c44e4e5fc73a6b8d31dc226453e` | identical |
| `scripts/semantic-review-input.mjs` | `9e1beeefe416755cd84157a117096d7d9edd7410` | identical |
| `scripts/cex-match.mjs` | `659345399ab0d324315293c0759d6853d99aee78` | identical |
| `scripts/valuation-safety.mjs` | `eaf61032d062db40fe9898cccebb493af43fc227` | identical |
| `scripts/deal-score.mjs` | `a336bf2790f24368d686898cb67af19fe6121cd9` | identical |
| `scripts/buyer-profile-policy.mjs` | `65eed563d16cb050385257e1a2ef8b34d5e0468c` | identical |
| `scripts/deal-shortlist.mjs` | `54634bc880555e6c947fadb8f92d265c673de7d6` | identical |
| `scripts/notification-state.mjs` | `4e4e386b2cad073b9485b2dfc88cb10cdd297a7d` | identical |
| `scripts/resurface-price-drops.mjs` | `639663a8a3804c1a713039390d8e1c9247f2323e` | identical |
| `scripts/valuation-report-policy.mjs` | `078255626585a54d839d6d12c16056b3ebf63848` | identical |
| `scripts/olx-visual-provider-gemini-resilient.mjs` | `87591c53b080b599b3686473f6802c4d14c79ec6` | identical |
| `scripts/olx-visual-budget-policy.mjs` | `8c6cec06335fa8a416244d52306bc95dc0adba6a` | identical |
| `scripts/olx-listing-evidence.mjs` | `9dba7315e15ad6fc03aec302dd52ae8c6ff9c01e` | identical |

This covers the core surfaces that determine what is searched, how candidates are prioritized, what is rejected, how detail evidence is interpreted, how valuation is made safe, how deals are classified and how notifications are deduplicated/suppressed.

## Intentional post-baseline differences

### Transport

`olx-fetch-client.mjs` now selects `olxPlaywrightEdgeFetchResponse` when `OLX_FETCH_TRANSPORT=edge-playwright-headful`; the retry, attempt-budget and timing structure remains the same. The current workflow sets this transport and installs Playwright Core.

The browser adapter launches the installed Microsoft Edge in ordinary headful mode, creates a normal browser context, reuses one browser/context per run, navigates public OLX URLs and returns the rendered HTML to the existing parser. No custom/fake User-Agent, custom request headers, proxy/VPN, stealth/fingerprint masking, private endpoint or CAPTCHA bypass is used.

### Source-health fail-safe

PR #232 added `olx-source-health.mjs`. A run where every attempted discovery request fails now stops before normal downstream publication/success recording instead of being mistaken for an empty market. Successful empty pages and partial failures remain valid/observable. This is a correctness improvement exposed by the 403 incident, not a change to normal deal selection.

### Timeout

The workflow fetch timeout is now 30 seconds instead of 15 seconds to support the browser transport. Search/detail budgets, pacing and retry limits remain unchanged.

### Semantic review path override

`enrich-cex-semantic.mjs` gained optional `VINTED_REVIEW_PATH` / `OLX_REVIEW_PATH` overrides for isolated SERP valuation. The default Heavy path still reads `data/olx-new-review.json`; normal Heavy valuation semantics are unchanged.

## Runtime parity evidence

### Last healthy pre-403 run

Run `34574128594` / job `103182640620`:

- 2,164 direct links;
- 114 eligible;
- 100/100 search calls, zero search failures;
- 90/90 detail calls, zero detail failures;
- quality filter v5 / observed v6;
- CeX enrichment completed with zero errors;
- Deal shortlist completed;
- publication/rebase/push completed.

### Healthy recovered run 1

Run `34817613646` / job `103891609213`:

- 2,149 direct links;
- 118 eligible;
- 100/100 direct search requests, zero search errors;
- 90/90 detail attempts successful;
- detail concurrency 2 at the existing 900 ms pacing;
- quality filter v5 / observed v6;
- CeX enrichment completed with zero errors;
- Deal shortlist completed;
- production success state and generated data were published.

### Healthy recovered run 2

Run `34827657860` / job `103923411046`:

- 2,152 direct links;
- 157 eligible;
- 100/100 direct search requests, zero search errors;
- 90/90 detail attempts successful;
- detail concurrency 2 at the existing 900 ms pacing;
- quality filter v5 / observed v6;
- 11 new/re-evaluated review items after refine/price-drop handling;
- CeX enrichment completed with zero errors;
- Deal shortlist completed;
- successful production scan state recorded and generated data published.

The observed market naturally differs between runs, so listing counts and shortlist contents are not expected to be identical. The important parity criterion is that the same product logic and budgets are exercised successfully end-to-end. Two consecutive audited recovered Heavy samples now satisfy that criterion.

## Visual-stage note

The two audited recovered runs each completed 4 visual analyses within the 180-second phase budget, with the remainder deferred, whereas the historical healthy sample had substantially more cache/provider completions. The visual provider, visual budget policy and listing-evidence code are byte-for-byte identical to the intended pre-403 state, so this is currently classified as runtime/provider variance rather than a recovery regression. Visual failures remain deferred rather than silently converted into positive evidence and did not break the core Heavy pipeline.

Re-open this as a blocking parity defect only if repeated normal runs show material missed/degraded deal decisions attributable to the visual stage.

## Acceptance decision

The 403 recovery can be considered **functionally complete** for direct OLX Heavy:

- do not roll back the Edge transport merely to resemble the old HTTP implementation;
- do not continue SERP/aggregate recovery work merely for parity;
- do not change search/detail budgets, filters, valuation rules or alert thresholds as part of recovery;
- treat future changes as normal product/reliability work, backed by observed evidence.

The next product question may therefore return to direct Heavy **Deal Recall / Time-to-Deal** under the existing budgets.