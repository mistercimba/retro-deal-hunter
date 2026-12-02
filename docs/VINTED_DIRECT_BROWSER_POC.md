# Vinted direct-browser POC

Issue: #299

## Goal

Prove whether the hunter can replace the Scrappa Vinted middleman with its own provider while preserving the existing normalized Vinted pipeline contract.

This is a technical proof, not a production cutover.

## Architecture

`provider -> normalized Vinted search/detail data -> existing seen/feedback/triage/Fresh/review/valuation pipeline`

Two providers currently exist behind the same boundary:

- `scrappa` — current production-compatible adapter and default;
- `direct-browser` — POC adapter using ordinary headful Microsoft Edge and public Vinted pages.

Search and item-details are both provider-neutral. The direct provider reports zero Scrappa credits.

## Direct-browser boundaries

The POC uses:

- `https://www.vinted.pt/catalog` public catalogue pages;
- public `https://www.vinted.pt/items/<id>...` item pages;
- browser-native request identity;
- one ordinary browser session reused across the bounded probe;
- visible/public DOM and metadata only.

It does not use:

- unofficial/private Vinted APIs;
- reverse-engineered app endpoints;
- login/session token extraction;
- fake User-Agent/header identity;
- proxies/VPN/IP rotation;
- stealth/fingerprint plugins;
- CAPTCHA bypass.

## Public discovery contract

The catalogue adapter derives stable item identity from public `/items/<id>` URLs and parses the accessible card/image text for the fields already required by `normalizeVintedSearchItem()`:

- item ID;
- canonical public item URL;
- title;
- price/currency;
- condition when exposed;
- optional brand/size/photo URL.

The existing normalizer, feedback handling, seen-state, query rotation, pagination and triage remain downstream of the provider.

## Public detail contract

The detail adapter opens the canonical public item page and reads public/visible page metadata such as:

- title;
- description when present;
- canonical URL;
- primary image and public image URLs.

Existing candidate fields remain fallback evidence for price/condition/title through `normalizeVintedDetail()`.

## Live canary

`.github/workflows/vinted-direct-probe.yml` is deliberately bounded and non-production:

1. one public catalogue navigation;
2. one public item navigation for the first parsed result;
3. zero repository data writes;
4. zero Scrappa credentials/credits.

Success requires parseable stable search identity plus a usable public detail page.

## Promotion gates

Do not switch production from Scrappa solely because the canary is green. Before cutover:

1. normal PR regressions must pass;
2. bounded direct-browser canary must pass;
3. replay/shadow comparison against captured Scrappa output must measure ID/title/price/condition/ordering/category parity;
4. total source failure must remain fail-closed and must never overwrite healthy state as an empty market;
5. production/runtime access-policy risk must be explicitly accepted/resolved separately from technical feasibility;
6. only then may the Vinted workflow move to the direct provider and remove `SCRAPPA_API_KEY` from normal discovery/enrichment.
