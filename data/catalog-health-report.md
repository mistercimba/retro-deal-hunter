# Local market catalog health

Generated: 2026-12-17T05:41:17.528Z

## Catalogs

| Catalog | Products | Age | Freshness | Latest changes |
|---|---:|---:|---|---|
| CeX Portugal | 16535 | 22.78 h | stale | 0 products |
| PriceCharting PAL | 17034 | 344.35 h | age-observed-no-expiry-policy | supplement 0 |

### CeX local-first

- Latest marketplace queries: 13
- Live CeX API request rate: 0.0%
- Cache hit rate: 100.0%
- Current-catalog replay local hit rate: 0.0% (0/249)

### PriceCharting local coverage

- CeX catalog local hit rate: 64.3% (10628/16535)
- Miss reasons: LOCAL_MATCH_FAILED=5235, NOT_IN_LOCAL_CATALOG=623, PRICE_DATA_MISSING=47, AMBIGUOUS_LOCAL_MATCH=2

## Time to deal

| Metric | Samples | P50 | P90 | Max |
|---|---:|---:|---:|---:|
| Fresh listing → first valuation attempt (latest run) | 1 | 0.03 h | 0.03 h | 0.03 h |
| Queue → first valuation attempt (latest run) | 4 | 0.00 h | 0.00 h | 0.00 h |
| First observation → safe reference (historical telemetry) | 214 | 1.05 h | 44.02 h | 986.03 h |
| First observation → Watch+ (historical telemetry) | 103 | 1.19 h | 149.69 h | 906.02 h |
| First observation → notification (historical telemetry) | 29578 | 0.00 h | 0.00 h | 0.00 h |
| CeX detected event → alert | 0 | — | — | — |

Tracked listing timelines: 30000.

> Historical first-reference/Watch+ timing starts when this telemetry state is deployed. Older unknown timestamps are not backfilled by guessing.
> CeX stock appearance before our scan is not timestamped by CeX, so only detection-to-alert latency is measurable.

