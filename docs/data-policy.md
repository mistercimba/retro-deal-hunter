# Versioned data policy

GitHub Actions runners are stateless, so this repository intentionally versions a limited amount of operational state under `data/`. Removing all caches/state from Git would make each run forget prior work and would increase marketplace-page, CeX and PriceCharting requests.

## Durable operational state — keep versioned

These files carry knowledge between otherwise clean Actions runners and should remain committed:

- `data/seen.json` — durable Vinted listing history. Do not prune by an arbitrary item-count cap; old IDs must not silently become new again.
- `data/olx-seen.json` — OLX listing/price history used for new-item and price-drop behaviour.
- `data/olx-quality-seen.json` — OLX refinement/review state.
- `data/detail-cache.json` — Vinted Item Details cache; retaining it avoids repeating the bounded direct-browser detail navigation.
- `data/olx-detail-cache.json` — OLX page-detail cache. Retained for 30 days, then expired entries may be removed.
- `data/cex-cache.json` — shared marketplace CeX query cache. Retained for 7 days; its live freshness TTL is much shorter, so older entries have no pricing value.
- `data/cex-value-cache.json` — PriceCharting results and cached FX state shared by marketplace valuation and the Value Scout. Active entries are refreshed naturally; entries untouched for 180 days may be removed.
- `data/reference/cex-lookup/` — compact derived lookup shards generated from `data/reference/cex-pt-catalog.json`. They deliberately omit store lists, availability arrays, category stats and matcher metadata so a title lookup can read one small file instead of the full ~17 MiB reference catalog. They are disposable/generated state, never an independent pricing source; the normal CeX Scout regenerates them after refreshing or retaining the canonical catalog.
- `data/vinted-review-queue.json`, when present — persistent deferred review work and fairness metadata.
- `data/vinted-observed-market-ledger.json` — shadow-only Vinted asking-price observations. The writer targets up to 90 days, capped at 55,000 listing IDs, 8 price points per ID and 32 MiB of compact JSONL (metadata header plus one valid entry object per line). This capacity policy remains pending natural-write shadow validation after merge; the ledger stores no titles, URLs, images or seller fields and is not read by discovery, ranking, valuation or publication decisions.

Retention is applied by `scripts/prune-operational-state.mjs`. Entries without a trustworthy `fetchedAt` timestamp are preserved rather than deleted speculatively.

## Current generated snapshots/reports — keep versioned

Current Vinted, OLX and CeX JSON/Markdown outputs remain versioned because they are the repository's review surface and, in several cases, inputs to later pipeline stages. Examples include `latest`, `candidates`, `new-review`, OLX candidate/review outputs, price-drop reports, `cex-review`, and `cex-value-scout`.

These are current snapshots, not an instruction to keep every historical one-off export forever. Git history already preserves previous revisions.

## Retired / one-off state — remove from the current tree

Files with no runtime consumer and no current review purpose should not remain in `data/` merely as archives. Historical versions remain recoverable from Git history.

The retired Twilight Princess GameCube “holy grail” watcher and its `holy-grail-*` data files are removed because the target was acquired and persistent acquisition/feedback state now lives in `config/feedback.json`.

The one-off `data/ps2-catalog-price-refresh.json` snapshot is also removed because no current script/workflow consumes it. The retired Scrappa-only Vinted manual sweep and its `data/review.json` / `.md` snapshots are likewise removed after the direct provider became the sole supported Vinted detail path.

## Rules for future state

1. Prefer a single canonical state file per concern.
2. Version state only when a clean Actions runner needs it or when it is a useful current review output.
3. Give TTL caches a bounded retention period longer than their freshness TTL.
4. Do not prune durable seen/history state merely to reduce file size unless equivalent durable storage replaces it.
5. Remove retired one-off snapshots from the current tree; use Git history when historical inspection is needed.