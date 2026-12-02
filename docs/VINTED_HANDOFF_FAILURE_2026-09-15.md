# Vinted Direct production handoff failure — 2026-09-15

First normal Direct Vinted production run after cutover: Actions run `35013040267`, external scheduler at 19:20 UTC.

Discovery itself was healthy:

- provider: `direct-browser`;
- 6/6 search requests used;
- 552 unique actionable listings;
- 500 new listings;
- 371 plausible triage candidates / 343 new candidates;
- 343 Fresh rows observed/published;
- 0 Scrappa credits;
- Fresh publication succeeded on the first push attempt.

The run failed after publication because `actions/upload-artifact@v6` could not resolve `/tmp/vinted-discovery-state.tgz` on the Windows runner. Git Bash created the archive under its POSIX `/tmp` mapping, while the Node-based artifact action resolved `/tmp` differently. The heavy enrichment job was therefore skipped.

Fix: use `${{ runner.temp }}` / `$RUNNER_TEMP` consistently for the cross-step/cross-job artifact boundary. Git Bash-only transient logs may remain in `/tmp` because they are never consumed by Node artifact actions.

This defect does not justify changing discovery budgets, queue policy, valuation, Deal Score or alert thresholds. Fresh results from the failed run were already published and remain valid.
