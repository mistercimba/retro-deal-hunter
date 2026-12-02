import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectTargetRequirements, targetObservationPlatform, observeTargetCandidates, reconcileLegacyTargets } from './observe-retro-hub-targets.mjs';
const now = Date.parse('2026-10-29T12:01:00.000Z');
const target = (title = 'Demo Quest', platform = 'NES', extra = {}) => ({ key: 'v1:' + JSON.stringify(['NOVO', platform, title]), targetId: 'NOVO', platform, title, priority: 'Alta', requirementsText: 'PAL Standard; CIB bom', ceilingEur: null, ...extra });
const envelope = targets => ({ status: 'ok', schemaVersion: 1, source: 'collection-wishlist', mode: 'contract-only', requirementsMapping: 'unmapped', sourceReadAt: '2026-10-29T12:00:00.000Z', sourceUpdatedAt: '2026-10-01T00:00:00.000Z', generatedAt: '2026-10-29T12:00:01.000Z', expiresAt: '2026-10-29T12:05:00.000Z', targets, excluded: { ordered: 0, inactive: 0, 'unknown-state': 0, acquired: 0, ambiguous: 0 } });
const offer = (extra = {}) => ({ key: 'vinted:1', source: 'vinted', title: 'Demo Quest', platform: 'NES', region: null, edition: null, condition: null, price: { amount: 10, currency: 'EUR' }, totalEur: null, classification: '🔥 Strong Deal', ...extra });
const feed = (items, extra = {}) => ({ schemaVersion: 1, surfaces: [{ surface: 'marketplace', status: 'ok', items, truncated: false, ...extra }] });
const observe = (targets = [target()], items = [offer()], options = {}) => observeTargetCandidates(envelope(targets), feed(items), { now, ...options });
test('maps all current platform labels without crossing DS/3DS, Wii/Wii U or PS generations', () => {
  const labels = ['NES','SNES','Nintendo 64','GameCube','Nintendo Wii','Nintendo Wii U','Nintendo Switch','Game Boy','Game Boy Color','GameBoy Advance','Nintendo DS','Nintendo 3DS','Playstation','Playstation 2','Playstation 3'];
  assert.equal(new Set(labels.map(targetObservationPlatform)).size, 15);
  assert.equal(targetObservationPlatform('PSP'), null); assert.equal(targetObservationPlatform('Unknown'), null);
});
test('keeps exact-title candidates unverified and preserves the independent economic signal', () => {
  const result = observe(); assert.equal(result.status, 'ok'); assert.equal(result.verifiedMatches, 0);
  assert.equal(result.candidates[0].assessment, 'unverified-candidate'); assert.equal(result.candidates[0].personalBudget, 'unknown');
  assert.equal(result.candidates[0].economicClassification, '🔥 Strong Deal'); assert(result.candidates[0].reasons.includes('raw-title-identity-unverified'));
  assert.equal(result.candidates[0].economicScope, 'listing');
  for (const extra of [{ title: 'Demo Quest II' }, { platform: 'SNES' }, { title: 'Demo Quest Platinum' }]) assert.equal(observe([target()], [offer(extra)]).candidates.length, 0);
});
test('retains distinct games sharing an ID and does not aggregate Fresh and evaluated copies twice', () => {
  const first = target(), second = target('Demo Quest', 'SNES');
  const f = feed([offer()]); f.surfaces.push({ surface: 'fresh', status: 'ok', items: [offer({ classification: null })] });
  const result = observeTargetCandidates(envelope([first, second]), f, { now });
  assert.equal(result.uniqueOffers, 1); assert.equal(result.candidates.length, 1); assert.equal(result.candidates[0].surface, 'marketplace');
});
test('reports explicit region/edition/condition contradictions without suppressing or rescoring', () => {
  const row = observe([target()], [offer({ region: 'NTSC-U', edition: 'Platinum', condition: 'Loose' })]).candidates[0];
  assert.equal(row.assessment, 'incompatible-observation');
  for (const reason of ['region-conflict','edition-conflict','condition-conflict']) assert(row.reasons.includes(reason));
  assert.equal(row.economicClassification, '🔥 Strong Deal');
});
test('never treats reference CIB, inferred CIB or Standard as physical/Black Label proof', () => {
  const row = observe([target('Demo Quest', 'NES', { requirementsText: 'PAL Black Label; CIB Good' })], [offer({ source: 'cex', key: 'cex:1', region: 'PAL', edition: 'Standard', condition: 'CIB', reference: { condition: 'CIB' } })]).candidates[0];
  assert.equal(row.assessment, 'unverified-candidate'); assert(row.reasons.includes('physical-condition-unverified')); assert(row.reasons.includes('edition-or-label-unverified'));
  assert.equal(observe([target()], [offer({ region: 'PAL', edition: 'Standard', condition: 'CIB' })]).verifiedMatches, 0);
});
test('does not harden preferences or invent original/authenticity/group semantics', () => {
  assert.equal(inspectTargetRequirements('PAL; CIB preferido').condition, 'unmapped');
  assert.equal(inspectTargetRequirements('PAL; loose funcional; CIB opcional').condition, 'loose-acceptable');
  assert.equal(inspectTargetRequirements('PAL; CIB bom; microfone opcional').condition, 'cib-required');
  assert.equal(inspectTargetRequirements('PAL Standard preferido; CIB bom').edition, null);
  const profile = inspectTargetRequirements('PAL original; uma versão primeiro; autenticidade confirmada');
  assert.equal(profile.originalMeaningUnresolved, false); assert(profile.standardPreferred); assert(profile.manualRequirements); assert(profile.authenticityRequired); assert.equal(profile.status, 'partial');
  assert.equal(inspectTargetRequirements('sem PAL; CIB').region, null);
});
test('PAL original means European release with a soft Standard preference, never a reprint exclusion', () => {
  const requirementsText = 'PAL original; CIB bom';
  const profile = inspectTargetRequirements(requirementsText);
  assert.equal(profile.region, 'PAL'); assert.equal(profile.edition, null); assert(profile.standardPreferred); assert.equal(profile.authenticityRequired, false);
  assert(inspectTargetRequirements('Físico europeu; completo').standardPreferred);
  const wanted = target('Demo Quest', 'NES', { requirementsText });
  for (const edition of ['Platinum', 'Classics', 'Nintendo Selects']) {
    const row = observe([wanted], [offer({ region: 'PAL', edition })]).candidates[0];
    assert.equal(row.assessment, 'unverified-candidate'); assert.equal(row.editionPreference, 'alternative');
    assert(!row.reasons.includes('edition-conflict')); assert(!row.reasons.includes('original-meaning-unresolved'));
    assert.equal(row.economicClassification, '🔥 Strong Deal');
  }
  assert.equal(observe([wanted], [offer({ region: 'PAL', edition: 'Standard' })]).candidates[0].editionPreference, 'preferred');
  assert.equal(observe([wanted], [offer({ region: 'NTSC-U', edition: 'Standard' })]).candidates[0].assessment, 'incompatible-observation');
  assert(observe([wanted]).candidates[0].reasons.includes('region-unverified'));
});
test('compares personal budgets only with explicit EUR amounts/costs, never an absent ceiling', () => {
  const t = target('Demo Quest', 'NES', { ceilingEur: 20 });
  assert.equal(observe([t]).candidates[0].personalBudget, 'ask-only-within-ceiling');
  assert.equal(observe([t], [offer({ totalEur: 25 })]).candidates[0].personalBudget, 'total-over-ceiling');
  assert.equal(observe([t], [offer({ totalEur: 15 })]).candidates[0].personalBudget, 'total-within-ceiling');
  assert.equal(observe([t], [offer({ price: { amount: 10, currency: null } })]).candidates[0].personalBudget, 'unknown');
});
test('keeps invalid/expired personal input and unusable feeds distinct from no candidate', () => {
  assert.notEqual(observe([], [], { now: now + 5 * 60_000 }).status, 'ok');
  for (const status of ['unavailable', 'invalid', 'stale']) {
    const result = observeTargetCandidates(envelope([target()]), feed([offer()], { status }), { now }); assert.equal(result.status, 'unavailable'); assert.equal(result.coverage[0].status, status); assert.equal(result.candidates, undefined);
  }
  assert.equal(observeTargetCandidates(envelope([target()]), feed(Array(501).fill(offer())), { now }).reason, 'offer-limit');
});
test('reconciles only exact platform/title identities and transfers no legacy settings', () => {
  const current = [target(), target('Demo Quest II', 'Playstation')];
  const legacy = [{ title: 'Demo Quest', platform: 'NES', conditions: [{ maxPayEur: 999 }] }, { title: 'Other', platform: 'PS1' }];
  const before = JSON.stringify(current);
  assert.deepEqual(reconcileLegacyTargets(current, legacy), { currentIdentities: 2, legacyIdentities: 2, exactOverlap: 1, currentOnly: 1, legacyOnly: 1, transfersApplied: 0 });
  assert.equal(JSON.stringify(current), before); assert.equal(current[0].ceilingEur, null);
});
test('admits high-confidence producer component candidates only with matching publication provenance', () => {
  const f = feed([offer({ title: 'Lot of several games' })], { generationId: 'g1', policyVersion: 'p1' });
  const snapshot = { generationId: 'g1', meta: { valuationReportPolicyVersion: 'p1' }, items: [{ source: 'vinted', id: '1', bundleParse: { confidence: 'high', components: [
    { title: 'Demo Quest', platform: 'NES', quantity: 1, confidence: '0.99' },
    { title: 'Demo Quest', platform: 'NES', quantity: 1, confidence: 0.99 },
    { title: 'Other', platform: 'SNES', quantity: 1, confidence: 'high' },
  ] } }] };
  const result = observeTargetCandidates(envelope([target()]), f, { now, marketplaceSnapshot: snapshot });
  assert.equal(result.candidates.length, 1); const row = result.candidates[0];
  assert.equal(row.componentObservation, true); assert.equal(row.assessment, 'unverified-candidate'); assert.equal(row.personalBudget, 'unknown');
  assert(row.reasons.includes('component-allocation-unknown')); assert.equal(result.verifiedMatches, 0);
  assert.equal(observeTargetCandidates(envelope([target()]), f, { now, marketplaceSnapshot: { ...snapshot, generationId: 'old' } }).reason, 'component-generation-or-policy');
  snapshot.items[0].bundleParse.confidence = 'low';
  assert.equal(observeTargetCandidates(envelope([target()]), f, { now, marketplaceSnapshot: snapshot }).candidates.length, 0);
  snapshot.items[0].bundleParse.confidence = 'high';
  f.surfaces[0].items[0].platform = 'Mixed';
  assert.equal(observeTargetCandidates(envelope([target()]), f, { now, marketplaceSnapshot: snapshot }).candidates.length, 1);
  f.surfaces[0].items[0] = offer();
  assert.equal(observeTargetCandidates(envelope([target()]), f, { now, marketplaceSnapshot: snapshot }).candidates.length, 1);
});

