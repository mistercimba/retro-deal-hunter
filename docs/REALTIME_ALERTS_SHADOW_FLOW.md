# First Discord alert flow — shadow only

> Historical shadow-only flow snapshot. It remains an accurate description of the no-send projection in its workflow; the separately reviewed natural one-message sender is documented in [REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md](REALTIME_ALERTS_NATURAL_DISCORD_DELIVERY.md).

## Purpose

This change completes a bounded, read-only shadow projection from the current final shortlist into transport-neutral alert intents. It does not send Discord messages or authorize live alert delivery.

## Input and eligibility

- Read only the already-produced `data/deal-shortlist.json` handoff through the existing no-send preparation workflow.
- Accept only a current shortlist and the already-computed final `🔥 Strong Deal` or `🔥 GRANDA BLAST` classification. Do not recompute scores, valuations, quality checks, or hard gates.
- Keep marketplace identity as the tuple `source + listingId`; `olx` and `vinted` remain separate even when the textual IDs match.
- Coalesce identical repeats. If one identity has contradictory final classifications, omit that identity for this run and expose only an aggregate conflict count.
- Fail closed for stale/malformed inputs and enforce a 5,000-row input ceiling and 10-intent output ceiling.

## Output and isolation

The second projection writes a fixed-schema manifest under the runner's temporary directory. Each intent contains only source, listing ID, final classification, and a stable opaque intent key. Titles, seller details, URLs, prices, images, and source payloads are excluded. Logs and workflow outputs contain counts only.

The manifest is explicitly `readOnly: true` and `sendEnabled: false`. The workflow remains manual-only and separate from OLX/Vinted producer workflows. It makes no marketplace or Discord requests, invokes no sender, and does not read webhook secrets, production notification-state, or publication inputs. It writes no operational or persistent state.

## Acknowledgement boundary

The deterministic acknowledgement contract accepts only an integer HTTP status from 200 through 299 together with a valid acknowledgement timestamp. Every other status or missing timestamp remains unacknowledged/pending. In this shadow stage there is no transport response, so the recorded outcome is `not-attempted-shadow` with `http2xxAt: null`. The helper is a pure contract model; it does not mutate the existing notification-state ledger.

Any HTTP transport, persistent acknowledgement integration, automatic trigger, or real Discord alert requires a separate reviewed change and explicit authorization. The successful synthetic test in run [36131230541](https://github.com/mistercimba/vinted-retro-search/actions/runs/36131230541) validates only the one-message synthetic webhook check.

## Deterministic coverage

The tests use synthetic fixtures and cover final-class filtering, source-qualified dedupe, conflict fail-closed behavior, stale/malformed/oversized inputs, the 10-intent cap, redaction, stable keys, HTTP 2xx-only acknowledgement, no state writes, and static workflow isolation.
