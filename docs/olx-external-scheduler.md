# OLX external scheduler

Production OLX cadence is driven primarily by an external scheduler dispatching the existing GitHub Actions workflow. GitHub-native cron remains a recovery fallback, not the main production clock.

## External production dispatch

Send `POST /repos/OWNER/REPO/actions/workflows/olx-search.yml/dispatches` with a token allowed to run Actions and this body:

```json
{"ref":"main","inputs":{"trigger_source":"external_scheduler","force":"false"}}
```

Example:

```sh
curl --fail-with-body --request POST \
  --header 'Accept: application/vnd.github+json' \
  --header 'Authorization: Bearer $GITHUB_TOKEN' \
  --header 'X-GitHub-Api-Version: 2022-11-28' \
  https://api.github.com/repos/OWNER/REPO/actions/workflows/olx-search.yml/dispatches \
  --data '{"ref":"main","inputs":{"trigger_source":"external_scheduler","force":"false"}}'
```

Configure external production dispatches for:

- 05:23 UTC
- 11:23 UTC
- 17:23 UTC
- 23:23 UTC

Manual UI dispatch remains available. It defaults to `trigger_source=manual` and `force=true`, so an ordinary manual dispatch executes without external-retry deduplication.

## Native recovery checkpoints

The current GitHub-native schedule is deliberately much smaller than the external cadence:

- 11:53 UTC
- 23:53 UTC

These are recovery checkpoints, not a 30-minute fallback after every external slot. Each starts a small Linux policy gate. A healthy deduplicated fallback ends there; only a recovery-required decision starts the Ubuntu 24.04 Heavy with Xvfb and ordinary headful Edge.

The scheduling policy executes conservatively when successful production state is missing, malformed, stale, failed or otherwise insufficient to prove that the applicable production slot was covered. Failure to inspect the Actions API also fails open to execution rather than silently losing a scan.

## Current production constraints

The OLX workflow keeps bounded work rather than increasing external load to compensate for backlog or matching defects:

- OLX query-selection limit: 38 per production run: all configured searches at priority ≥120 are always-on, with remaining capacity rotating lower-priority discovery deterministically by six-hour slot;
- OLX HTTP search-request ceiling: 60 per production run, independently allowing pagination after first-page coverage;
- OLX detail limit: 90 per production run;
- marketplace valuation queue selection: up to 80 listings;
- live CeX HTTP budget: at most 40 new queries;
- CeX cache freshness TTL: 24 hours;
- marketplace PriceCharting HTTP budget: 0 — normal valuation is local-first;
- visual enrichment is separately bounded by its workflow limits.

Do not change these values from this scheduler setup document. Budget changes require measured evidence and an implementation PR.

## Concurrency and publication

OLX production uses its own workflow concurrency group across the Linux gate and any dependent Heavy, so OLX invocations cannot overlap. Only the Heavy job shares `cex-shared-state` with other jobs that mutate shared CeX/valuation state; a deduplicated gate does not acquire that lock. Pending work is retained rather than cancelled by a newer run.

That retention guarantee does not by itself prove that an old run's generated output is compatible with newer pipeline code merged while the run was executing. Generated-output publishers are protected by the repository's publish-basis/stale-generation guards; [`ROADMAP.md`](ROADMAP.md) remains the source of truth for current priorities and any further publication-integrity work.

## Credential expiry and failure visibility

Use a repository-scoped credential with Actions write permission and metadata read access. Track its expiry and replace the Authorization header in **both** existing scheduler jobs before expiration. An expired credential returns HTTP 401 before GitHub can create a run, so a workflow cannot report that dispatch failure itself.

Keep cron-job.org notifications enabled for the first failure, recovery and automatic disabling. After credential replacement, a read-only `GET /repos/OWNER/REPO` test with the configured authentication can establish access without dispatching production. Restore/retain the existing saved POST endpoint and JSON body, enable the job, and verify the next natural dispatch and successful publication. HTTP 200 from the read-only test alone does not prove Actions write permission or end-to-end execution.

On 2026-10-15 both existing OLX/Vinted jobs were re-enabled after the token that expired on October 2 was replaced. Their schedules and `force=false` were preserved. The first restored natural OLX dispatch is [38726951560](https://github.com/mistercimba/vinted-retro-search/actions/runs/38726951560); current validation state is in the roadmap.
