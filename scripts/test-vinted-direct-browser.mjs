import assert from 'node:assert/strict';
import {
  buildVintedCatalogUrl,
  normalizeVintedDirectCard,
  parseVintedAccessibleLabel,
  validateVintedPublicPage
} from './vinted-direct-browser.mjs';

{
  const parsed = parseVintedAccessibleLabel(
    'Image: Madagascar Kartz - Nintendo DS - Complete, estado: Bom, 7.99 €, 9.09 € inclui Proteção do Comprador'
  );
  assert.deepEqual(parsed, {
    title: 'Madagascar Kartz - Nintendo DS - Complete',
    brand: null,
    condition: 'Bom',
    size: null,
    price: '7.99',
    currency: 'EUR'
  });
}

{
  const parsed = parseVintedAccessibleLabel(
    'Image: Adidas training pants, marca: adidas, estado: Novo sem etiquetas, tamanho: L, 7,00 €, 8,05 € inclui Proteção do Comprador'
  );
  assert.deepEqual(parsed, {
    title: 'Adidas training pants',
    brand: 'adidas',
    condition: 'Novo sem etiquetas',
    size: 'L',
    price: '7.00',
    currency: 'EUR'
  });
}

{
  const url = new URL(buildVintedCatalogUrl({
    query: 'zelda gamecube',
    page: 2,
    catalogIds: [3002, 3025]
  }));
  assert.equal(url.origin, 'https://www.vinted.pt');
  assert.equal(url.pathname, '/catalog');
  assert.equal(url.searchParams.get('search_text'), 'zelda gamecube');
  assert.equal(url.searchParams.get('order'), 'newest_first');
  assert.equal(url.searchParams.get('page'), '2');
  assert.deepEqual(url.searchParams.getAll('catalog[]'), ['3002', '3025']);
}

{
  const item = normalizeVintedDirectCard({
    href: 'https://www.vinted.pt/items/123456789-madagascar-kartz-nintendo-ds-complete?referrer=catalog',
    alt: 'Image: Madagascar Kartz - Nintendo DS - Complete, estado: Bom, 7,99 €, 9,09 € inclui Proteção do Comprador',
    photoUrl: 'https://images1.vinted.net/example.webp'
  });
  assert.equal(item.id, '123456789');
  assert.equal(item.url, 'https://www.vinted.pt/items/123456789-madagascar-kartz-nintendo-ds-complete');
  assert.equal(item.title, 'Madagascar Kartz - Nintendo DS - Complete');
  assert.deepEqual(item.price, { amount: '7.99', currency: 'EUR' });
  assert.equal(item.condition_title, 'Bom');
  assert.equal(item.photo.url, 'https://images1.vinted.net/example.webp');
}

assert.equal(normalizeVintedDirectCard({ href: 'https://example.com/items/1-x', alt: 'Image: X, estado: Bom, 1,00 €' }), null);
assert.equal(normalizeVintedDirectCard({ href: 'https://www.vinted.pt/help/123', alt: 'Image: X, estado: Bom, 1,00 €' }), null);
assert.equal(parseVintedAccessibleLabel('Image: no usable price, estado: Bom'), null);

{
  const healthy = validateVintedPublicPage({
    html: `<html>${'x'.repeat(6000)}</html>`,
    title: 'Vinted | A app tudo-em-um para segunda mão',
    visibleText: 'Catálogo Resultados de pesquisa',
    itemLinkCount: 20
  });
  assert.equal(healthy.ok, true);
  assert.equal(healthy.itemLinkCount, 20);
}

{
  const blocked = validateVintedPublicPage({
    html: `<html>${'x'.repeat(6000)}</html>`,
    title: 'Verify you are human',
    visibleText: 'captcha',
    itemLinkCount: 20
  });
  assert.equal(blocked.ok, false);
  assert.deepEqual(blocked.blockedBy.sort(), ['captcha', 'verify you are human']);
}

console.log('Vinted direct-browser parser regressions passed.');
