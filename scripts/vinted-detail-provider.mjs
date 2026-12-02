import { fetchVintedItemDirect, openVintedDirectSession } from './vinted-direct-browser.mjs';

export function createDirectVintedDetailProvider({
  budget,
  sessionFactory = openVintedDirectSession,
  itemFetch = fetchVintedItemDirect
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
    get attemptsUsed() { return attemptsUsed; },
    get remainingBudget() { return Math.max(requestBudget - attemptsUsed, 0); },
    get estimatedCreditsUsed() { return 0; },
    async fetch({ url, country }) {
      if (String(country ?? 'PT').toUpperCase() !== 'PT') {
        throw new Error(`Direct Vinted browser provider currently supports PT only, got ${country}.`);
      }
      if (attemptsUsed >= requestBudget) throw new Error('Vinted direct-browser detail budget exhausted.');
      attemptsUsed += 1;
      const result = await itemFetch({ session: await session(), url });
      return result.item;
    },
    async close() {
      if (!sessionPromise) return;
      const active = await sessionPromise.catch(() => null);
      sessionPromise = null;
      await active?.close?.();
    }
  };
}

export function createVintedDetailProvider({
  provider = process.env.VINTED_DETAIL_PROVIDER || process.env.VINTED_DISCOVERY_PROVIDER || 'direct-browser',
  budget,
  ...options
} = {}) {
  if (provider !== 'direct-browser') {
    throw new Error(`Unsupported VINTED_DETAIL_PROVIDER: ${provider}`);
  }
  return createDirectVintedDetailProvider({ budget, ...options });
}
