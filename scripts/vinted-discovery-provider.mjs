import { fetchVintedCatalogDirect, openVintedDirectSession } from './vinted-direct-browser.mjs';

export function createDirectVintedDiscoveryProvider({
  budget,
  sessionFactory = openVintedDirectSession,
  catalogFetch = fetchVintedCatalogDirect
} = {}) {
  const requestBudget = Math.max(0, Number(budget) || 0);
  let attemptsUsed = 0;
  let sessionPromise = null;

  const session = async () => {
    sessionPromise ??= sessionFactory();
    return sessionPromise;
  };

  return {
    id: 'direct-browser',
    sourceLabel: 'Vinted public catalog via ordinary browser',
    get attemptsUsed() { return attemptsUsed; },
    get remainingBudget() { return Math.max(requestBudget - attemptsUsed, 0); },
    get estimatedCreditsUsed() { return 0; },
    async search({ query, country, order, page, catalogIds, reserveAttempts = 0 }) {
      if (String(country ?? 'PT').toUpperCase() !== 'PT') {
        throw new Error(`Direct Vinted browser provider currently supports PT only, got ${country}.`);
      }
      const reserve = Math.max(0, Number(reserveAttempts) || 0);
      if (attemptsUsed + 1 + reserve > requestBudget) {
        throw new Error('Vinted direct-browser request budget exhausted before navigation could start.');
      }
      attemptsUsed += 1;
      const result = await catalogFetch({
        session: await session(),
        query,
        page,
        catalogIds,
        order
      });
      return result.items;
    },
    async close() {
      if (!sessionPromise) return;
      const active = await sessionPromise.catch(() => null);
      sessionPromise = null;
      await active?.close?.();
    }
  };
}

export function createVintedDiscoveryProvider({
  provider = process.env.VINTED_DISCOVERY_PROVIDER || 'direct-browser',
  budget,
  ...options
} = {}) {
  if (provider !== 'direct-browser') {
    throw new Error(`Unsupported VINTED_DISCOVERY_PROVIDER: ${provider}`);
  }
  return createDirectVintedDiscoveryProvider({ budget, ...options });
}
