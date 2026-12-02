# Discord synthetic canary — one-message runbook

## Purpose and boundary

This is a connectivity smoke-check for the isolated Discord test webhook. It sends one fixed message marked TEST/SYNTHETIC and contains no OLX/Vinted listings, identifiers, titles, URLs, or production payloads.

The workflow is separate from every OLX/Vinted producer workflow. Its sparse checkout contains only the two sender modules; it does not read shortlist files or either production state file. The fixed synthetic intent passes through the production renderer, one-message HTTP sender and acknowledgement function, while its claimed/finished ledger is created from an empty in-memory state and stored only in a unique runner-temporary file outside the checkout. It creates no artifacts or repository state and does not evaluate natural eligibility or listing decisions.

## Authorization sequence

1. Review this PR and merge it through the normal repository process.
2. Before any invocation, obtain a separate final confirmation from Mário specifically for this single synthetic send.
3. Dispatch Discord Synthetic Canary manually on main and select exactly `CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE`. The input defaults to `NO_SEND`; do not use a boolean `true` value. Selecting `NO_SEND` causes no send job.
4. The workflow checks that it is running from main and verifies the already existing discord-shadow-canary Environment using a read-only GitHub API request before the Environment-bound send job can start.
5. The send job receives only DISCORD_SHADOW_WEBHOOK_URL from that GitHub Environment. If the Environment preflight fails, the send job is skipped. If the secret is empty or invalid, the script fails before making a Discord request.

This PR itself does not dispatch the workflow, and merging it does not send anything. A skipped or failed run must not be retried automatically or manually without a new explicit authorization.

## Single-message and success rules

- Exactly one Discord POST is possible per run; the shared production sender contains no loop or retry. A GitHub rerun attempt greater than 1 fails before any Discord request. The synthetic invocation has separate exact guards for `workflow_dispatch`, this workflow name, `main`, attempt 1, repository, Environment marker and confirmation token; natural eligibility gates remain unchanged.
- The only message body is the shared renderer’s fixed, clearly marked TEST/SYNTHETIC connectivity sentence, with no listing URL or identifier.
- The production `finishIntent` function persists acknowledgement only after the shared sender returns an HTTP 2xx result. The isolated result record reports one attempt, measured elapsed milliseconds, HTTP status and whether acknowledgement followed 2xx. A failed/non-2xx send is not acknowledged.
- Redirects are not followed. Only a direct HTTP 2xx response is success; other responses, timeout, transport error, or missing configuration fail closed.
- A single synthetic result is not evidence for HTTP 2xx latency p50/p90, natural intent volume, alert eligibility, at-least-once delivery, or time-to-deal. It does not authorize real listing alerts or another send.
- The only custom result record contains workflow run ID, success/failure state, HTTP status, attempt count, elapsed milliseconds, acknowledgement outcome and UTC timestamp. The webhook URL, secret, response body, headers, listing data and payloads are never logged or stored. Temporary synthetic state is isolated to the runner and is not uploaded.

## Recorded synthetic evidence

The single authorized canary run [36846044115](https://github.com/mistercimba/vinted-retro-search/actions/runs/36846044115) completed successfully on 2026-10-01. It ran on `main` at merge commit `999b4b746383019baaebf6fe76ce29a861834e97`; Environment verification and the send job succeeded. The send-job log records one TEST/SYNTHETIC message, HTTP **204**, **1 attempt**, **1,194 ms**, and acknowledgement state `after-http-2xx`.

This is one synthetic transport/render/acknowledgement observation only. It is not a natural OLX/Vinted intent and does not establish natural eligibility, volume, or latency percentiles. No listing or production state was read for this record.

## Rollback

After the authorized synthetic message is confirmed in the private test channel, revoke or remove the dedicated test webhook at Discord. Confirm it can no longer deliver; retain only the minimal workflow result record described above. No secret, Environment, channel, producer or production setting is changed by this PR.
