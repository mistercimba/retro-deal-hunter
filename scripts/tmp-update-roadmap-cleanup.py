from pathlib import Path

path = Path('docs/ROADMAP.md')
text = path.read_text(encoding='utf-8')

text = text.replace(
    '### 1. Validate and merge GitHub-hosted OLX Heavy migration, then prove one real hosted publication',
    '### 1. Finish hosted OLX cleanup after successful production proof'
)
text = text.replace(
    '**State:** `ACTIVE — FULL-BUDGET HOSTED TRANSPORT PROVEN; CLEAN MIGRATION BRANCH PREPARED`',
    '**State:** `ACTIVE — HOSTED PRODUCTION PROVEN; CLEANUP IN PROGRESS`'
)
text = text.replace(
    'The self-hosted `olx-home` recovery remains the production-safe fallback until one real GitHub-hosted Heavy publishes successfully. The permanent target is GitHub-hosted Windows with one reused ordinary headful Microsoft Edge browser/context per run.',
    'GitHub-hosted Windows with one reused ordinary headful Microsoft Edge browser/context is now the proven production path. The always-on `olx-home` desktop runner is no longer required for normal OLX Heavy execution.'
)
needle = '- the next PR Checks run `34764213223` passed the full CeX gate, `npm run check`, and the new hosted Edge validator regression, then failed only because `test-olx-browser-production-workflow.mjs` still encoded the superseded `runs-on: [self-hosted, olx-home]` recovery architecture. That stale regression was updated to require `windows-latest`, pinned Playwright installation, `edge-playwright-headful`, the validated 30s/1.5s/5s browser settings, unchanged 100/90 budgets and 700/900 ms pacing, no static test execution in production, and no proxy/VPN/stealth configuration.\n'
extra = needle + '- final PR Checks run `34765105632` passed every gate; PR #276 then merged to `main` at `9c8317244728d841c63197e439c7acd7491bdf7d`.\n- first real hosted production Heavy run `34765216924` completed successfully on GitHub-hosted `windows-latest`. `data/olx-new-review.json` recorded **100/100 search requests, 0 search errors, 2,174 direct links, 90/90 detail successes, 0 detail failures**, detail concurrency 2 and 900 ms detail pacing. The full Search OLX step, post-processing/CeX path, scan reporting and publication step all completed successfully; publication produced commit `e931a8314be16444f64fd28c9f2fe85724e93603` (`Update OLX search results`). This satisfies the hosted production acceptance gate and removes the always-on desktop requirement.\n'
if 'first real hosted production Heavy run `34765216924`' not in text:
    if needle not in text:
        raise SystemExit('Could not find hosted PR evidence anchor')
    text = text.replace(needle, extra, 1)

old_step = '**Exact next step:** rerun PR Checks on PR #276 after updating the stale self-hosted production-workflow regression. If green, merge the hosted migration, then dispatch one real production Heavy and inspect source health, detail outcomes, CeX/post-processing and publication.'
new_step = '**Exact next step:** finish the hosted-migration cleanup branch: remove obsolete `olx-home` workflows, the superseded `--dump-dom` Edge adapter/probe and their regressions, keep the proven Playwright transport and production safeguards, run PR Checks, and merge if green. After cleanup merges, start the queued aggregate → canonical identity-resolution shadow work.'
if old_step in text:
    text = text.replace(old_step, new_step, 1)
elif new_step not in text:
    raise SystemExit('Could not update exact next step')

old_after = 'After one accepted real hosted publication, remove the always-on desktop dependency and perform the agreed cleanup of obsolete `olx-home`, CircleCI/GitLab/diagnostic workflows, probes/scripts/branches and stale roadmap language. Keep `olx-home` only as an optional fallback until that production proof exists.'
new_after = 'The hosted production proof is complete. This cleanup change removes obsolete repository-level `olx-home` workflows, the superseded direct Edge adapter/home probe and stale CI references. Historical diagnostic branches/providers are no longer part of the supported production architecture. After the cleanup PR is green and merged, the next product work is aggregate → canonical identity resolution in shadow.'
if old_after in text:
    text = text.replace(old_after, new_after, 1)
elif new_after not in text:
    raise SystemExit('Could not update cleanup paragraph')

text = text.replace(
    '**State:** `QUEUED — 24H SHADOW CHECKPOINT PASSED; KEEP SHADOW; START AFTER HOSTED HEAVY + CLEANUP`',
    '**State:** `QUEUED — 24H SHADOW CHECKPOINT PASSED; KEEP SHADOW; START AFTER CLEANUP MERGES`'
)

path.write_text(text, encoding='utf-8')
