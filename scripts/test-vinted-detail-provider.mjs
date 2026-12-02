import assert from 'node:assert/strict';
import {
  createDirectVintedDetailProvider,
  createVintedDetailProvider
} from './vinted-detail-provider.mjs';

{
  let closed = false;
  const provider = createDirectVintedDetailProvider({
    budget: 1,
    sessionFactory: async () => ({ close: async () => { closed = true; } }),
    itemFetch: async ({ url }) => ({ item: { title: 'Public item title', url } })
  });
  const item = await provider.fetch({ url: 'https://www.vinted.pt/items/77-test', country: 'PT' });
  assert.equal(item.title, 'Public item title');
  assert.equal(provider.attemptsUsed, 1);
  assert.equal(provider.estimatedCreditsUsed, 0);
  await provider.close();
  assert.equal(closed, true);
}

{
  const provider = createVintedDetailProvider({
    budget: 1,
    sessionFactory: async () => ({ close: async () => {} }),
    itemFetch: async ({ url }) => ({ item: { url } })
  });
  assert.equal(provider.id, 'direct-browser', 'Direct browser must be the default Vinted detail provider.');
  await provider.close();
}

assert.throws(() => createVintedDetailProvider({ provider: 'scrappa', budget: 1 }), /Unsupported VINTED_DETAIL_PROVIDER/);
assert.throws(() => createVintedDetailProvider({ provider: 'nope', budget: 1 }), /Unsupported VINTED_DETAIL_PROVIDER/);
console.log('Vinted direct detail provider contract regressions passed.');
