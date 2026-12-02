# Discord shadow canary bounded wiring

## Integration state — 2026-09-27

The bounded Discord shadow canary wiring is integrated in `main` at merge commit `b82cb12c721820812375b4630f23260983c6e423`. It uses only the `discord-shadow-canary` Environment and the administrator-confirmed private test destination. It remains manually invoked and is not connected to OLX or Vinted producer workflows.

The default controls remain `send_enabled=false` and `send_confirmation=NO_SEND`. With these defaults the delivery step is skipped. Integration of the wiring, review approval, and this document do **not** authorize a real send. No separate dated real-send authorization is recorded; all send parameters remain blocked until the administrator supplies one.

## Configuration and permissions

- The only Environment referenced is `discord-shadow-canary`.
- Workflow permissions are `actions: read`; the Environment-bound job uses `contents: read`.
- A future delivery invocation requires both `send_enabled=true` and the exact `AUTHORIZE_DISCORD_SHADOW_SEND` confirmation choice. Those controls must stay at their no-send defaults until the separate authorization requirements below are completed.
- The workflow reads the existing final shortlist as input; it does not trigger, call or change either producer.

## Single first-send activation action

The synthetic connectivity check passed in run `36131230541` with HTTP 204. This confirms the isolated test transport only; it does not authorize listing alerts or replace the separate, dated administrator approval for real alerts. The administrator reconciliation still records real-alert sending as blocked until that approval is given.

After that separate approval is recorded and current, the **single operational activation action** is one manual `workflow_dispatch` of **Discord Shadow Canary** on `main`, setting both inputs in that same invocation:

- `send_enabled=true`
- `send_confirmation=AUTHORIZE_DISCORD_SHADOW_SEND`

Those inputs are one dispatch action; no repository, Environment, secret, webhook, or producer setting should be changed to activate it. The dispatch can attempt no more than 10 messages from the then-current final shortlist. A GitHub rerun of the same workflow is rejected before transport; HTTP retries are not performed. Any later invocation is a new real-send request and remains outside this first-send scope.

Do not perform this activation as part of this PR. Defaults remain `send_enabled=false` and `send_confirmation=NO_SEND`.


## Payload allowlist and delivery bounds

The renderer accepts only source (`olx` or `vinted`), final classification, a 16-character listing-key hash and a 64-character intent hash. The Discord text contains only source, final classification and the short hash. Extra fields fail closed. Listing IDs, titles, URLs, seller details, prices, photos, webhook data and raw shortlist records are excluded.

The sender permits at most 10 sequential alert attempts per invocation, with no retries. Its timeout ceilings are 3,000 ms per request and 30,000 ms aggregate. Redirects are not followed; any invalid configuration, malformed/over-limit payload, timeout, transport failure or non-2xx response stops the batch. Payload handoff stays in runner temp/output and is not uploaded as an artifact.

## Exact requirements for a future real-send authorization

Before any real-send controls may be selected, the GitHub/Environment administrator must provide a **separate, explicit, dated authorization** identifying the approver and recording the approval timestamp in UTC. The authorization must be specific to a single bounded test window and state every item below:

1. **Destination:** the approved private test channel's nonsecret label/identifier, confirmation that it remains private and restricted to approved testers, and the responsible Discord custodian. Do not include a webhook URL or secret.
2. **Window:** exact UTC start and end timestamps for the permitted send window.
3. **Payload:** the exact permitted fields and text. Under the current wiring this is source, existing final classification, and a hashed listing reference only; no raw IDs, titles, URLs, seller information, prices or other listing data.
4. **Maximum sends:** maximum alert messages in this authorization, both per invocation and total for the window. Neither may exceed the wired hard cap of 10 per invocation; the implementation performs no retries.
5. **Timeout:** approved per-request and aggregate ceilings. They may be lower than, but cannot exceed, 3,000 ms per request and 30,000 ms aggregate.
6. **Operator:** the named GitHub account/identity responsible for starting and monitoring the authorized invocation.
7. **Stop responsibility:** the named person with authority to stop the test, plus the condition or decision path for stopping it.
8. **Revocation and rollback:** named owner and exact steps to disable the send path and revoke the dedicated test webhook if needed.
9. **Validity:** the authorization's UTC expiry timestamp and whether it is single-use. Any send outside that scope requires a new authorization.

Until all fields are present in that separate dated administrator approval, `send_enabled=false` and `send_confirmation=NO_SEND` remain mandatory. Neither merging code nor completing a preparation review can substitute for send approval.

## Disable and rollback

Keep the dispatch at `send_enabled=false` or `NO_SEND` to skip delivery. A future authorized test must follow the approved stop and expiry conditions. Reverting the wiring commit removes the delivery step; if delivery has been separately authorized and used, the webhook custodian must revoke the dedicated test webhook through the approved process.

No producer, scoring, discovery, valuation, publication, secret, webhook or `notification-state` change is included in this documentation update. No dispatch, replay, HTTP request or message send is authorized here.
