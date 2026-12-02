import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { buildOlxSerpReview } from './olx-serp-review.mjs';
import { OLX_FRESH_EVIDENCE_VERSION } from './publish-fresh-listings.mjs';

const now = '2026-09-11T17:30:00.000Z';
const serp = (overrides = {}) => ({
  source: 'olx',
  listingId: 'IDBASE1',
  title: 'Final Fantasy X PS2',
  price: 12,
  currency: 'EUR',
  platform: 'PS2',
  url: 'https://www.olx.pt/d/anuncio/final-fantasy-x-ps2-IDBASE1.html',
  firstSeenAt: '2026-09-11T17:08:53.172Z',
  lastSeenAt: '2026-09-11T17:08:53.172Z',
  category: 'SERP PlayStation retro',
  priority: 120,
  confidence: 'title',
  evidenceVersion: OLX_FRESH_EVIDENCE_VERSION,
  evidence: 'title-platform',
  isBundle: false,
  ...overrides
});

{
  const payload = buildOlxSerpReview({ items: [serp()] }, { now, maxItems: 12, maxAgeMinutes: 90 });
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].dealType, 'Single');
  assert.equal(payload.items[0].skipAutomatedValuation, undefined);
  assert.equal(payload.items[0].identifiedTargetPriority, 120);
  assert.equal(payload.meta.valuationEligible, 1);
  assert.equal(payload.meta.valuationBlocked, 0);
}

{
  const payload = buildOlxSerpReview({ items: [serp({
    listingId: 'IDBUNDLE1',
    title: 'Lote de Jogos PC, PS1, PS2, PS3 e PSP Originais Marvila',
    url: 'https://www.olx.pt/d/anuncio/lote-jogos-IDBUNDLE1.html',
    platform: 'PS1',
    isBundle: true,
    price: 100
  })] }, { now, maxItems: 12, maxAgeMinutes: 90 });
  assert.equal(payload.items.length, 1, 'unsafe title-only bundle remains visible for review');
  assert.equal(payload.items[0].dealType, 'Bundle');
  assert.equal(payload.items[0].skipAutomatedValuation, true, 'bundle valuation must fail closed when indexed title alone cannot identify safe components');
  assert.equal(payload.meta.valuationEligible, 0);
  assert.equal(payload.meta.valuationBlocked, 1);
}

{
  const payload = buildOlxSerpReview({ items: [
    serp({ listingId: 'IDOLD1', lastSeenAt: '2026-09-11T15:00:00.000Z' }),
    serp({ listingId: 'IDNONSERP1', category: 'PS2', lastSeenAt: '2026-09-11T17:20:00.000Z' }),
    serp({ listingId: 'IDLEGACY1', evidenceVersion: 1, lastSeenAt: '2026-09-11T17:20:00.000Z' }),
    { ...serp({ listingId: 'IDVINTED1' }), source: 'vinted' }
  ] }, { now, maxItems: 12, maxAgeMinutes: 90 });
  assert.equal(payload.items.length, 0, 'review lane must consume only recent evidence-v2 OLX SERP recovery rows');
}

{
  const rows = Array.from({ length: 16 }, (_, index) => serp({
    listingId: `IDCAP${index}`,
    title: `Final Fantasy ${index} PS2`,
    url: `https://www.olx.pt/d/anuncio/final-fantasy-${index}-IDCAP${index}.html`,
    priority: 100 + index,
    lastSeenAt: '2026-09-11T17:25:00.000Z'
  }));
  const payload = buildOlxSerpReview({ items: rows }, { now, maxItems: 12, maxAgeMinutes: 90 });
  assert.equal(payload.items.length, 12, 'SERP review work is hard-bounded');
  assert.equal(payload.items[0].id, 'IDCAP15', 'higher discovery priority is retained first');
  assert.equal(payload.items.at(-1).id, 'IDCAP4');
  assert.equal(payload.meta.eligibleBeforeCap, 16);
}

{
  const payload = buildOlxSerpReview({ items: [serp({
    listingId: 'IDCONSOLE1',
    title: 'Consola Playstation 2 Slim com cabos',
    url: 'https://www.olx.pt/d/anuncio/consola-playstation-2-slim-IDCONSOLE1.html',
    price: 25,
    isBundle: false
  })] }, { now, maxItems: 12, maxAgeMinutes: 90 });
  assert.equal(payload.items[0].dealType, 'Console lead', 'title-only recovery preserves existing console/game classification');
  assert.equal(payload.items[0].skipAutomatedValuation, undefined, 'buyer-profile policy remains responsible for downstream console deal suppression');
}

{
  const payload = buildOlxSerpReview({ items: [
    serp({
      listingId: 'IDJzXhL',
      title: 'Sony PlayStation 2 Fat (PS2 Fat) Vila Real (Nossa Senhora Da ...',
      url: 'https://www.olx.pt/d/anuncio/sony-playstation-2-fat-ps2-fat-IDJzXhL.html',
      platform: 'PS2',
      price: 70
    }),
    serp({
      listingId: 'IDITDsY',
      title: 'Consola Gamecube Arcos E Mogofores',
      url: 'https://www.olx.pt/d/anuncio/consola-gamecube-IDITDsY.html',
      platform: 'GameCube',
      price: 95
    }),
    serp({
      listingId: 'IDHrEJx',
      title: 'Dragon Ball Z Budokai Tenkaichi PS2 Algés, Linda-A-Velha E Cruz ...',
      url: 'https://www.olx.pt/d/anuncio/dragon-ball-z-budokai-tenkaichi-ps2-IDHrEJx.html',
      platform: 'PS2',
      price: 30
    })
  ] }, { now, maxItems: 12, maxAgeMinutes: 90 });
  const byId = new Map(payload.items.map((item) => [item.id, item]));
  assert.equal(byId.get('IDJzXhL')?.dealType, 'Console lead', 'live PS2 Fat SERP hardware title must not enter game valuation as Single');
  assert.equal(byId.get('IDITDsY')?.dealType, 'Console lead', 'live GameCube console SERP hardware title must not enter game valuation as Single');
  assert.equal(byId.get('IDHrEJx')?.dealType, 'Single', 'live PS2 game control must remain a Single game');
}

{
  const workflow = await fs.readFile(new URL('../.github/workflows/olx-fresh-listings.yml', import.meta.url), 'utf8');
  const valuationJob = workflow.slice(workflow.indexOf('\n  valuation:'));
  assert.match(workflow, /scripts\/run-olx-serp-valuation\.mjs/, 'post-merge trigger and preflight must include the isolated valuation runner');
  assert.match(valuationJob, /node scripts\/run-olx-serp-valuation\.mjs/, 'production valuation must use the isolated wrapper');
  assert.doesNotMatch(valuationJob, /node scripts\/enrich-cex-semantic\.mjs\s*$/m,
    'workflow must not invoke the shared semantic valuation stack directly');
  assert.match(valuationJob, /data\/olx-serp-\*\.json/, 'publication must stage isolated OLX SERP JSON outputs');
  assert.match(valuationJob, /data\/olx-serp-\*\.md/, 'publication must stage isolated OLX SERP markdown outputs');
  assert.doesNotMatch(valuationJob, /data\/marketplace-valuation-queue\.json/,
    'incident lane must not publish the canonical marketplace valuation queue');
  assert.doesNotMatch(valuationJob, /data\/deal-shortlist\.json|data\/deal-recall-audit\.json/,
    'incident lane must not overwrite canonical cross-market reports');
}

await import('./test-olx-serp-valuation-isolation.mjs');

console.log('OLX SERP review/valuation handoff and isolation tests passed.');
