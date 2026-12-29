# Marketplace valuation queue storage

> **Superseded in part (2026-12-29, #68):** the queue now has a retention policy. `retainSnapshots` keeps in full only the valuations that feed the report, for 30 days after the listing was last found, compacts the others and drops records unseen for 180 days. The sections below describe the earlier, serialization-only change, when nothing was removed.

**Scope:** representation-only change for `data/marketplace-valuation-queue.json`. The queue remains schema v5 and a complete in-memory JavaScript object. No fields, histories, retry states or business decisions are removed or transformed.

## Measured representation comparison

A same-data serialization simulation of the measured queue produced approximately:

| Representation | File size |
|---|---:|
| Current pretty JSON | 46.66 MB |
| Compact JSON object | 28.35 MB |
| Hypothetical JSONL | 28.50 MB |

The compact JSON estimate is smaller than the JSONL estimate for this data. These are serialized file sizes only. They do not estimate Git pack size, Git delta compression, repository growth or network transfer.

The simulation indicates that compact JSON can reduce whitespace while retaining the same JSON value. It does not imply a storage retention policy or a change in Deal Recall evidence requirements.

## Reader and writer contract

The valuation writer reads the existing file with `JSON.parse`, normalizes it as the v5 object (`items`, `snapshots`, `snapshotHistory`), and publishes it as part of the `enrich-cex-generation.json` generation. Queue auditing and Deal Recall also consume JSON objects. Existing pretty-printed files remain readable after compact output is introduced.

Compact output is scoped to the queue's JSON entry in `writeGeneration`; all other JSON entries continue through `atomicWriteJson` with their existing pretty formatting. The compact queue remains an ordinary JSON object, including the generation ID injected by the generation writer.

## Preserved invariants

- The queue stays an object in memory; no JSONL parser or alternate schema is introduced.
- Property and array ordering, including per-key `snapshotHistory` order, is preserved by `JSON.stringify`.
- Retry state and timestamps are serialized without projection or pruning.
- Current snapshots and historical snapshots, including `dealTiming`, remain intact for Deal Recall.
- Queue publication continues through same-directory temporary-file write, file sync and atomic rename.
- The generation manifest remains the final file written; consumers can continue checking matching `generationId` values.
- The OLX SERP isolation path copies the same JSON file into the canonical location, reads and writes it through the existing object reader/writer, copies its result back, and restores prior canonical files. Tests cover compact queue content in both copy directions and byte-exact canonical restoration.

## Limits and verification

A deterministic fixture reports exact UTF-8 byte counts for pretty and compact serialization. Tests verify equal parsed values, property and array order, reading compact and legacy JSON, generation consistency, unchanged formatting for a non-queue JSON output, and the OLX isolated copy/restore path.

This change does not update real queue data, dispatch or publish a workflow, alter retention, or infer a Git pack saving. The live-file and JSONL figures above are representation simulation estimates, not measurements of Git storage.

## Natural production writes after PR #399

PR #399 merged to `main` at `26b109ceca33f7875af252265f08532dff74b1a8` on 2026-09-30. The following three successful natural producer runs subsequently published a new queue blob to `main`. Each queue blob was fetched from its own published commit; the paired generation ID was read from that commit's `data/enrich-cex-generation.json`.

| Natural producer run (UTC) | Published commit | `generationId` (queue = manifest) | Compact bytes → pretty bytes for the same parsed data | v5 structure: items / snapshots / history keys / history versions |
|---|---|---|---:|---:|
| [OLX #36790804529](https://github.com/mistercimba/vinted-retro-search/actions/runs/36790804529), 2026-09-30 23:23:10; effective source `external_scheduler` | [`4e21b28`](https://github.com/mistercimba/vinted-retro-search/commit/4e21b28d030182d4907363baf907733ec9af73d8), 23:34:20 | `8349b817-9eed-447e-8f81-e7c69b16a2c7` | 28,025,807 → 46,015,194 bytes (17,989,387 fewer) | 3 / 3,167 / 694 / 2,475 |
| [OLX #36819514040](https://github.com/mistercimba/vinted-retro-search/actions/runs/36819514040), 2026-10-01 05:23:10; effective source `external_scheduler` | [`ccef429`](https://github.com/mistercimba/vinted-retro-search/commit/ccef4294be6e110090f2913e4e239491ec52f973), 05:37:29 | `d1c664c2-c1a8-4493-930f-9f3c6ac81f98` | 27,861,667 → 45,686,439 bytes (17,824,772 fewer) | 2 / 3,170 / 698 / 2,491 |
| [Vinted #36829754767](https://github.com/mistercimba/vinted-retro-search/actions/runs/36829754767), 2026-10-01 07:20:27; effective source `external_scheduler` | [`bd6af74`](https://github.com/mistercimba/vinted-retro-search/commit/bd6af74aa706ce1be754679c1a18130babd0fcc1), 07:24:17 | `f237869d-1bbe-4fec-9184-9218b1c89598` | 27,897,171 → 45,739,454 bytes (17,842,283 fewer) | 6 / 3,172 / 698 / 2,491 |

The Vinted run's GitHub event is technically `workflow_dispatch`; its workflow logs classify the effective trigger source as `external_scheduler`. It was therefore the natural external-scheduler execution, not a manual run. The two OLX runs are likewise identified in their logs as `external_scheduler` despite the technical `workflow_dispatch` event.

### Measurement method and limits

For each exact published queue blob, the bytes above were measured as UTF-8. The compact measurement matched `JSON.stringify(parsedQueue) + "\\n"` byte-for-byte. The comparison column serializes that same parsed queue with two-space indentation and a final newline. Thus, each within-row byte difference isolates serialization whitespace while holding the logical queue value constant; the parsed value, schema-v5 top-level keys, nested key order and array order survive the round-trip.

The three queue contents are from different production generations. Differences between their compact byte counts, item counts or snapshot/history counts describe changes in the data across runs and must not be attributed to compact serialization. These measurements are file serialization sizes only. They do not measure or imply savings in Git pack size, delta compression, repository growth or network transfer.

No retention policy, data transformation, code, workflow or operational behavior changed for these observations.
