# OLX SERP recovery recall / index-delay audit

Generated: 2026-09-15T12:05:36.270Z
Status: **partial-window**

## Recall truth

- Exact recall: **unavailable** (Direct OLX discovery is unavailable, so there is no legitimate contemporaneous listing-level ground truth. Historical direct discovery and current SERP recovery have materially different query breadth and filtering.)
- SERP shadow window: **89.76 h** / 7 days.
- Current unique safe SERP listings: **32** (8.56/day directional).
- Historical direct first-seen listings: **1325** (189.29/day).
- Directional new-listing rate ratio: **0.045** — this is not a recall percentage.

## Provider age at first observation

- Samples with retained provider age: **32**.
- p50: **7200 min**; p95: **10080 min**; max: **10080 min**.

## Recovery runs

- Runs retained: **62**.
- Provider requests: **186**; errors: **1**.
- Safe indexed cards: **318**; first-observed: **32**.
- Evidence-backed candidates: **142**; evidence rejects: **88**.
- Feed-new: **13**; globally-notifiable: **9**.

## Bucket coverage

| Bucket | SERP shadow | Historical direct |
|---|---:|---:|
| 3ds | 1 | 60 |
| bundle | 4 | 73 |
| console-hardware | 4 | 28 |
| ds | 1 | 114 |
| game-boy | 1 | 33 |
| gamecube | 3 | 17 |
| gba | 0 | 6 |
| gbc | 0 | 3 |
| n64 | 0 | 3 |
| nes | 0 | 22 |
| other-targeted | 7 | 381 |
| ps1 | 4 | 66 |
| ps2 | 14 | 370 |
| sega | 1 | 101 |
| snes | 0 | 12 |
| wii | 1 | 146 |
| wii-u | 0 | 4 |
| zelda | 2 | 22 |

> Directional rate ratio is not recall: SERP rows require a recent indexed result with reliable own-price evidence, while historical direct seen-state covered the much broader 62-search direct surface.

**Next evidence gate:** Use bucket gaps and provider-age distribution directionally; wait for a full comparison window before treating rate differences as stable.

