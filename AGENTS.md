# Retro Deal Hunter — working agreement

This **public** repository runs the automated marketplace searches (Vinted, OLX, CeX, PriceCharting) that used to live in the private `mistercimba/vinted-retro-search` monorepo. It was split out on 2026-12-02 (vinted-retro-search#485) so GitHub-hosted Actions run without the private-repo minute cap. The Collection app, the Wishlist and the old history stay private in `vinted-retro-search`.

## Public-repository rules

- Everything committed here is public. Never commit credentials, tokens, webhook URLs, personal data about the owner, or private Collection data (copies, photos, notes, Blob paths or exports).
- Credentials live only in GitHub Actions secrets (`DISCORD_SHADOW_WEBHOOK_URL`, `GEMINI_API_KEY`). Keep their values out of code, logs and reports. Never ask the owner to paste tokens.
- Operational data under `data/` is derived from public marketplace listings. Do not add fields that identify the owner.

## Working rules

- Write an Issue before implementation and include a "Teste manual — Product Owner" section in every PR description.
- Never merge without explicit owner approval.
- Keep `docs/ROADMAP.md` aligned with each work slice; separate facts from hypotheses.
- Do not bypass failed, pending or missing checks.
- `vendor/collection/` holds the four `hunter-*.mjs` modules copied from the Collection app; keep them in sync deliberately, not implicitly.
- Run `npm run check` (Node ≥ 20, no dependencies) before opening a PR.

## Owner clarifications carried over

- #432 (2026-10-29): “PAL original” means a European PAL release; the original/Standard edition is a soft preference. Do not exclude European Platinum/Classics/etc. merely for that phrase, and do not treat it as authenticity proof. Preserve separately explicit strict edition/Black Label, physical-condition and authenticity requirements. Preference must not change the producer economic signal.
