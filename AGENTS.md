# Retro Hub working agreement

The Product Owner approved proposal B: consolidate in this private repository, preserve the existing Collection app and Hunter, and deliver Oportunidades before enabling personal-priority effects.

Read `docs/ROADMAP.md` for the single next action and `docs/retro-hub/R0_PREFLIGHT.md` for migration evidence. Imported `apps/collection/ROADMAP.md` and `PROJECT_STATE.md` are source snapshots; the root roadmap governs the consolidation. The app's imported AGENTS engineering/data-safety guidance still applies to work in that app.

Mário explicitly asked agents to continue with the next authorized objective without waiting for another “do it”. Continue research, reversible implementation, local checks and PR preparation. Standing authorization, explicitly granted by Mário on 2026-10-28: PRs within this approved Retro Hub roadmap may be merged when their exact-head CI is green, their scope is reviewed and they are mergeable. This is the required owner approval for those merges and supersedes the older per-PR approval wording in imported source handoffs. Do not bypass failed, pending or missing applicable checks, branch protections, or widen this authorization to unrelated PRs. Production cutover, credentials/permissions and real-data maintenance retain their separate action-specific gates.

- Keep the Hunter's scripts, config, data and workflows in the repository root.
- Run app commands in `apps/collection`; preserve its lockfile and Node 22.
- The Collection import provenance gate was retired on 2026-12-01 by Product Owner decision: the 2026-10-30 import was verified, and the app now evolves in this repo. `docs/retro-hub/collection-import-manifest.json` and `collection-import-overrides.json` stay as historical evidence only; do not re-add the gate or require override entries for app changes.
- Do not run production scans, backfills, repairs or Blob mutations just to validate an import. Builds/checks receive no runtime credentials.
- Do not change Vercel project settings, attach a store or move production as part of the mechanical import.
- Keep credential values out of code, reports and logs. Never ask the owner to paste tokens.
- Preserve independent copies, Wishlist ordered/received states, private photos, artwork overrides and existing pricing safety rules.
- Keep Issues and the root roadmap aligned with each work slice. Batch changes into one pushed QA candidate when possible.



- Owner clarification #432 (2026-10-29): “PAL original” means a European PAL release; the original/Standard edition is a soft preference. Do not exclude European Platinum/Classics/etc. merely for that phrase, and do not treat it as authenticity proof. Preserve separately explicit strict edition/Black Label, physical-condition and authenticity requirements. Preference must not change the producer economic signal.
