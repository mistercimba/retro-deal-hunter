# Retro Search Audit State

> CeX technical audit log only. **Global priority and the next action live exclusively in [`docs/ROADMAP.md`](docs/ROADMAP.md).**

- **Last audited code baseline:** `af11f7067b307d3ae46b7c4b4f09f5b2e121203a`
- **CeX matcher:** `m20`
- **Last completed PR:** #186 — Roman/Arabic sequel-title similarity

## Recent fixes
- #184: DS hardware accepts the real CeX `DS Consolas` category; regression uses original blue DS `SNINDSAZU002`, with a `3DS Consolas` negative control.
- #185: Saturn accepts the real CeX `Sega Saturn Jogos` category; regression uses production `Sega Saturn Daytona USA` and exact CeX `SATSEGD00127` (`Daytona USA`), with a `Mega Drive Jogos` negative control.
- #186: title similarity now lets equivalent Arabic and **multi-character** Roman sequel numbers contribute the same lexical identity. Production regression uses Vinted `9886973692` (`Zelda 2 Nes`) against CeX `045496630331C` (`Zelda II: The Adventures of Link, Sem Caixa`), with a `Zelda III` negative control.

No matcher acceptance threshold, request/detail budget, platform mapping, broad franchise alias, GBA SP behavior, Wii hardware residual behavior, Dreamcast behavior, or single-letter Roman numeral behavior changed in #186.

## m20 confidence boundary

The initial m20 implementation made `Resident Evil 4` ↔ `Resident Evil IV` HIGH because numeric title canonicalization produced an exact lexical token set. PR Checks #281 caught this against an existing conservative regression that deliberately expected MEDIUM.

The final m20 keeps the recall improvement but preserves the trust boundary:

- equivalent Arabic ↔ multi-character Roman numbering may unlock/strengthen title similarity;
- `numberingExact:true` still protects identity;
- a cross-format Roman/Arabic bridge does **not by itself** upgrade a match to HIGH;
- same-format exact identities can still be HIGH;
- different sequel numbers remain rejected;
- single-letter `I` / `V` / `X` remain ordinary title tokens and do not gain cross-format equivalence.

PR Checks #282 passed on the final #186 head before squash merge.

## Latest production audit that led to m20

The first production `data/cex-review.json` after #185 used matcher `m19` (`generatedAt: 2026-09-09T07:23:06.168Z`).

Highest-priority real miss was Vinted `9886973692`, `Zelda 2 Nes`, platform NES. The intended CeX Portugal family exists under `NES Jogos`, including `045496630331C` — `Zelda II: The Adventures of Link, Sem Caixa`.

On m19 the candidate had `platformMatch:true`, `productKindMatch:true`, `hardwareModelMatch:true`, `editionExact:true`, `cameraVariantExact:true`, and `numberingExact:true`, with wanted `2` and result `ii`. It still failed because lexical `titleScore` was `0.333`, below the unchanged `0.35` gate. m20 fixes that representation mismatch without lowering the gate.

## Next CeX-specific audit

Do **not** treat this section as the global next action. Follow `docs/ROADMAP.md` first.

When the roadmap returns to CeX matcher auditing, inspect the first actual production marketplace CeX enrichment generated with `m20` and continue from the highest-priority real `CeX no accepted match`.

GBA SP / `GBA Consolas` remains non-actionable until a genuine console listing proves the category issue. Wii / `Wii Consolas` remains non-actionable until a real case isolates category mapping from hardware variant/residual differences.

## Audit-first rules
- Confirm current `main`, matcher version, and freshest outputs/cache first.
- No branch or functional-code change until a real defect is reproduced and explained.
- Prefer production cases and real CeX products; add cross-platform/variant negative controls when relevant.
- Do not loosen global thresholds/budgets/aliases for a single case without evidence.
- If a miss disappears on the current matcher, keep auditing instead of forcing a PR.
- Keep this file as technical evidence/history; never use it as a competing priority queue.
