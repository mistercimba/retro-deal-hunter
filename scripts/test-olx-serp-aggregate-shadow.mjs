import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { olxFreshCardEvidence } from './publish-fresh-listings.mjs';
import { serpPayloadToSyntheticOlxHtml } from './olx-serp-fresh.mjs';
import {
  mergeOlxAggregateShadowState,
  parseStrictCategorySnippetLeads,
  processOlxAggregateShadowRows,
  resolveOlxAggregateShadowIdentities
} from './olx-serp-aggregate-shadow.mjs';

const observedAt = '2026-09-12T10:05:00.000Z';
const family = 'SERP handheld Sega Wii';
const aggregateUrl = 'https://www.olx.pt/tecnologia-e-informatica/videojogos-consolas/';
const acceptedSnippet = 'nitendo 3DS XL vermelha. Usado. 140 €. Fátima. Hoje às 10:00';
const accessorySnippet = 'Sensor movimento nitendo Wii. Usado. 10 €. Lisboa. Hoje às 09:55';

{
  const parsed = parseStrictCategorySnippetLeads({
    snippet: acceptedSnippet,
    aggregationUrl: aggregateUrl,
    queryFamily: family,
    queryKey: 'jogos sega',
    observedAt
  });
  assert.equal(parsed.rejectedReason, null);
  assert.equal(parsed.leads.length, 1);
  assert.equal(parsed.leads[0].listingId, null);
  assert.equal(parsed.leads[0].detailUrl, null);
  assert.equal(parsed.leads[0].price, 140);
  assert.equal(olxFreshCardEvidence({ title: parsed.leads[0].title, price: 140, currency: 'EUR', url: aggregateUrl, matches: [] }).accepted, true);
}

{
  const parsed = parseStrictCategorySnippetLeads({
    snippet: `${acceptedSnippet} Outra oferta. 20 €.`,
    aggregationUrl: aggregateUrl,
    queryFamily: family,
    observedAt
  });
  assert.equal(parsed.leads.length, 0);
  assert.equal(parsed.rejectedReason, 'ambiguous-price-count');
}

{
  const aggregateRows = [];
  const canonical = [];
  const html = serpPayloadToSyntheticOlxHtml({
    organic_results: [
      {
        title: 'Nintendo 3DS XL • OLX.pt',
        link: 'https://www.olx.pt/d/anuncio/nintendo-3ds-xl-IDCANON1.html',
        snippet: 'há 2 dias ... 150 €: Nintendo 3DS XL completa.'
      },
      {
        title: 'Consolas Nintendo usadas • OLX.pt',
        link: aggregateUrl,
        snippet: acceptedSnippet
      }
    ]
  }, {
    now: new Date(observedAt),
    queryFamily: family,
    queryKey: 'jogos sega',
    onListing: (row) => canonical.push(row),
    onAggregateResult: (row) => aggregateRows.push(row)
  });

  assert.equal(canonical.length, 1);
  assert.equal(aggregateRows.length, 1);
  assert.match(html, /IDCANON1/);
  assert.doesNotMatch(html, /nitendo 3DS XL vermelha/,
    'aggregate-only evidence must never be converted into a synthetic OLX listing card');
}

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-serp-aggregate-shadow-'));
try {
  const statePath = path.join(root, 'shadow.json');
  const rows = [
    { aggregationUrl: aggregateUrl, snippet: acceptedSnippet, observedAt, queryFamily: family, queryKey: 'jogos sega' },
    { aggregationUrl: aggregateUrl, snippet: accessorySnippet, observedAt, queryFamily: family, queryKey: 'jogos sega' }
  ];

  const first = await processOlxAggregateShadowRows({
    rows,
    evidenceFilter: olxFreshCardEvidence,
    observedAt,
    statePath
  });
  assert.equal(first.rawAggregateCount, 2);
  assert.equal(first.strictAggregateCount, 2);
  assert.equal(first.shadowEligibleCount, 1);
  assert.equal(first.newShadowCount, 1);
  assert.equal(first.repeatShadowCount, 0);
  assert.equal(first.rejectionCounts['fresh:accessory-only-title'], 1);

  const state1 = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.equal(state1.version, 2);
  assert.equal(state1.items.length, 1);
  assert.equal(state1.items[0].listingId, null);
  assert.equal(state1.items[0].detailUrl, null);
  assert.equal(state1.items[0].observationCount, 1);
  assert.equal(state1.items[0].title, 'nitendo 3DS XL vermelha');
  assert.equal(state1.items[0].platform, '3DS');

  const secondAt = '2026-09-12T10:35:00.000Z';
  const second = await processOlxAggregateShadowRows({
    rows: [{ ...rows[0], observedAt: secondAt }],
    evidenceFilter: olxFreshCardEvidence,
    observedAt: secondAt,
    statePath
  });
  assert.equal(second.newShadowCount, 0);
  assert.equal(second.repeatShadowCount, 1);
  const state2 = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.equal(state2.items[0].observationCount, 2);
  assert.equal(state2.items[0].firstSeenAt, observedAt);
  assert.equal(state2.items[0].lastSeenAt, secondAt);

  const canonicalMatch = {
    listingId: 'IDRESOLVE1',
    url: 'https://www.olx.pt/d/anuncio/nintendo-3ds-xl-vermelha-IDRESOLVE1.html',
    title: 'Nintendo 3DS XL vermelha',
    price: 140,
    observedAt: '2026-09-12T10:40:00.000Z',
    queryFamily: family,
    queryKey: 'jogos sega'
  };
  const resolved = resolveOlxAggregateShadowIdentities(state2, [canonicalMatch], {
    evidenceFilter: olxFreshCardEvidence,
    observedAt: '2026-09-12T10:40:00.000Z'
  });
  assert.equal(resolved.stats.resolvedCount, 1);
  assert.equal(resolved.stats.ambiguousCount, 0);
  assert.equal(resolved.state.items[0].listingId, 'IDRESOLVE1');
  assert.equal(resolved.state.items[0].detailUrl, canonicalMatch.url);
  assert.equal(resolved.state.items[0].identityResolution.status, 'resolved');
  assert.equal(resolved.state.items[0].identityResolution.priceExact, true);
  assert.equal(resolved.state.items[0].identityResolution.platformExact, true);
  assert.equal(resolved.state.items[0].identityResolution.locationExact, false);
  assert.ok(resolved.state.items[0].identityResolution.leadTimeMs >= 0);

  const preserved = mergeOlxAggregateShadowState(resolved.state, [{
    ...first.accepted[0],
    observedAt: '2026-09-12T11:00:00.000Z'
  }], {
    observedAt: '2026-09-12T11:00:00.000Z'
  });
  assert.equal(preserved.state.items[0].listingId, 'IDRESOLVE1',
    'later aggregate observations must not erase a resolved canonical identity');
  assert.equal(preserved.state.items[0].identityResolution.status, 'resolved');

  const priceMismatch = resolveOlxAggregateShadowIdentities(state2, [{ ...canonicalMatch, price: 150 }], {
    evidenceFilter: olxFreshCardEvidence,
    observedAt: '2026-09-12T10:40:00.000Z'
  });
  assert.equal(priceMismatch.stats.resolvedCount, 0);
  assert.equal(priceMismatch.stats.unresolvedCount, 1);
  assert.equal(priceMismatch.state.items[0].listingId, null);

  const ambiguous = resolveOlxAggregateShadowIdentities(state2, [
    canonicalMatch,
    {
      ...canonicalMatch,
      listingId: 'IDRESOLVE2',
      url: 'https://www.olx.pt/d/anuncio/nintendo-3ds-xl-vermelha-IDRESOLVE2.html'
    }
  ], {
    evidenceFilter: olxFreshCardEvidence,
    observedAt: '2026-09-12T10:40:00.000Z'
  });
  assert.equal(ambiguous.stats.resolvedCount, 0);
  assert.equal(ambiguous.stats.ambiguousCount, 1);
  assert.equal(ambiguous.state.items[0].listingId, null,
    'ambiguous canonical candidates must remain unresolved');

  const unchangedBefore = await fs.readFile(statePath, 'utf8');
  const rejectedOnlyAt = '2026-09-12T11:05:00.000Z';
  const rejectedOnly = await processOlxAggregateShadowRows({
    rows: [{ ...rows[1], observedAt: rejectedOnlyAt }],
    evidenceFilter: olxFreshCardEvidence,
    observedAt: rejectedOnlyAt,
    statePath
  });
  assert.equal(rejectedOnly.shadowEligibleCount, 0);
  assert.equal(await fs.readFile(statePath, 'utf8'), unchangedBefore,
    'a run with no accepted/expired/capped aggregate evidence must not rewrite shadow state');

  const expired = mergeOlxAggregateShadowState({
    items: [{ ...state2.items[0], lastSeenAt: '2026-08-01T00:00:00.000Z' }]
  }, [], {
    observedAt: secondAt,
    retentionDays: 14,
    maxEntries: 1000
  });
  assert.equal(expired.state.items.length, 0);
  assert.equal(expired.stats.expiredCount, 1);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('OLX SERP aggregate shadow tests passed.');
