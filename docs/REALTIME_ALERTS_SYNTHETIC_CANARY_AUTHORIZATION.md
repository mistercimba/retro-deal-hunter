# One-message Discord synthetic canary — final authorization handoff

## Purpose and status

This document prepares exactly one manual invocation of the already merged `Discord Synthetic Canary` workflow. It does not dispatch the workflow and does not itself authorize sending. The workflow is isolated from OLX/Vinted producers, the production sender, and notification-state.

The message is fixed, contains only the `TEST/SYNTHETIC` marker, and contains no listing, identity, title, URL, or production payload. The transport permits at most one POST, no redirect following and no retries. A response counts as success only for HTTP 2xx.

## Configuration observation

On 2026-09-25, repository Settings showed the `discord-shadow-canary` Environment, its deployment branch rule restricted to `main`, and the Environment secret name `DISCORD_SHADOW_WEBHOOK_URL`. The secret value was not accessed, copied, tested, or recorded. Recheck the workflow's fail-closed preflight at execution; do not modify Environment or secret configuration as part of this handoff.

## Required authorization sequence

1. Review and merge this documentation/test PR.
2. After review and merge, obtain a separate final confirmation immediately before dispatch from Mário for one synthetic message to the private test channel. The confirmation must explicitly name the exact action and token: `CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE`.
3. Only then make one manual `workflow_dispatch` invocation on `main`, selecting exactly `CONFIRM_ONE_SYNTHETIC_TEST_MESSAGE`. The input defaults to `NO_SEND`; do not select or use any other send path.
4. Allow only this first run. Do not rerun or retry it, including after a failure, skipped job, timeout, unclear response, or uncertain delivery. Do not dispatch again without a new explicit authorization.
5. Count success only when the workflow reports HTTP 2xx. Keep evidence limited to the run ID, final state, aggregate HTTP status code (or null if no HTTP response), and UTC timestamp. Do not record message body, secret/webhook, headers, response body, channel ID, or any real payload.
6. After confirming the synthetic message in the private test channel, revoke or remove the dedicated webhook. Do not alter the Environment or secret during this PR.

## Explicit exclusions

No dispatch is made by this PR. It does not read or change the secret value or Environment, call Discord, use listings, contact OLX/Vinted, invoke producers or the production sender, write notification-state, create artifacts, publish data, or change discovery, ranking, valuation, budgets, cadence, filters, scoring, or product decisions.

This connectivity result cannot satisfy natural run-volume, matching-window billing, or HTTP 2xx alert-latency p50/p90 evidence gates, and does not authorize real listing alerts.
