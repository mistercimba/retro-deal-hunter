import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  bootstrapOlxReviewQueue,
  finishOlxQueueRun,
  mergeOlxDiscoveries,
  needsFirstDetailSelection,
  normalizeOlxReviewQueue,
  olxObservationFingerprint,
  olxQueueScore,
  olxQueueTier,
  olxStrategicDiscoveryEvidence,
  terminalOlxCardReason,
  selectOlxQueueEntries
} from './olx-review-queue.mjs';
import { extractOlxDiscoveries, fetchOlxDetails } from './search-olx.mjs';
import { fetchOlxText } from './olx-fetch-client.mjs';

const discoveredAt = '2026-08-24T10:00:00.000Z';
const later = '2026-08-24T11:00:00.000Z';
const discovery = (id, priority) => ({
  id,
  url: `https://www.olx.pt/d/anuncio/listing-${id}.html`,
  matches: [{ label: 'Test', query: `query-${id}`, priority }]
});

// Stable search-card evidence drives the detail budget before any detail page
// is requested. A plausible rare game beats a costly, noisy bundle even when
// the bundle query has the larger collector-target priority.
const cardHtml = await fs.readFile(new URL('../test/fixtures/olx-search-cards.html', import.meta.url), 'utf8');
const cards = extractOlxDiscoveries(cardHtml);
assert.deepEqual(cards[0], {
  id: 'IDRARE1',
  url: 'https://www.olx.pt/d/anuncio/zelda-minish-cap-game-boy-advance-IDRARE1.html',
  title: 'Zelda Minish Cap Game Boy Advance',
  price: 25,
  currency: 'EUR',
  category: 'Consolas e Videojogos',
  location: 'Porto',
  publicationSignal: 'Hoje às 10:15'
});
assert.equal(cards[1].price, 500);
assert.equal(cards[1].location, 'Lisboa');
assert.equal(cards[1].publicationSignal, '18 de agosto de 2026');
let cardQueue = mergeOlxDiscoveries(null, [
  { ...cards[0], matches: [{ label: 'Zelda', query: 'zelda jogo nintendo', priority: 100 }] },
  { ...cards[1], matches: [{ label: 'Bundle', query: 'lote jogos retro', priority: 130 }] }
], discoveredAt);
assert.deepEqual(selectOlxQueueEntries(cardQueue, 1).map(({ id }) => id), ['IDRARE1']);

const provenanceTrap = mergeOlxDiscoveries(null, [
  { id: 'switch', url: 'https://example.test/switch', title: 'Super Mario Odyssey Nintendo Switch', price: 25,
    matches: [{ label: 'Zelda NES', query: 'zelda nes', priority: 999 }] },
  { id: 'collector', url: 'https://example.test/collector', title: 'Zelda Minish Cap Game Boy Advance', price: 25,
    matches: [{ label: 'GBA', query: 'zelda game boy advance', priority: 40 }] }
], discoveredAt);
assert.deepEqual(selectOlxQueueEntries(provenanceTrap, 1).map(({ id }) => id), ['collector'],
  'raw priority from an irrelevant Zelda query must not move an ordinary Switch title ahead of a matching collector card');

const legitimateGame = {
  id: 'ID-legitimate-game',
  url: 'https://www.olx.pt/d/anuncio/legitimate-ID-legitimate-game.html',
  title: 'Jogo Nintendo DS Professor Layton',
  price: 25,
  matches: [{ label: 'DS', query: 'jogos nintendo ds', priority: 70 }]
};
for (const [id, title, price] of [
  ['ID-price-list', 'Jogos Nintendo DS e 3DS - Ver lista com preços', 3],
  ['ID-unit-sale', 'Jogos Nintendo DS - Venda à unidade', 5],
  ['ID-sold-unit', 'Jogos 3DS vendido à unidade', 4],
  ['ID-per-unit', 'Jogos Nintendo DS preço por unidade', 3],
  ['ID-per-game', 'Jogos Nintendo DS preço por jogo', 5],
  ['ID-each-game', 'Jogos Nintendo DS cada jogo', 4],
  ['ID-accessory', 'Acessórios Nintendo DS', 3]
]) {
  const noise = { id, url: `https://www.olx.pt/d/anuncio/noise-${id}.html`, title, price,
    matches: [{ label: 'DS', query: 'jogos nintendo ds', priority: 70 }] };
  const ranked = selectOlxQueueEntries(mergeOlxDiscoveries(null, [noise, legitimateGame], discoveredAt), 2);
  assert.equal(ranked[0].id, legitimateGame.id, `${title} must not win from its teaser price`);
}

// Short platform terms are excluded consistently from both sides of the ratio.
assert.equal(olxQueueScore(legitimateGame), olxQueueScore({
  ...legitimateGame,
  matches: [{ label: 'DS', query: 'jogos nintendo', priority: 70 }]
}));

// Unknown future card shapes retain their query evidence and remain eligible.
cardQueue = mergeOlxDiscoveries(cardQueue, [discovery('ID-unknown-shape', 500)], discoveredAt);
assert.ok(selectOlxQueueEntries(cardQueue, 10).some(({ id }) => id === 'ID-unknown-shape'));

// Global aging used to let repeatedly deferred search noise swamp genuinely
// promising new cards. Tier boundaries now keep that aging local.
const schedulingRegression = mergeOlxDiscoveries(null, [
  { ...discovery('old-noise', 500), title: 'Cabo PS5 - catálogo, preço por unidade', price: 5 },
  { ...discovery('fresh-opportunity', 50), title: 'Zelda GameCube', price: 20 }
], discoveredAt);
schedulingRegression.entries['old-noise'].deferredRuns = 9;
assert.deepEqual(selectOlxQueueEntries(schedulingRegression, 1).map(({ id }) => id), ['fresh-opportunity'],
  'nine deferred runs must not promote a cable/PS5/catalogue card over a fresh Zelda/GameCube card');
assert.equal(terminalOlxCardReason(schedulingRegression.entries['old-noise']), 'per-item-catalogue');

// An old unknown card is neither terminal nor allowed to consume the reserved
// majority, but gets one of the explicitly bounded fairness slots.
const fairnessQueue = mergeOlxDiscoveries(null, [
  ...Array.from({ length: 5 }, (_, index) => ({
    ...discovery(`normal-${index}`, 50), title: `Nintendo jogo ${index}`, price: 25
  })),
  discovery('aged-unknown', 50),
  discovery('fresh-unknown', 50)
], discoveredAt);
fairnessQueue.entries['aged-unknown'].deferredRuns = 7;
assert.ok(selectOlxQueueEntries(fairnessQueue, 5, Date.now(), { priorityShare: 0.8 })
  .some(({ id }) => id === 'aged-unknown'), 'an aged unknown shape receives the single fairness slot');
assert.equal(selectOlxQueueEntries(fairnessQueue, 5, Date.now(), { priorityShare: 0.8 })
  .filter(({ id }) => id === 'aged-unknown').length, 1, 'fairness work remains bounded');

for (const candidate of [
  { id: 'wanted', url: 'https://example.test/wanted', title: 'Procuro jogos GameCube' },
  { id: 'accessory', url: 'https://example.test/accessory', title: 'Cabo adaptador Nintendo DS' },
  { id: 'unsupported', url: 'https://example.test/unsupported', title: 'Consola PS5' },
  { id: 'catalogue', url: 'https://example.test/catalogue', title: 'Jogos DS, preço por jogo' },
  { id: 'malformed', url: 'not a URL', title: 'Zelda' }
]) assert.ok(terminalOlxCardReason(candidate));
assert.equal(terminalOlxCardReason({ id: 'unknown', url: 'https://example.test/unknown' }), null);

for (const [id, title] of [
  ['mixed-switch', 'Nintendo Switch + PS5 jogos'],
  ['mixed-3ds', 'PS4 + Nintendo 3DS jogos'],
  ['mixed-master-system', 'Xbox + Master System jogos'],
  ['mixed-mega-cd', 'PS5 + Mega-CD jogos']
]) {
  assert.equal(terminalOlxCardReason({ id, url: `https://example.test/${id}`, title }), null,
    `${title} contains supported target evidence and must reach detail review`);
}
assert.equal(terminalOlxCardReason({
  id: 'pure-ps5', url: 'https://example.test/pure-ps5', title: 'Consola PS5 com jogos'
}), 'unsupported-platform');

// Opportunity is a semantic tier, not a one-run freshness flag. Even while
// two stronger fresh opportunities arrive for one primary slot on every run,
// the persisted target gains bounded priority inside tier 1 and makes progress.
let opportunityQueue = null;
let deferredOpportunitySelectedAt = null;
for (let run = 1; run <= 5; run += 1) {
  const arrivals = Array.from({ length: 2 }, (_, index) => ({
    ...discovery(`fresh-opportunity-${run}-${index}`, 50),
    title: `Zelda GameCube lote 10 jogos ${run}-${index}`,
    price: 20
  }));
  if (run === 1) arrivals.push({
    ...discovery('persisted-opportunity', 50), title: 'Zelda GameCube', price: 20
  });
  opportunityQueue = mergeOlxDiscoveries(opportunityQueue, arrivals,
    `2026-08-24T1${run}:00:00.000Z`);
  const [selected] = selectOlxQueueEntries(opportunityQueue, 1);
  if (selected.id === 'persisted-opportunity') deferredOpportunitySelectedAt = run;
  finishOlxQueueRun(opportunityQueue, { selectedIds: [selected.id], successfulIds: [selected.id] });
  if (deferredOpportunitySelectedAt) break;
}
assert.ok(deferredOpportunitySelectedAt > 1 && deferredOpportunitySelectedAt <= 5,
  'a high-quality opportunity deferred on run 1 must eventually beat sustained fresh arrivals');

// A deployment migrating from the pre-queue candidates file must carry its
// deferred backlog even when the next search page no longer contains the item.
let migrated = bootstrapOlxReviewQueue(null, {
  meta: { generatedAt: discoveredAt },
  items: [{
    id: 'ID-pre-existing',
    url: 'https://www.olx.pt/d/anuncio/old-ID-pre-existing.html',
    deferred: true,
    platform: 'Unconfirmed',
    priority: 125,
    searchMatches: [{ label: 'Bundle', query: 'old search' }]
  }]
}, later);
migrated = mergeOlxDiscoveries(migrated, [], later);
const migratedSelection = selectOlxQueueEntries(migrated, 1);
assert.deepEqual(migratedSelection.map(({ id }) => id), ['ID-pre-existing']);
assert.equal(migratedSelection[0].url, 'https://www.olx.pt/d/anuncio/old-ID-pre-existing.html');
assert.deepEqual(migratedSelection[0].searchMatches, [{ label: 'Bundle', query: 'old search', priority: 125 }]);
assert.equal(migratedSelection[0].firstDiscoveredAt, discoveredAt);
finishOlxQueueRun(migrated, { selectedIds: ['ID-pre-existing'], successfulIds: ['ID-pre-existing'] });
assert.equal(migrated.entries['ID-pre-existing'], undefined);

// The marker prevents stale candidate output from resurrecting completed work.
assert.equal(Object.keys(bootstrapOlxReviewQueue(migrated, { items: [discovery('ID-pre-existing', 125)] }).entries).length, 0);

// Run one has a detail budget of one, so the lower-scoring listing is persisted.
let queue = mergeOlxDiscoveries(null, [
  { ...discovery('ID-selected', 150), title: 'Zelda Game Boy Advance', price: 25 },
  { ...discovery('ID-deferred', 100), title: 'Ordinary listing', price: 25 }
], discoveredAt);
const runOne = selectOlxQueueEntries(queue, 1);
assert.deepEqual(runOne.map(({ id }) => id), ['ID-selected']);
finishOlxQueueRun(queue, { selectedIds: ['ID-selected'], successfulIds: ['ID-selected'] });
assert.equal(queue.entries['ID-deferred'].deferredRuns, 1);

// Run two discovers nothing (the listing is absent from search HTML), but the
// durable queue still sends the deferred listing through detail and review.
queue = mergeOlxDiscoveries(queue, [], later);
const runTwo = selectOlxQueueEntries(queue, 1);
const reviewed = runTwo.map(({ id }) => id);
finishOlxQueueRun(queue, { selectedIds: reviewed, successfulIds: reviewed });
assert.deepEqual(reviewed, ['ID-deferred']);
assert.equal(queue.entries['ID-deferred'], undefined);

queue = mergeOlxDiscoveries(queue, [discovery('ID-retry', 80)], later);
finishOlxQueueRun(queue, { selectedIds: ['ID-retry'], failures: [{ id: 'ID-retry', status: 503 }] });
assert.equal(queue.entries['ID-retry'].retryCount, 1);
assert.equal(queue.entries['ID-retry'].firstDiscoveredAt, later);
assert.equal(queue.entries['ID-retry'].lastFailure.status, 503);
assert.equal(queue.entries['ID-retry'].lastFailure.attemptCount, 1);
assert.ok(queue.entries['ID-retry'].nextEligibleRetryAt);

// Immediate HTTP retries and future queue retries use distinct policies: OLX
// may reject an immediate retry for 403 while the queue retains it for a later run.
const queueRetryAt = Date.parse(later);
queue = mergeOlxDiscoveries(queue, [discovery('ID-403', 90), discovery('ID-404', 90)], later);
finishOlxQueueRun(queue, {
  selectedIds: ['ID-403', 'ID-404'],
  failures: [
    { id: 'ID-403', status: 403, retryable: false, error: 'Forbidden' },
    { id: 'ID-404', status: 404, retryable: false, error: 'Not found' }
  ],
  now: queueRetryAt
});
assert.equal(queue.entries['ID-403'].retryCount, 1);
assert.equal(queue.entries['ID-403'].lastFailure.status, 403);
assert.equal(queue.entries['ID-404'], undefined);
assert.ok(!selectOlxQueueEntries(queue, 10, queueRetryAt).some(({ id }) => id === 'ID-403'));
assert.ok(selectOlxQueueEntries(queue, 10, queueRetryAt + 5 * 60 * 1000).some(({ id }) => id === 'ID-403'));

const failingEntries = Array.from({ length: 7 }, (_, index) => discovery(`ID-fail-${index}`, 100 - index));
let underlyingHttpCalls = 0;
const detailRun = await fetchOlxDetails(failingEntries, { items: {} }, {
  limit: 5,
  fetchClient: (url, options) => fetchOlxText(url, {
    ...options,
    maxAttempts: 3,
    backoffMs: 1,
    sleepImpl: async () => {},
    fetchImpl: async () => {
      underlyingHttpCalls += 1;
      return { ok: false, status: 503, statusText: 'Injected failure' };
    }
  }),
  sleepClient: async () => {}
});
assert.equal(underlyingHttpCalls, 5);
assert.equal(detailRun.detailAttempts, 5);
assert.equal(detailRun.detailSuccesses, 0);
assert.equal(detailRun.detailFailures, 2);
assert.equal(detailRun.detailDeferred, 5);

function exhaust(card, options) {
  const result = mergeOlxDiscoveries(null, [card], discoveredAt, options);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    finishOlxQueueRun(result, {
      selectedIds: [card.id],
      failures: [{ id: card.id, status: 503, retryable: true }],
      now: Date.parse(later) + attempt
    });
  }
  return result;
}

const todayCard = { ...cards[0], publicationSignal: 'Hoje às 10:15' };
const yesterdayCard = { ...todayCard, publicationSignal: 'Ontem às 10:15' };
assert.equal(olxObservationFingerprint(todayCard), olxObservationFingerprint(yesterdayCard),
  'relative OLX publication labels are metadata, not observation identity');

let exhausted = exhaust(todayCard);
exhausted = mergeOlxDiscoveries(exhausted, [yesterdayCard], '2026-08-25T10:00:00.000Z');
assert.equal(exhausted.entries[todayCard.id].publicationSignal, 'Ontem às 10:15');
assert.equal(exhausted.entries[todayCard.id].retryExhausted, true,
  'Hoje becoming Ontem must not defeat the retry-attempt cap');
assert.deepEqual(selectOlxQueueEntries(exhausted, 1), []);

exhausted = mergeOlxDiscoveries(exhausted, [{ ...yesterdayCard, title: `${yesterdayCard.title} CIB` }],
  '2026-08-25T11:00:00.000Z');
assert.equal(exhausted.entries[todayCard.id].retryExhausted, false, 'a title change reopens detail work');

let priceExhausted = exhaust(todayCard);
priceExhausted = mergeOlxDiscoveries(priceExhausted, [{ ...todayCard, price: todayCard.price + 5 }], later);
assert.equal(priceExhausted.entries[todayCard.id].retryExhausted, false, 'a price change reopens detail work');

let policyExhausted = exhaust(discovery('ID-policy', 100), { detailPolicyVersion: 1 });
policyExhausted = mergeOlxDiscoveries(policyExhausted, [discovery('ID-policy', 100)], later,
  { detailPolicyVersion: 2 });
assert.equal(policyExhausted.entries['ID-policy'].retryExhausted, false,
  'a detail parser/retry policy revision reopens exhausted work');

let cooldownExhausted = exhaust(discovery('ID-cooldown', 100));
cooldownExhausted = mergeOlxDiscoveries(cooldownExhausted, [discovery('ID-cooldown', 100)],
  '2026-08-24T12:00:00.000Z', { exhaustedRetryCooldownMs: 30 * 60 * 1000 });
assert.equal(cooldownExhausted.entries['ID-cooldown'].retryExhausted, false,
  'the configured bounded cooldown reopens exhausted work');

let requested = exhaust(discovery('ID-requested', 100));
const persistentRequest = { 'ID-requested': { forceRetry: true } };
requested = mergeOlxDiscoveries(requested, [], later, { retryRequests: persistentRequest });
assert.equal(requested.entries['ID-requested'].retryExhausted, false,
  'feedback can reopen an already-persisted entry even when search does not rediscover it');
assert.equal(requested.entries['ID-requested'].consumedRetryRequestToken, 'legacy-boolean-request');
for (let attempt = 0; attempt < 8; attempt += 1) {
  finishOlxQueueRun(requested, {
    selectedIds: ['ID-requested'],
    failures: [{ id: 'ID-requested', status: 503, retryable: true }],
    now: Date.parse(later) + attempt
  });
}
requested = mergeOlxDiscoveries(requested, [discovery('ID-requested', 100)],
  '2026-08-24T12:00:00.000Z', { retryRequests: persistentRequest });
assert.equal(requested.entries['ID-requested'].retryExhausted, true,
  'a persistent force flag is consumed once and cannot bypass the retry cap indefinitely');



// Tier-2 strategic scheduling is entry-level metadata: a version-1 queue stays
// intact and receives a deterministic first qualification time on its first run.
const strategicNow = Date.parse('2026-09-21T10:00:00.000Z');
const strategicCard = (id, { deferredRuns = 0, firstDiscoveredAt = discoveredAt } = {}) => ({
  id,
  url: `https://example.test/${id}`,
  title: 'Lote PlayStation 2 Slim com 6 jogos',
  price: 80,
  currency: 'EUR',
  firstDiscoveredAt,
  lastSeenAt: firstDiscoveredAt,
  deferredRuns,
  searchMatches: [{ label: 'PS2 bundles', query: 'lote ps2', priority: 120 }]
});
const ordinaryTier2Card = (id) => ({
  id,
  url: `https://example.test/${id}`,
  title: `Lote ${id} de jogos Nintendo DS`,
  price: 80,
  currency: 'EUR',
  searchMatches: [{ label: 'DS', query: 'jogos ds', priority: 20 }]
});
const strategicQueue = (cards) => {
  const queue = mergeOlxDiscoveries(null, cards, discoveredAt);
  for (const card of cards) {
    if (Number.isFinite(Number(card?.deferredRuns))) {
      queue.entries[card.id].deferredRuns = Math.max(0, Number(card.deferredRuns));
    }
  }
  return queue;
};

const legacyQueue = normalizeOlxReviewQueue({
  version: 1,
  migrations: { persistedCandidates: false, persistedCandidatesAt: null },
  entries: { legacy: strategicCard('legacy') }
});
selectOlxQueueEntries(legacyQueue, 1, strategicNow);
assert.equal(legacyQueue.version, 1, 'optional strategic metadata does not require a queue schema migration');
assert.ok(legacyQueue.entries.legacy, 'legacy version-1 entry remains intact');
assert.equal(legacyQueue.entries.legacy.strategicQualifiedSince, new Date(strategicNow).toISOString(),
  'first deployment starts qualification timing now, not at historical discovery');
assert.equal(legacyQueue.entries.legacy.strategicQualificationVersion, 1);

const persistentQualification = strategicQueue([strategicCard('persistent')]);
selectOlxQueueEntries(persistentQualification, 0, strategicNow);
const qualifiedSince = persistentQualification.entries.persistent.strategicQualifiedSince;
selectOlxQueueEntries(persistentQualification, 0, strategicNow + 60_000);
assert.equal(persistentQualification.entries.persistent.strategicQualifiedSince, qualifiedSince,
  'qualification time is monotonic while evidence persists');
persistentQualification.entries.persistent.title = 'Super Mario Odyssey Nintendo Switch';
selectOlxQueueEntries(persistentQualification, 0, strategicNow + 120_000);
assert.equal(persistentQualification.entries.persistent.strategicQualifiedSince, undefined,
  'loss of qualification clears strategic state without removing normal Tier-2 work');
persistentQualification.entries.persistent.title = 'Lote PlayStation 2 Slim com 6 jogos';
persistentQualification.entries.persistent.searchMatches = [{ label: 'PS2 bundles', query: 'lote ps2', priority: 120 }];
selectOlxQueueEntries(persistentQualification, 0, strategicNow + 180_000);
assert.equal(persistentQualification.entries.persistent.strategicQualifiedSince,
  new Date(strategicNow + 180_000).toISOString(), 'requalification starts a new waiting interval');
persistentQualification.entries.persistent.strategicQualificationVersion = 0;
persistentQualification.entries.persistent.strategicQualifiedSince = discoveredAt;
selectOlxQueueEntries(persistentQualification, 0, strategicNow + 240_000);
assert.equal(persistentQualification.entries.persistent.strategicQualifiedSince,
  new Date(strategicNow + 240_000).toISOString(), 'policy-version changes safely restart qualification timing');

const antiBackfill = strategicQueue([
  ...Array.from({ length: 10 }, (_, index) => strategicCard(`anti-${index}`, {
    deferredRuns: 1,
    firstDiscoveredAt: `2026-08-24T10:${String(index).padStart(2, '0')}:00.000Z`
  })),
  ...Array.from({ length: 100 }, (_, index) => ordinaryTier2Card(`ordinary-anti-${index}`))
]);
const antiBackfillSelected = selectOlxQueueEntries(antiBackfill, 90, strategicNow);
assert.equal(antiBackfillSelected.filter((entry) => entry.id.startsWith('anti-')).length, 10,
  'unused fresh strategic quota backfills anti-starvation FIFO before ordinary Tier 2');
assert.ok(antiBackfillSelected.length <= 90);

const freshBackfill = strategicQueue([
  ...Array.from({ length: 12 }, (_, index) => strategicCard(`fresh-${index}`)),
  ...Array.from({ length: 100 }, (_, index) => ordinaryTier2Card(`ordinary-fresh-${index}`))
]);
const freshBackfillSelected = selectOlxQueueEntries(freshBackfill, 90, strategicNow);
assert.equal(freshBackfillSelected.filter((entry) => entry.id.startsWith('fresh-')).length, 12,
  'unused anti-starvation quota backfills fresh strategic work before ordinary Tier 2');
assert.ok(freshBackfillSelected.length <= 90);

let sustained = strategicQueue([
  ...Array.from({ length: 7 }, (_, index) => strategicCard(`waiting-${index}`, {
    deferredRuns: 1,
    firstDiscoveredAt: `2026-08-24T10:${String(index).padStart(2, '0')}:00.000Z`
  })),
  ...Array.from({ length: 100 }, (_, index) => ordinaryTier2Card(`ordinary-sustained-0-${index}`))
]);
let selectedRun = null;
for (let run = 0; run < 3; run += 1) {
  const now = strategicNow + run * 60_000;
  sustained = mergeOlxDiscoveries(sustained, [
    ...Array.from({ length: 20 }, (_, index) => strategicCard(`fresh-arrival-${run}-${index}`)),
    ...Array.from({ length: 100 }, (_, index) => ordinaryTier2Card(`ordinary-sustained-${run + 1}-${index}`))
  ], new Date(now).toISOString());
  const selected = selectOlxQueueEntries(sustained, 90, now);
  if (selected.some((entry) => entry.id === 'waiting-6')) {
    selectedRun = run + 1;
    break;
  }
  finishOlxQueueRun(sustained, {
    selectedIds: selected.map((entry) => entry.id),
    successfulIds: selected.map((entry) => entry.id),
    now
  });
}
assert.ok(selectedRun && selectedRun <= 2,
  'six anti FIFO slots at a 90-detail run select the seventh waiting candidate despite continuous fresh arrivals');

const fairnessRegression = strategicQueue([
  { ...strategicCard('tier1'), title: 'Zelda Minish Cap Game Boy Advance', price: 25,
    searchMatches: [{ label: 'Zelda', query: 'zelda game boy advance', priority: 20 }] },
  ...Array.from({ length: 20 }, (_, index) => ordinaryTier2Card(`ordinary-fair-${index}`))
]);
fairnessRegression.entries.tier3 = {
  id: 'tier3', url: 'https://example.test/tier3', title: '', price: null,
  deferredRuns: 4, firstDiscoveredAt: discoveredAt, searchMatches: []
};
fairnessRegression.entries.tier4 = {
  id: 'tier4', url: 'https://example.test/tier4', title: 'Consola R36S retro com 1000 jogos', price: 20,
  deferredRuns: 0, firstDiscoveredAt: discoveredAt, searchMatches: []
};
const fairnessRegressionSelected = selectOlxQueueEntries(fairnessRegression, 10, strategicNow, {
  priorityShare: 0.8,
  auditLimit: 1
});
assert.equal(fairnessRegressionSelected[0].id, 'tier1', 'Tier-1 ordering remains ahead of Tier-2 composition');
assert.ok(fairnessRegressionSelected.some((entry) => entry.id === 'tier3'));
assert.ok(fairnessRegressionSelected.some((entry) => entry.id === 'tier4'),
  'Tier-3/4 fairness reservation remains unchanged');



// The strategic lane is exclusively for T0→T1. A retryable detail failure has
// already received a first selection and must return through ordinary retry
// scheduling, never occupy anti FIFO again.
const retryFirstSelection = strategicQueue([
  ...Array.from({ length: 7 }, (_, index) => strategicCard(`retry-anti-${index}`, {
    deferredRuns: 1,
    firstDiscoveredAt: `2026-08-24T10:${String(index).padStart(2, '0')}:00.000Z`
  })),
  ...Array.from({ length: 6 }, (_, index) => strategicCard(`retry-fresh-${index}`)),
  ...Array.from({ length: 100 }, (_, index) => ordinaryTier2Card(`ordinary-retry-${index}`))
]);
const retryFirstSelected = selectOlxQueueEntries(retryFirstSelection, 90, strategicNow);
const firstSixAntiIds = retryFirstSelected
  .filter((entry) => entry.id.startsWith('retry-anti-'))
  .map((entry) => entry.id);
assert.deepEqual(firstSixAntiIds, [
  'retry-anti-0', 'retry-anti-1', 'retry-anti-2',
  'retry-anti-3', 'retry-anti-4', 'retry-anti-5'
], 'the six anti FIFO slots serve the first six never-selected entries');
assert.ok(!retryFirstSelected.some((entry) => entry.id === 'retry-anti-6'),
  'the seventh never-selected anti candidate remains waiting after run one');
finishOlxQueueRun(retryFirstSelection, {
  selectedIds: retryFirstSelected.map((entry) => entry.id),
  successfulIds: retryFirstSelected
    .filter((entry) => !entry.id.startsWith('retry-anti-'))
    .map((entry) => entry.id),
  failures: firstSixAntiIds.map((id) => ({ id, status: 503, retryable: true })),
  now: strategicNow
});
const retryEligibleAt = strategicNow + 5 * 60 * 1000;
const retrySecondSelected = selectOlxQueueEntries(retryFirstSelection, 90, retryEligibleAt);
assert.ok(retrySecondSelected.some((entry) => entry.id === 'retry-anti-6'),
  'the seventh never-selected anti candidate progresses once retries are eligible');
for (const id of firstSixAntiIds) {
  assert.equal(needsFirstDetailSelection(retryFirstSelection.entries[id]), false);
  assert.equal(retryFirstSelection.entries[id].strategicQualifiedSince, undefined,
    'attempted retry rows clear stale first-selection qualification state');
  assert.ok(retrySecondSelected.some((entry) => entry.id === id),
    'retry rows remain available through ordinary retry scheduling');
}

const freshRetry = strategicQueue([
  strategicCard('fresh-retry'),
  ...Array.from({ length: 6 }, (_, index) => strategicCard(`fresh-retry-anti-${index}`, {
    deferredRuns: 1,
    firstDiscoveredAt: `2026-08-24T09:${String(index).padStart(2, '0')}:00.000Z`
  }))
]);
const freshRetryFirst = selectOlxQueueEntries(freshRetry, 90, strategicNow);
assert.ok(freshRetryFirst.some((entry) => entry.id === 'fresh-retry'));
finishOlxQueueRun(freshRetry, {
  selectedIds: freshRetryFirst.map((entry) => entry.id),
  successfulIds: freshRetryFirst
    .filter((entry) => entry.id !== 'fresh-retry')
    .map((entry) => entry.id),
  failures: [{ id: 'fresh-retry', status: 503, retryable: true }],
  now: strategicNow
});
selectOlxQueueEntries(freshRetry, 90, retryEligibleAt);
assert.equal(needsFirstDetailSelection(freshRetry.entries['fresh-retry']), false);
assert.equal(freshRetry.entries['fresh-retry'].strategicQualifiedSince, undefined,
  'a failed fresh selection cannot re-enter the fresh strategic sublane');

// A saturated Tier-1 queue yields exactly one detail attempt to an eligible
// strategic Tier-2 candidate. The candidate is removed on success; subsequent
// runs without strategic work return all 90 slots to Tier 1.
const starvationStart = Date.parse('2026-09-14T17:35:31.932Z');
const starvationIso = (offsetMs = 0) => new Date(starvationStart + offsetMs).toISOString();
const starvationTarget = {
  id: 'strategic-starvation-target',
  url: 'https://www.olx.pt/d/anuncio/strategic-starvation-target.html',
  title: 'Lote PlayStation 2 Slim com 6 jogos',
  price: 80,
  currency: 'EUR',
  matches: [{ label: 'PS2 bundles', query: 'lote ps2', priority: 120 }]
};
const tier1FloodCard = (id) => ({
  id,
  url: `https://www.olx.pt/d/anuncio/${id}.html`,
  title: 'Zelda Minish Cap Game Boy Advance',
  price: 20,
  currency: 'EUR',
  matches: [{ label: 'Zelda', query: 'zelda game boy advance', priority: 20 }]
});
const saturatedDiscoveries = [
  ...Array.from({ length: 90 }, (_, index) => tier1FloodCard(`tier1-saturated-${index}`)),
  ...Array.from({ length: 12 }, (_, index) => ({
    ...starvationTarget,
    id: `strategic-saturated-${index}`,
    url: `https://www.olx.pt/d/anuncio/strategic-saturated-${index}.html`
  }))
];
const saturatedQueue = mergeOlxDiscoveries(null, saturatedDiscoveries, starvationIso());
const saturatedSelection = selectOlxQueueEntries(saturatedQueue, 90, starvationStart);
assert.equal(saturatedSelection.length, 90);
assert.equal(saturatedSelection.filter((entry) => entry.id.startsWith('tier1-saturated-')).length, 89);
assert.equal(saturatedSelection.filter((entry) => entry.id.startsWith('strategic-saturated-')).length, 1,
  'at most one strategic Tier-2 detail is protected during Tier-1 saturation');
finishOlxQueueRun(saturatedQueue, {
  selectedIds: saturatedSelection.map(({ id }) => id),
  successfulIds: saturatedSelection.map(({ id }) => id),
  now: starvationStart
});
assert.equal(Object.values(saturatedQueue.entries)
  .filter((entry) => entry.id.startsWith('strategic-saturated-')).length, 11);

const saturatedDiagnosticQueue = mergeOlxDiscoveries(null, saturatedDiscoveries, starvationIso());
const saturatedDecisionEvents = [];
const saturatedDiagnosticSelection = selectOlxQueueEntries(saturatedDiagnosticQueue, 90, starvationStart, {
  onSelectionDecision: (decision) => saturatedDecisionEvents.push(decision)
});
assert.deepEqual(saturatedDiagnosticSelection.map(({ id }) => id),
  saturatedSelection.map(({ id }) => id), 'selection identity and order are unchanged when diagnostics are enabled');
assert.equal(saturatedDecisionEvents.length, 1);
const saturatedDecision = saturatedDecisionEvents[0];
assert.equal(saturatedDecision.reservedTier2Slot, true);
assert.equal(saturatedDecision.tier1Selected, 89);
assert.equal(saturatedDecision.selected.filter(({ reason }) => reason === 'tier1_capacity').length, 89);
const reservedReasons = saturatedDecision.selected
  .filter(({ reason }) => reason === 'tier2_reserved_slot');
assert.equal(reservedReasons.length, 1);
assert.equal(reservedReasons[0].id,
  saturatedSelection.find(({ id }) => id.startsWith('strategic-saturated-')).id);

const observerFailureQueue = mergeOlxDiscoveries(null, saturatedDiscoveries, starvationIso());
const observerFailureSelection = selectOlxQueueEntries(observerFailureQueue, 90, starvationStart, {
  onSelectionDecision: () => { throw new Error('diagnostic sink unavailable'); }
});
assert.deepEqual(observerFailureSelection.map(({ id }) => id),
  saturatedSelection.map(({ id }) => id), 'diagnostic callback errors cannot affect selection');

// A deferred strategic candidate has first claim on the single protected slot,
// retaining FIFO service for the oldest qualified Tier-2 entry.
const antiFifoQueue = mergeOlxDiscoveries(null, [
  ...Array.from({ length: 90 }, (_, index) => tier1FloodCard(`tier1-fifo-${index}`)),
  {
    ...starvationTarget, id: 'strategic-fresh',
    url: 'https://www.olx.pt/d/anuncio/strategic-fresh.html'
  },
  {
    ...starvationTarget, id: 'strategic-oldest',
    url: 'https://www.olx.pt/d/anuncio/strategic-oldest.html',
    firstDiscoveredAt: '2026-08-01T00:00:00.000Z',
    deferredRuns: 1
  },
  {
    ...starvationTarget, id: 'strategic-newer',
    url: 'https://www.olx.pt/d/anuncio/strategic-newer.html',
    firstDiscoveredAt: '2026-08-02T00:00:00.000Z',
    deferredRuns: 1
  }
], starvationIso());
antiFifoQueue.entries['strategic-oldest'].deferredRuns = 1;
antiFifoQueue.entries['strategic-oldest'].strategicQualifiedSince = '2026-08-01T00:00:00.000Z';
antiFifoQueue.entries['strategic-oldest'].strategicQualificationVersion = 1;
antiFifoQueue.entries['strategic-oldest'].firstDiscoveredAt = '2026-08-01T00:00:00.000Z';
antiFifoQueue.entries['strategic-newer'].deferredRuns = 1;
antiFifoQueue.entries['strategic-newer'].strategicQualifiedSince = '2026-08-02T00:00:00.000Z';
antiFifoQueue.entries['strategic-newer'].strategicQualificationVersion = 1;
antiFifoQueue.entries['strategic-newer'].firstDiscoveredAt = '2026-08-02T00:00:00.000Z';
const antiFifoSelection = selectOlxQueueEntries(antiFifoQueue, 90, starvationStart);
assert.deepEqual(antiFifoSelection.filter((entry) => entry.id.startsWith('strategic-'))
  .map(({ id }) => id), ['strategic-oldest']);

// No eligible strategic Tier-2 candidate means no reservation: all capacity is
// immediately available to Tier 1. Ordinary (non-strategic) Tier 2 also cannot
// activate the protection.
const noTier2Queue = mergeOlxDiscoveries(null,
  Array.from({ length: 90 }, (_, index) => tier1FloodCard(`tier1-no-tier2-${index}`)),
  starvationIso());
const noTier2Selection = selectOlxQueueEntries(noTier2Queue, 90, starvationStart);
assert.equal(noTier2Selection.filter((entry) => olxQueueTier(entry) === 1).length, 90);
const noTier2DiagnosticQueue = mergeOlxDiscoveries(null,
  Array.from({ length: 90 }, (_, index) => tier1FloodCard(`tier1-no-tier2-${index}`)),
  starvationIso());
let noTier2Decision;
const noTier2DiagnosticSelection = selectOlxQueueEntries(noTier2DiagnosticQueue, 90, starvationStart, {
  onSelectionDecision: (decision) => { noTier2Decision = decision; }
});
assert.deepEqual(noTier2DiagnosticSelection.map(({ id }) => id),
  noTier2Selection.map(({ id }) => id), 'no-candidate selection is unchanged by diagnostics');
assert.equal(noTier2Decision.reservedTier2Slot, false);
assert.equal(noTier2Decision.strategicEligible, 0);
assert.ok(noTier2Decision.selected.every(({ reason }) => reason === 'tier1_capacity'));
const ordinaryTier2 = {
  ...starvationTarget,
  id: 'ordinary-tier2-under-saturation',
  matches: [{ label: 'DS', query: 'jogos ds', priority: 20 }],
  title: 'Lote Nintendo DS com jogos'
};
const noStrategicQueue = mergeOlxDiscoveries(null, [
  ...Array.from({ length: 90 }, (_, index) => tier1FloodCard(`tier1-no-strategic-${index}`)),
  ordinaryTier2
], starvationIso());
const noStrategicSelection = selectOlxQueueEntries(noStrategicQueue, 90, starvationStart);
assert.ok(noStrategicSelection.every((entry) => olxQueueTier(entry) === 1),
  'ordinary Tier 2 cannot activate the strategic reserve');
const noStrategicDiagnosticQueue = mergeOlxDiscoveries(null, [
  ...Array.from({ length: 90 }, (_, index) => tier1FloodCard(`tier1-no-strategic-${index}`)),
  ordinaryTier2
], starvationIso());
let noStrategicDecision;
const noStrategicDiagnosticSelection = selectOlxQueueEntries(noStrategicDiagnosticQueue, 90, starvationStart, {
  onSelectionDecision: (decision) => { noStrategicDecision = decision; }
});
assert.deepEqual(noStrategicDiagnosticSelection.map(({ id }) => id),
  noStrategicSelection.map(({ id }) => id), 'ordinary Tier 2 selection is unchanged by diagnostics');
assert.equal(noStrategicDecision.reservedTier2Slot, false);
assert.equal(noStrategicDecision.strategicEligible, 0);
assert.ok(!noStrategicDecision.selected.some(({ reason }) => reason === 'tier2_reserved_slot'));

// A saturated terminal-404 target receives one attempt, is removed by the
// existing terminal-churn path, and leaves all 90 slots available to Tier 1.
const protected404Queue = mergeOlxDiscoveries(null, [
  ...Array.from({ length: 90 }, (_, index) => tier1FloodCard(`tier1-404-${index}`)),
  starvationTarget
], starvationIso());
const protected404Selection = selectOlxQueueEntries(protected404Queue, 90, starvationStart);
assert.ok(protected404Selection.some((entry) => entry.id === starvationTarget.id));
finishOlxQueueRun(protected404Queue, {
  selectedIds: protected404Selection.map(({ id }) => id),
  failures: [{ id: starvationTarget.id, status: 404, retryable: false }],
  now: starvationStart
});
assert.equal(protected404Queue.entries[starvationTarget.id], undefined,
  'terminal 404 removes the protected candidate without retry churn');
const after404Selection = selectOlxQueueEntries(protected404Queue, 90, starvationStart);
assert.equal(after404Selection.length, 90);
assert.ok(after404Selection.every((entry) => olxQueueTier(entry) === 1),
  'the unused strategic slot returns to Tier 1 after terminal removal');

// Positive control: leaving five detail slots after Tier-1 selection preserves
// the pre-existing strategic-lane behavior outside full Tier-1 saturation.
const partialCapacityQueue = mergeOlxDiscoveries(null, [
  ...Array.from({ length: 85 }, (_, index) => tier1FloodCard(`tier1-partial-${index}`)),
  starvationTarget
], starvationIso());
assert.ok(selectOlxQueueEntries(partialCapacityQueue, 90, starvationStart)
  .some((entry) => entry.id === starvationTarget.id));

// Negative control: a genuine terminal 404 after selection is normal listing
// churn and removes the entry; it is not a queue-capacity deferral.
const churnQueue = mergeOlxDiscoveries(null, [starvationTarget], starvationIso());
const churnSelection = selectOlxQueueEntries(churnQueue, 90, starvationStart);
assert.deepEqual(churnSelection.map(({ id }) => id), [starvationTarget.id]);
finishOlxQueueRun(churnQueue, {
  selectedIds: [starvationTarget.id],
  failures: [{ id: starvationTarget.id, status: 404, retryable: false }],
  now: starvationStart
});
assert.equal(churnQueue.entries[starvationTarget.id], undefined,
  'terminal 404 churn is removed and must not be counted as selection starvation');

// Positive control: leaving five detail slots after Tier-1 selection creates
// the existing single 20% strategic Tier-2 slot.
const simulateStrategicCapacityPolicy = (policy, {
  cycles = 27,
  tier1CandidatesPerRun = 90,
  strategicCandidatesPerRun = 12,
  terminal404OnTarget = false
} = {}) => {
  const capacity = 90;
  const reserveLimit = policy === 'fixed-12' ? 12 : policy === 'adaptive-1' ? 1 : 0;
  let pendingStrategic = [];
  let targetExists = false;
  let targetDeferrals = 0;
  let tier1Displaced = 0;
  let strategicProtected = 0;
  let targetTerminallyRemoved = false;

  for (let run = 1; run <= cycles; run += 1) {
    if (terminal404OnTarget) {
      if (run === 1) {
        pendingStrategic.push({ id: 'policy-404-target', target: true });
        targetExists = true;
      }
    } else {
      for (let index = 0; index < strategicCandidatesPerRun; index += 1) {
        const isTarget = run === 1 && index === 0;
        pendingStrategic.push({
          id: isTarget ? 'policy-target' : 'policy-candidate-' + run + '-' + index,
          target: isTarget
        });
        if (isTarget) targetExists = true;
      }
    }

    const baselineTier1 = Math.min(tier1CandidatesPerRun, capacity);
    let strategySlots = 0;
    let tier1Selected = 0;

    if (policy === 'pre-protection') {
      tier1Selected = baselineTier1;
      const capacityAfterTier1 = capacity - tier1Selected;
      strategySlots = Math.min(12, Math.floor(capacityAfterTier1 * 0.20));
    } else {
      // Candidate policy only reserves when Tier 1 would otherwise fill all
      // 90 slots. Any unused reserve is immediately returned to normal work.
      const reserve = tier1CandidatesPerRun >= capacity
        ? Math.min(reserveLimit, pendingStrategic.length, capacity)
        : 0;
      strategySlots = reserve;
      tier1Selected = Math.min(tier1CandidatesPerRun, capacity - reserve);
      const remaining = capacity - reserve - tier1Selected;
      strategySlots += Math.min(
        pendingStrategic.length - reserve,
        Math.min(12, Math.floor(remaining * 0.20))
      );
    }

    const selectedStrategic = pendingStrategic.slice(0, strategySlots);
    tier1Displaced += Math.max(0, baselineTier1 - tier1Selected);
    strategicProtected += selectedStrategic.length;

    const targetSelected = selectedStrategic.some((entry) => entry.target);
    if (targetExists && !targetSelected) targetDeferrals += 1;

    pendingStrategic = pendingStrategic.slice(selectedStrategic.length);
    if (targetSelected) {
      targetExists = false;
      if (terminal404OnTarget) {
        targetTerminallyRemoved = true;
      }
    }
  }

  return {
    tier1Displaced,
    strategicProtected,
    targetDeferrals,
    targetTerminallyRemoved,
    targetStillEligible: targetExists
  };
};

const policySaturation = Object.fromEntries(['pre-protection', 'fixed-12', 'adaptive-1'].map((policy) => [
  policy,
  simulateStrategicCapacityPolicy(policy)
]));
assert.deepEqual(policySaturation['pre-protection'], {
  tier1Displaced: 0,
  strategicProtected: 0,
  targetDeferrals: 27,
  targetTerminallyRemoved: false,
  targetStillEligible: true
});
assert.deepEqual(policySaturation['fixed-12'], {
  tier1Displaced: 324,
  strategicProtected: 324,
  targetDeferrals: 0,
  targetTerminallyRemoved: false,
  targetStillEligible: false
});
assert.deepEqual(policySaturation['adaptive-1'], {
  tier1Displaced: 27,
  strategicProtected: 27,
  targetDeferrals: 0,
  targetTerminallyRemoved: false,
  targetStillEligible: false
});

// Cross-check the adaptive policy against the real production selector:
// a full Tier-1 queue yields exactly one slot to verified strategic Tier 2.
const preProtectionPolicyParityQueue = mergeOlxDiscoveries(null, [
  ...Array.from({ length: 90 }, (_, index) => tier1FloodCard('policy-parity-tier1-' + index)),
  ...Array.from({ length: 12 }, (_, index) => ({
    ...starvationTarget,
    id: 'policy-parity-tier2-' + index,
    url: 'https://www.olx.pt/d/anuncio/policy-parity-tier2-' + index + '.html'
  }))
], starvationIso());
const preProtectionPolicySelection = selectOlxQueueEntries(preProtectionPolicyParityQueue, 90, starvationStart);
assert.equal(preProtectionPolicySelection.filter((entry) => entry.id.startsWith('policy-parity-tier1-')).length, 89);
assert.equal(preProtectionPolicySelection.filter((entry) => entry.id.startsWith('policy-parity-tier2-')).length, 1);

// With no strategic Tier-2 candidate, all policies return unused capacity to
// Tier 1. No reservation wastes a slot or adds a target deferral.
for (const policy of ['pre-protection', 'fixed-12', 'adaptive-1']) {
  assert.deepEqual(simulateStrategicCapacityPolicy(policy, {
    cycles: 3,
    strategicCandidatesPerRun: 0
  }), {
    tier1Displaced: 0,
    strategicProtected: 0,
    targetDeferrals: 0,
    targetTerminallyRemoved: false,
    targetStillEligible: false
  });
}

// Saturated terminal-churn control: protected candidates receive one detail
// attempt; a terminal 404 removes the target and later runs return the slot to
// Tier 1. The pre-protection policy cannot reach the 404 while Tier 1 fills all 90.
const terminalChurn = Object.fromEntries(['pre-protection', 'fixed-12', 'adaptive-1'].map((policy) => [
  policy,
  simulateStrategicCapacityPolicy(policy, {
    cycles: 3,
    strategicCandidatesPerRun: 0,
    terminal404OnTarget: true
  })
]));
assert.deepEqual(terminalChurn['pre-protection'], {
  tier1Displaced: 0,
  strategicProtected: 0,
  targetDeferrals: 3,
  targetTerminallyRemoved: false,
  targetStillEligible: true
});
for (const policy of ['fixed-12', 'adaptive-1']) {
  assert.deepEqual(terminalChurn[policy], {
    tier1Displaced: 1,
    strategicProtected: 1,
    targetDeferrals: 0,
    targetTerminallyRemoved: true,
    targetStillEligible: false
  });
}
const policy404Queue = mergeOlxDiscoveries(null, [starvationTarget], starvationIso());
finishOlxQueueRun(policy404Queue, {
  selectedIds: [starvationTarget.id],
  failures: [{ id: starvationTarget.id, status: 404, retryable: false }],
  now: starvationStart
});
assert.equal(policy404Queue.entries[starvationTarget.id], undefined,
  'the real queue removes a selected terminal-404 listing under every selection policy');

console.log('OLX strategic capacity policy comparison:', JSON.stringify({
  sustainedSaturation: policySaturation,
  noStrategicCandidates: 'all three policies select all 90 Tier-1 entries per run',
  terminal404: terminalChurn
}));

console.log('OLX persistent review queue integration tests passed.');
