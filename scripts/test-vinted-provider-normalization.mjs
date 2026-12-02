import assert from 'node:assert/strict';
import { normalizeVintedDirectCard } from './vinted-direct-browser.mjs';
import { normalizeVintedSearchItem } from './vinted-search-item.mjs';

const raw = normalizeVintedDirectCard({
  href: 'https://www.vinted.pt/items/987654321-the-legend-of-zelda?referrer=catalog',
  alt: 'Image: The Legend of Zelda, estado: Muito bom, 29,50 €, 31,47 € inclui Proteção do Comprador',
  photoUrl: 'https://images1.vinted.net/example.webp'
});
const normalized = normalizeVintedSearchItem(raw, 'Direct POC', 0);

assert.ok(normalized);
assert.equal(normalized.id, '987654321');
assert.equal(normalized.title, 'The Legend of Zelda');
assert.equal(normalized.price, '29.50');
assert.equal(normalized.currency, 'EUR');
assert.equal(normalized.condition, 'Muito bom');
assert.equal(normalized.photoUrl, 'https://images1.vinted.net/example.webp');
assert.deepEqual(normalized.searchMatches, ['Direct POC']);

console.log('Vinted direct card -> existing normalizer regression passed.');
