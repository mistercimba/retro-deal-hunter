# Bounded Discord canary: zero-intent validation — 2026-09-27

## Execution record

- Workflow: **Discord Shadow Canary**
- Run: [36336782199](https://github.com/mistercimba/vinted-retro-search/actions/runs/36336782199)
- Ref and commit: main at `498804b4b7da035af41c0b73fac9b0fb7541ef89`
- Trigger: one manual `workflow_dispatch`; no rerun or retry.
- Dispatch inputs: `send_enabled=true` and `send_confirmation=AUTHORIZE_DISCORD_SHADOW_SEND`.
- Result: **SUCCESS**; the Environment verification and canary jobs completed.
- Shortlist: **0 input rows**, **0 unique identities**, **0 duplicate rows**, **0 conflicting identities**, **0 intents** (OLX 0, Vinted 0).
- Discord delivery: **0 messages attempted, 0 sent**. HTTP was **not attempted**; there are no Discord response codes. No failure or fail-closed stop was reported.

## Interpretation and next evidence

The bounded activation path was exercised successfully with the authorized dispatch and both gates selected. This run did not deliver a real alert: the final shortlist was empty, so there was no qualifying intent and no HTTP request to Discord. The successful run validates the gated workflow path for a zero-intent case; it does not demonstrate message delivery or HTTP acknowledgement.

The next useful evidence is a future naturally populated final shortlist containing at least one final **Strong Deal** or **GRANDA BLAST** intent. That would make a real message observable on a subsequent explicitly initiated bounded canary execution. Producers remain unconnected to the canary; no automatic send is enabled. This record does not trigger or authorize another execution.

## Payload and privacy

No Discord payload was transmitted in run 36336782199. The current renderer's allowlist permits only source, final classification, and opaque hash references; raw listing IDs, titles, URLs, prices, seller details, and personal data are not permitted. Since this run had zero intents, it contained none of those values in any delivered message.

The workflow remains manually invoked and capped at 10 sequential attempts per invocation, with no retries, a 3-second per-request timeout and a 30-second aggregate timeout. The no-send defaults for any future invocation remain `send_enabled=false` and `send_confirmation=NO_SEND`.

This PR records evidence only. It does not change workflow, producer, sender, secret, webhook, scoring, discovery, valuation, publication, or notification-state behavior. No dispatch, replay, or HTTP request is part of this documentation change.
