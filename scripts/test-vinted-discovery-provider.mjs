import assert from 'node:assert/strict';
import {
  createDirectVintedDiscoveryProvider,
  createVintedDiscoveryProvider
} from './vinted-discovery-provider.mjs';

{
  let closed = false;
  const provider = createDirectVintedDiscoveryProvider({
    budget: 2,
    sessionFactory: async () => ({ close: async () => { closed = true; } }),
    catalogFetch: async ({ query, page, catalogIds }) => ({
      items: [{ id: '42', url: 'https://www.vinted.pt/items/42-test', title: query, page, catalogIds }]
    })
  });
  const items = await provider.search({ query: 'gamecube', country: 'PT', order: 'newest_first', page: 1, catalogIds: [3002] });
  assert.equal(provider.id, 'direct-browser');
  assert.equal(provider.attemptsUsed, 1);
  assert.equal(provider.remainingBudget, 1);
  assert.equal(provider.estimatedCreditsUsed, 0);
  assert.equal(items[0].id, '42');
  await provider.close();
  assert.equal(closed, true);
}

{
  const provider = createVintedDiscoveryProvider({
    budget: 1,
    sessionFactory: async () => ({ close: async () => {} }),
    catalogFetch: async () => ({ items: [] })
  });
  assert.equal(provider.id, 'direct-browser', 'Direct browser must be the default Vinted discovery provider.');
  await provider.close();
}

{
  const provider = createDirectVintedDiscoveryProvider({
    budget: 1,
    sessionFactory: async () => ({ close: async () => {} }),
    catalogFetch: async () => ({ items: [] })
  });
  await assert.rejects(
    () => provider.search({ query: 'x', country: 'ES', page: 1 }),
    /supports PT only/
  );
}

assert.throws(() => createVintedDiscoveryProvider({ provider: 'scrappa', budget: 1 }), /Unsupported VINTED_DISCOVERY_PROVIDER/);
assert.throws(() => createVintedDiscoveryProvider({ provider: 'unknown', budget: 1 }), /Unsupported VINTED_DISCOVERY_PROVIDER/);
console.log('Vinted direct discovery provider contract regressions passed.');
