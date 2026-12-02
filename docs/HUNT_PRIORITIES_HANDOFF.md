# Collection PLAN / Hunt Priorities — Handoff

**Status:** RESUMED on 2026-09-15. PR #294 remains shadow-only; do not activate production queue/scoring/alert influence as part of this slice.

## Canonical context

- Design / tracking issue: #288 — `Spike: integrate collection PLAN priorities into Vinted/OLX deal hunting`
- Foundation already merged to `main`: PR #289 — shadow contract / validator / controlled importer foundation.
- Current WIP branch: `spike-288-hunt-priorities-shadow-matcher`
- Source spreadsheet: `Mario Retro Collection OS — Hunter Plans Audit`
- Canonical sheet tab: `HUNT PRIORITIES`
- Runtime design remains: `Sheet -> validated repo snapshot -> conservative matcher -> persisted hunt identity -> outputs -> scheduled-task consumer`.

## What is implemented in PR #294

1. Real PLAN data is transformed into a deterministic shadow snapshot.
   - 189 audited source rows.
   - 192 normalized target identities after splitting explicit `A or B` targets into concrete members of `any` fulfillment groups.
   - Snapshot remains `mode: shadow`.
   - Stable IDs are independent from source values such as `NOVO`.

2. Phase/scope separation is preserved.
   - Phase A automatic matching is limited to straightforward whole-game / replacement targets.
   - Upgrades, manuals, boxes, accessories, promos, verification-only and other specialist component targets remain manual/deferred rather than being forced through ordinary whole-game matching.
   - Current transformation produces 147 automatic Phase A targets, 25 Phase B manual targets, and 20 Phase C manual/special targets.
   - Edition/replacement intent is data-driven: for example, a target whose basis explicitly says it is an original-edition replacement for an already-owned edition is treated as an upgrade rather than an ordinary missing-game hunt.

3. A shared conservative matcher exists.
   - Platform-compatible evidence first.
   - Exact/alias title matching before cautious token fallback.
   - Wrong-platform rejection.
   - PAL/NTSC incompatibility protection where evidence exists.
   - Bundles may match multiple targets.
   - Fulfillment groups are supported without treating both members as mandatory purchases.
   - Discovery query provenance is not accepted as target identity by itself.

4. Deterministic tests cover representative risk cases, including:
   - Paper Mario N64;
   - Pokémon Black 2 / White 2 one-of group;
   - wrong-platform rejection;
   - Final Fantasy VI vs VIII separation;
   - aliases/localized naming such as Luigi's Mansion 2 / Dark Moon;
   - bundle multi-match behavior;
   - HOLD / VERIFY / EXCLUDED semantics;
   - source query provenance not being sufficient identity evidence;
   - owned-edition upgrades staying out of automatic whole-game matching.

5. PR Checks include the importer/matcher/snapshot tests while preserving the Vinted Direct checks now present on current `main`.

## What must remain OFF

This slice is not production activation.

- No OLX/Vinted discovery query changes.
- No OLX review/detail queue ordering or 90-detail ceiling changes.
- No valuation queue ordering changes.
- No CeX / PriceCharting budget or valuation-semantic changes.
- No Deal Score / Strong Deal / GRANDA BLAST classification changes.
- No alert threshold or delivery behavior changes.
- `Retro Games Hunter` must not consume `huntTarget` until repo output propagation is stable.
- No production code may query Google Sheets live.
- No P1/P2 production scheduling boost is allowed before the active OLX Deal Recall evidence gate permits queue-policy changes.

## Resume / validation state

Work resumed on 2026-09-15 after the Vinted Direct replacement work landed on `main`. The old WIP branch had only two overlap areas with newer `main`: `.github/workflows/check.yml` and `docs/ROADMAP.md`. The branch was cleanly rebased by treating current `main` as authoritative, reapplying only the hunt-priority snapshot/matcher/importer/test files, and unioning the PR Checks. Older Vinted/OLX workflow or ROADMAP content was not restored.

Final review also caught one generic intent-classification defect before merge: an already-owned title seeking a preferred edition could have been treated as an ordinary Phase A game. The importer now recognizes explicit upgrade / `vs owned` intent across the row's planning fields, the real snapshot was regenerated/corrected accordingly, and regressions keep that class manual.

Before merge:

1. Keep current `main` as the base and verify no current production file is replaced by an older branch copy.
2. Review `config/hunt-priorities.json` and importer determinism.
3. Require focused hunt-priority tests and full PR Checks to pass on the final head.
4. Keep the merge shadow-only.
5. Keep `docs/ROADMAP.md` aligned with the resumed/reviewed state while preserving current Vinted Direct and OLX audit state.

## Next safe slice after #294

After this slice is accepted, implement **shadow propagation only**: attach stable `huntTarget` metadata to Fresh/deep outputs without changing eligibility, ranking, detail selection, valuation selection, objective Deal Score class, or alert delivery.

Only after the output contract is stable should `Retro Games Hunter` consume repo-produced `huntTarget` metadata and remove its hard-coded Zelda/GameCube/PS1-PS2 preference table. Production queue boosts remain separately gated by the OLX Deal Recall / Time-to-Deal evidence requirements in the ROADMAP.

## Core invariant

`PLAN` is buyer preference / personal ceiling metadata. It is not objective valuation truth and must never replace `conservativeReferenceEur`, Strong/Blast economics, or general non-PLAN deal discovery.
