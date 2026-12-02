import test from 'node:test';
import assert from 'node:assert/strict';
import { readRetroHubTargets, validateTargetProjection } from './read-retro-hub-targets.mjs';
const now = Date.parse('2026-10-29T12:01:00.000Z'), token = 'fixture-only-read-token-000000000000000000000000';
const fixture = () => ({ status: 'ok', schemaVersion: 1, source: 'collection-wishlist', mode: 'contract-only', requirementsMapping: 'unmapped', sourceReadAt: '2026-10-29T12:00:00.000Z', sourceUpdatedAt: '2026-10-01T00:00:00.000Z', generatedAt: '2026-10-29T12:00:01.000Z', expiresAt: '2026-10-29T12:05:00.000Z', targets: [{ key: 'v1:["NOVO","NES","Zelda"]', targetId: 'NOVO', platform: 'NES', title: 'Zelda', priority: 'Alta', requirementsText: 'PAL CIB', ceilingEur: 50 }], excluded: { ordered: 0, inactive: 0, 'unknown-state': 0, acquired: 0, ambiguous: 0 } });
test('validates identity, privacy boundary, emptiness and explicit unmapped state', () => {
  const raw = fixture(); raw.notes = 'PRIVATE'; raw.targets[0].photos = ['PRIVATE'];
  const result = validateTargetProjection(raw, now); assert.equal(result.status, 'ok'); assert(!JSON.stringify(result).includes('PRIVATE'));
  assert.equal(result.projection.requirementsMapping, 'unmapped');
  raw.targets = []; assert.equal(validateTargetProjection(raw, now).status, 'ok');
  for (const change of [{ mode: 'active' }, { schemaVersion: 2 }, { sourceReadAt: '2026-02-30T12:00:00.000Z' }, { generatedAt: '2026-10-29T12:02:00.000Z' }, { expiresAt: '2026-10-30T12:05:00.000Z' }]) assert.equal(validateTargetProjection({ ...fixture(), ...change }, now).status, 'invalid');
  assert.equal(validateTargetProjection(fixture(), now + 4 * 60_000).status, 'invalid');
});
test('rejects duplicate/forged identity, nonnumeric ceilings and malformed counts', () => {
  for (const change of [{ key: 'wrong' }, { ceilingEur: '50' }, { ceilingEur: -1 }, { platform: '' }]) { const value = fixture(); Object.assign(value.targets[0], change); assert.equal(validateTargetProjection(value, now).status, 'invalid'); }
  const duplicate = fixture(); duplicate.targets.push(duplicate.targets[0]); assert.equal(validateTargetProjection(duplicate, now).status, 'invalid');
  const bad = fixture(); bad.excluded.ordered = -1; assert.equal(validateTargetProjection(bad, now).status, 'invalid');
});
test('makes no HTTP request without configured credentials or an approved exact endpoint', async () => {
  const fetchImpl = () => { throw new Error('must not fetch'); };
  assert.equal((await readRetroHubTargets({ fetchImpl })).reason, 'not-configured');
  for (const url of ['https://example.com/api/hunter/targets', 'http://retro-collection-psi.vercel.app/api/hunter/targets', 'https://retro-collection-psi.vercel.app/api/hunter/targets?token=x', 'https://evil@retro-collection-psi.vercel.app/api/hunter/targets']) assert.equal((await readRetroHubTargets({ token, url, fetchImpl })).reason, 'unapproved-endpoint');
});
test('uses bounded authenticated GET and rejects failures rather than replacing personal state with []', async () => {
  let calls = 0;
  const fetchImpl = async (url, options) => { calls++; assert.equal(url, 'https://retro-collection-psi.vercel.app/api/hunter/targets'); assert.equal(options.headers.Authorization, 'Bearer ' + token); assert.equal(options.redirect, 'error'); assert.equal(options.cache, 'no-store'); assert(options.signal); return Response.json(fixture()); };
  assert.equal((await readRetroHubTargets({ token, fetchImpl, now: () => now })).status, 'ok'); assert.equal(calls, 1);
  for (const response of [new Response('no', { status: 401 }), new Response('login', { headers: { 'content-type': 'text/html' } }), new Response('{', { headers: { 'content-type': 'application/json' } }), new Response('x'.repeat(512 * 1024 + 1), { headers: { 'content-type': 'application/json' } })]) assert.notEqual((await readRetroHubTargets({ token, fetchImpl: async () => response })).status, 'ok');
  const result = await readRetroHubTargets({ token, fetchImpl: async () => { throw new Error('PRIVATE'); } }); assert.equal(result.status, 'unavailable'); assert(!JSON.stringify(result).includes('PRIVATE'));
});
