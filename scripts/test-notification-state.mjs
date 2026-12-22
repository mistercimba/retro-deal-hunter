import assert from 'node:assert/strict';

import { materialNotificationDeltas, notificationSnapshot, observeNotification } from './notification-state.mjs';
import { mergeNotificationStates } from './notification-state-merge.mjs';

const fresh = {
  source: 'vinted', listingId: '42', title: 'Crash Bandicoot PS1', platform: 'PS1', price: 40
};
let state = {};
let result = observeNotification(state, fresh, { surface: 'vinted-fresh', now: '2026-09-06T10:00:00Z' });
state = result.state;
assert.equal(result.decision.shouldNotify, true);
assert.deepEqual(result.decision.deltas, ['new-listing']);
assert.equal(state.items['vinted:42'].notificationCount, 1);

result = observeNotification(state, { ...fresh, valuation: { conservativeReferenceEur: 70 } }, {
  surface: 'vinted-deep', now: '2026-09-06T10:05:00Z'
});
state = result.state;
assert.equal(result.decision.shouldNotify, false, 'deep enrichment alone is not a second notification');
assert.equal(state.items['vinted:42'].notificationCount, 1);

result = observeNotification(state, {
  ...fresh,
  valuation: { inferredCondition: 'CIB', conservativeReferenceEur: 70 }
}, { surface: 'vinted-deep', now: '2026-09-06T10:10:00Z' });
state = result.state;
assert.equal(result.decision.shouldNotify, true, 'Unknown -> CIB is a material resolution');
assert.deepEqual(result.decision.deltas, ['condition-resolved']);

result = observeNotification(state, {
  ...fresh,
  price: 25,
  valuation: { inferredCondition: 'CIB', conservativeReferenceEur: 70 }
}, {
  surface: 'vinted-price-drop',
  marketplaceEvent: { type: 'PRICE_DROP', previousPrice: 40, currentPrice: 25, dropAmount: 15, dropPercent: 37.5 },
  now: '2026-09-06T11:00:00Z'
});
state = result.state;
assert.equal(result.decision.shouldNotify, true);
assert.ok(result.decision.deltas.includes('price-drop'));

result = observeNotification(state, {
  ...fresh,
  price: 25,
  valuation: { inferredCondition: 'CIB', conservativeReferenceEur: 70 }
}, { surface: 'vinted-deep', now: '2026-09-06T11:05:00Z' });
state = result.state;
assert.equal(result.decision.shouldNotify, false, 'same price and same facts do not repeat');

let identityState = observeNotification({}, {
  source: 'olx', listingId: 'ID1', title: 'Dragon Ball GameCube', platform: 'GameCube', price: 20,
  listingEvidence: { identityStatus: 'mismatch', visualTitle: 'Dead Island Riptide', visualPlatform: 'Xbox 360' }
}, { surface: 'olx-deep', now: '2026-09-06T12:00:00Z' }).state;
result = observeNotification(identityState, {
  source: 'olx', listingId: 'ID1', title: 'Dragon Ball GameCube', platform: 'GameCube', price: 20,
  listingEvidence: { identityStatus: 'confirmed', visualTitle: 'Dragon Ball Z Budokai', visualPlatform: 'GameCube' }
}, { surface: 'olx-deep', now: '2026-09-06T12:10:00Z' });
assert.equal(result.decision.shouldNotify, true);
assert.ok(result.decision.deltas.includes('identity-corrected'));

let bundleState = observeNotification({}, {
  source: 'olx', listingId: 'B1', title: 'Lote GameCube', price: 50, isBundle: true,
  components: [{ title: 'Luigi Mansion', platform: 'GameCube' }]
}, { surface: 'olx-fresh', now: '2026-09-06T13:00:00Z' }).state;
result = observeNotification(bundleState, {
  source: 'olx', listingId: 'B1', title: 'Lote GameCube', price: 50, isBundle: true,
  components: [{ title: 'Luigi Mansion', platform: 'GameCube' }, { title: 'Mario Sunshine', platform: 'GameCube' }]
}, { surface: 'olx-deep', now: '2026-09-06T13:10:00Z' });
assert.equal(result.decision.shouldNotify, true);
assert.ok(result.decision.deltas.includes('bundle-components-changed'));

let dealState = observeNotification({}, {
  source: 'olx', listingId: 'D1', title: 'Dino Crisis PS1', price: 30,
  dealScore: { class: '👀 Watch' }
}, { surface: 'olx-deep', now: '2026-09-06T14:00:00Z' }).state;
result = observeNotification(dealState, {
  source: 'olx', listingId: 'D1', title: 'Dino Crisis PS1', price: 30,
  dealScore: { class: '🔥 Strong Deal' }
}, { surface: 'olx-deep', now: '2026-09-06T14:10:00Z' });
assert.equal(result.decision.shouldNotify, true);
assert.deepEqual(result.decision.deltas, ['recommendation-upgrade']);

const firstDeepStrong = materialNotificationDeltas(notificationSnapshot({
  source: 'vinted', listingId: '77', title: 'Suikoden V PS2', price: 5
}), notificationSnapshot({
  source: 'vinted', listingId: '77', title: 'Suikoden V PS2', price: 5,
  dealScore: { class: '🔥 GRANDA BLAST' }
}));
assert.deepEqual(firstDeepStrong, ['first-deal'], 'fresh -> first 🔥 valuation alerts once, and is not an upgrade (#44)');

const freshThenValued = (dealClass) => {
  let state = observeNotification({}, { source: 'vinted', listingId: '78', title: 'Splatoon 3 Switch', price: 15 },
    { surface: 'vinted-fresh', now: '2026-12-22T09:20:00Z' }).state;
  const decisions = [];
  for (const now of ['2026-12-22T09:24:00Z', '2026-12-22T10:24:00Z']) {
    const observed = observeNotification(state, { source: 'vinted', listingId: '78', title: 'Splatoon 3 Switch', price: 15,
      dealScore: { class: dealClass } }, { surface: 'cex-deep-review', now });
    state = observed.state;
    decisions.push(observed.decision.shouldNotify);
  }
  return decisions;
};
assert.deepEqual(freshThenValued('🔥 Strong Deal'), [true, false], 'a 🔥 alerts at its first valuation and never again');
assert.deepEqual(freshThenValued('👀 Watch'), [false, false], 'a first Watch is enrichment, not an alert');
assert.deepEqual(freshThenValued('Pass'), [false, false]);

const concurrentFresh = observeNotification({}, {
  source: 'olx', listingId: 'RACE1', title: 'Lote PS2', price: 20
}, { surface: 'olx-fresh', now: '2026-09-06T15:00:00Z' }).state;
const concurrentDeep = observeNotification({}, {
  source: 'vinted', listingId: 'RACE2', title: 'Mario Kart Double Dash', platform: 'GameCube', price: 25
}, { surface: 'vinted-fresh', now: '2026-09-06T15:01:00Z' }).state;
let merged = mergeNotificationStates(concurrentFresh, concurrentDeep);
assert.ok(merged.items['olx:RACE1'], 'merge preserves upstream-only ledger entries');
assert.ok(merged.items['vinted:RACE2'], 'merge preserves local-only ledger entries');

const raceBase = observeNotification({}, {
  source: 'olx', listingId: 'RACE3', title: 'Zelda NES', platform: 'NES', price: 40
}, { surface: 'olx-fresh', now: '2026-09-06T16:00:00Z' }).state;
const raceUpstream = observeNotification(raceBase, {
  source: 'olx', listingId: 'RACE3', title: 'Zelda NES', platform: 'NES', price: 35
}, { surface: 'olx-fresh', now: '2026-09-06T16:05:00Z' }).state;
const raceLocal = observeNotification(raceBase, {
  source: 'olx', listingId: 'RACE3', title: 'The Legend of Zelda', platform: 'NES', price: 40,
  listingEvidence: { identityStatus: 'confirmed', visualTitle: 'The Legend of Zelda', visualPlatform: 'NES' }
}, { surface: 'olx-deep', now: '2026-09-06T16:10:00Z' }).state;
merged = mergeNotificationStates(raceUpstream, raceLocal);
assert.equal(merged.items['olx:RACE3'].snapshot.identityStatus, 'confirmed', 'latest observation wins snapshot facts');
assert.equal(merged.items['olx:RACE3'].firstObservedAt, '2026-09-06T16:00:00.000Z');
assert.equal(merged.items['olx:RACE3'].lastObservedAt, '2026-09-06T16:10:00.000Z');
assert.equal(merged.items['olx:RACE3'].notificationCount, Math.max(
  raceUpstream.items['olx:RACE3'].notificationCount,
  raceLocal.items['olx:RACE3'].notificationCount
), 'concurrent merge never double-counts the same forked notification history');

const ordinaryConsoleFresh = observeNotification({}, {
  source: 'vinted', listingId: 'GC70', title: 'Console Nintendo GameCube avec 2 jeux et une manette',
  platform: 'GameCube', price: 70, isBundle: true
}, { surface: 'vinted-fresh', now: '2026-09-06T17:00:00Z' });
assert.equal(ordinaryConsoleFresh.decision.shouldNotify, false, 'ordinary mixed console listings are fail-closed on the fast lane');
assert.equal(ordinaryConsoleFresh.decision.reason, 'buyer-profile:mixed-console-bundle-unproven');
assert.equal(ordinaryConsoleFresh.state.items['vinted:GC70'], undefined, 'suppressed fresh hardware does not poison the ledger before deep valuation can justify the games');

const ordinaryConsolePriceDrop = observeNotification({}, {
  source: 'olx', listingId: 'GC-DROP', title: 'Console Nintendo GameCube avec 2 jeux', platform: 'GameCube', price: 50, isBundle: true
}, {
  surface: 'olx-price-drop',
  marketplaceEvent: { type: 'PRICE_DROP', previousPrice: 70, currentPrice: 50, dropAmount: 20, dropPercent: 28.6 },
  now: '2026-09-06T17:05:00Z'
});
assert.equal(ordinaryConsolePriceDrop.decision.shouldNotify, false, 'price-drop alone cannot bypass the games-only hardware policy');

const deepGameJustified = observeNotification({}, {
  source: 'vinted', listingId: 'GC-GAMES', title: 'Console Nintendo GameCube avec 2 jeux et une manette', platform: 'GameCube', price: 70, isBundle: true,
  dealScore: {
    class: '🔥 Strong Deal',
    buyerProfile: { allowAlert: true, reason: 'games-alone-justify-alert', kind: 'mixed-bundle' }
  }
}, { surface: 'vinted-deep', now: '2026-09-06T17:10:00Z' });
assert.equal(deepGameJustified.decision.shouldNotify, true, 'deep valuation may surface a mixed bundle when the games alone justify it');
assert.deepEqual(deepGameJustified.decision.deltas, ['new-listing']);

const collectibleHardwareFresh = observeNotification({}, {
  source: 'vinted', listingId: 'ZELDA3DS', title: 'Console Nintendo 3DS Zelda Special Edition', platform: '3DS', price: 100
}, { surface: 'vinted-fresh', now: '2026-09-06T17:20:00Z' });
assert.equal(collectibleHardwareFresh.decision.shouldNotify, true, 'clearly special-edition hardware remains eligible on Fresh');
assert.equal(collectibleHardwareFresh.decision.buyerProfile.reason, 'collectible-special-hardware');

console.log('Global notification ledger regression tests passed.');
