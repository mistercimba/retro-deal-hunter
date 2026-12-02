import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { serpListingTimeSignal, serpPayloadToSyntheticOlxHtml } from './olx-serp-fresh.mjs';
import {
  buildOlxSerpRecallAudit,
  buildOlxSerpRecallMarkdown,
  olxRecallBuckets,
  recordOlxSerpRecallRun,
  updateOlxSerpRecallState
} from './olx-serp-recall-audit.mjs';

const observedAt = '2026-09-11T16:00:00.000Z';
const hours = serpListingTimeSignal('há 17 horas ... 95 €: Consola Gamecube', new Date(observedAt));
assert.deepEqual(hours, {
  kind: 'relative', unit: 'hours', amount: 17, ageMinutes: 1020, precisionMinutes: 60,
  estimatedPublishedAt: '2026-09-10T23:00:00.000Z', publishedDate: null
});
const dated = serpListingTimeSignal('04/09/2026 ... 30 €: Jogo PS2', new Date(observedAt));
assert.equal(dated.kind, 'date');
assert.equal(dated.ageMinutes, 7 * 24 * 60);
assert.equal(dated.publishedDate, '2026-09-04');
assert.equal(dated.estimatedPublishedAt, null, 'day-only provider dates must not invent a time of day');

const captured = [];
serpPayloadToSyntheticOlxHtml({ organic_results: [{
  title: 'Consola Gamecube • OLX.pt',
  link: 'https://www.olx.pt/d/anuncio/consola-gamecube-IDGC1.html',
  snippet: 'há 17 horas ... 95 €: Consola Gamecube'
}] }, {
  now: new Date(observedAt),
  onListing: (row) => captured.push(row),
  queryFamily: 'SERP Nintendo retro',
  queryKey: 'jogos nintendo'
});
assert.equal(captured.length, 1);
assert.equal(captured[0].listingId, 'IDGC1');
assert.equal(captured[0].queryFamily, 'SERP Nintendo retro');
assert.equal(captured[0].providerTime.ageMinutes, 1020);

const result = {
  additions: [{ listingId: 'IDGC1' }],
  evidenceRejected: 1,
  feed: { meta: { addedThisRun: 1 } },
  notifications: { notificationCount: 1 },
  search: {
    requests: 3, successfulRequests: 3, errorCount: 0,
    queries: [
      { label: 'SERP Nintendo retro', query: 'jogos nintendo', uniqueIds: 2, pagesFetched: 1, errors: [] },
      { label: 'SERP PlayStation retro', query: 'jogos playstation', uniqueIds: 1, pagesFetched: 1, errors: [] },
      { label: 'SERP handheld Sega', query: 'jogos sega', uniqueIds: 0, pagesFetched: 1, errors: [] }
    ]
  }
};
const observations = [
  captured[0],
  { ...captured[0], queryFamily: 'SERP PlayStation retro' },
  {
    listingId: 'IDPS2', url: 'https://www.olx.pt/d/anuncio/lote-jogos-ps2-IDPS2.html',
    title: 'Lote jogos PS2', price: 30, observedAt, queryFamily: 'SERP PlayStation retro', queryKey: 'jogos playstation',
    providerTime: { kind: 'relative', unit: 'days', amount: 4, ageMinutes: 5760, precisionMinutes: 1440, estimatedPublishedAt: '2026-09-07T16:00:00.000Z', publishedDate: null }
  }
];
const updated = updateOlxSerpRecallState({ version: 1, runs: [], listings: {} }, { observedAt, result, observations, retentionDays: 14 });
assert.equal(updated.run.safeCards, 2);
assert.equal(updated.run.duplicateAppearancesAcrossQueries, 1);
assert.equal(updated.run.firstObservedThisRun, 2);
assert.deepEqual(updated.state.listings.IDGC1.queryFamilies, ['SERP Nintendo retro', 'SERP PlayStation retro']);
assert.equal(updated.state.listings.IDGC1.everEvidenceAccepted, true);
assert.equal(updated.state.listings.IDPS2.everEvidenceAccepted, false);
const capped = updateOlxSerpRecallState(updated.state, {
  observedAt: '2026-09-11T16:30:00.000Z', result, observations, retentionDays: 14, maxListings: 1
});
assert.equal(Object.keys(capped.state.listings).length, 1, 'shadow listing provenance has a hard numeric cap in addition to time retention');
assert.equal(capped.state.meta.maxListings, 1);

const baseline = {
  comparisonWindowDays: 7,
  directHealthyCutoff: '2026-09-11T07:28:22.410Z',
  healthyRuns: [{ generatedAt: '2026-09-11T07:28:22.410Z', searchCount: 62, searchRequests: 100, directLinksFound: 2164, eligible: 114, newOrReevaluatedCandidates: 4 }]
};
const directSeen = { ids: {
  OLDGC: { firstSeenAt: '2026-09-10T07:00:00Z', url: 'https://www.olx.pt/d/anuncio/jogo-gamecube-OLDGC.html' },
  OLDZ: { firstSeenAt: '2026-09-09T07:00:00Z', url: 'https://www.olx.pt/d/anuncio/zelda-n64-OLDZ.html' },
  TOOOLD: { firstSeenAt: '2026-08-01T07:00:00Z', url: 'https://www.olx.pt/d/anuncio/ps2-TOOOLD.html' }
} };
const audit = buildOlxSerpRecallAudit({ state: updated.state, directSeen, baseline, downstreamAudit: { timings: { example: true } }, now: observedAt });
assert.equal(audit.exactRecallPercent, null, 'historical profile evidence must never be presented as exact recall');
assert.match(audit.exactRecallUnavailableReason, /no legitimate contemporaneous listing-level ground truth/i);
assert.equal(audit.comparison.historicalDirectUniqueFirstSeen, 2);
assert.equal(audit.comparison.currentSerpUniqueSafeListings, 2);
assert.equal(audit.providerAgeAtFirstObservationMinutes.count, 2);
assert.equal(audit.providerAgeAtFirstObservationMinutes.p50, 1020);
assert.equal(audit.bucketCoverage.currentSerp.gamecube, 1);
assert.equal(audit.bucketCoverage.currentSerp.ps2, 1);
assert.equal(audit.bucketCoverage.historicalDirect.zelda, 1);
assert.ok(olxRecallBuckets('Consola GameCube com jogos').includes('console-hardware'));
assert.match(buildOlxSerpRecallMarkdown(audit), /this is not a recall percentage/i);

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-serp-recall-'));
try {
  const statePath = path.join(root, 'state.json');
  const auditJsonPath = path.join(root, 'audit.json');
  const auditMdPath = path.join(root, 'audit.md');
  const directSeenPath = path.join(root, 'seen.json');
  const downstreamAuditPath = path.join(root, 'downstream.json');
  const baselinePath = path.join(root, 'baseline.json');
  await fs.writeFile(directSeenPath, JSON.stringify(directSeen));
  await fs.writeFile(downstreamAuditPath, JSON.stringify({ timings: { example: true } }));
  await fs.writeFile(baselinePath, JSON.stringify({ ...baseline, serpRetentionDays: 14 }));
  const recorded = await recordOlxSerpRecallRun({ observedAt, result, observations, statePath, auditJsonPath, auditMdPath, directSeenPath, downstreamAuditPath, baselinePath });
  assert.equal(recorded.audit.exactRecallPercent, null);
  assert.equal(JSON.parse(await fs.readFile(statePath, 'utf8')).meta.listingCount, 2);
  assert.equal(JSON.parse(await fs.readFile(auditJsonPath, 'utf8')).recoveryRuns.count, 1);
  assert.match(await fs.readFile(auditMdPath, 'utf8'), /Exact recall: \*\*unavailable\*\*/);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('OLX SERP recall/index-delay audit tests passed.');
