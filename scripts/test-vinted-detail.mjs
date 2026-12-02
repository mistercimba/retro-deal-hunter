import assert from 'node:assert/strict';
import { normalizeVintedDetail, vintedPlatformCheck } from './vinted-detail.mjs';

const candidate = { id: 42, title: 'Fallback title', price: '20', currency: 'EUR', brand: 'Nintendo', seller: { id: 'fallback-id' }, triage: { category: 'zelda-gba' } };
const detail = normalizeVintedDetail({ title: 'Zelda Game Boy Advance', price: { amount: 18, currency: 'EUR' }, brand: { title: 'Nintendo' }, seller: { id: 7, username: 'seller' }, photos: [{ url: 'one' }, 'two'] }, candidate, new Date('2026-08-24T00:00:00.000Z'));
assert.equal(detail.id, '42');
assert.equal(detail.price, '18');
assert.equal(detail.seller.id, '7');
assert.deepEqual(detail.photoUrls, ['one', 'two']);
assert.equal(detail.enrichedAt, '2026-08-24T00:00:00.000Z');
assert.equal(vintedPlatformCheck(candidate, detail), 'GBA confirmed');
console.log('Vinted detail normalization tests passed.');
