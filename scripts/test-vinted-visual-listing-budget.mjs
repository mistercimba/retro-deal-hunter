import assert from 'node:assert/strict';
import { enrichVintedVisualRows } from './vinted-visual-evidence.mjs';
import { withVintedPerListingBudget } from './vinted-visual-budget.mjs';

const rows = [
  {
    candidate: {
      id: 'slow-first',
      title: 'Lote retro Zelda',
      price: '30',
      currency: 'EUR',
      photoUrl: 'https://img.example/slow.jpg',
      triage: { platform: 'NES', category: 'zelda-nes', score: 200, isBundle: true, warnings: [] }
    }
  },
  {
    candidate: {
      id: 'fast-second',
      title: 'Lote jogos PS2',
      price: '20',
      currency: 'EUR',
      photoUrl: 'https://img.example/fast.jpg',
      triage: { platform: 'PS2', category: 'bundle', score: 100, isBundle: true, warnings: [] }
    }
  }
];

let calls = 0;
const rawProvider = {
  name: 'fake-vinted-budget-provider',
  async analyze({ signal }) {
    calls += 1;
    if (calls === 1) {
      return new Promise((resolve, reject) => {
        const fail = () => reject(new Error('upstream request aborted'));
        if (signal?.aborted) fail();
        else signal?.addEventListener('abort', fail, { once: true });
      });
    }
    return [{
      type: 'game',
      label: 'Silent Hill 2',
      confidence: 0.97,
      sourceImageIndex: 0,
      count: 1,
      excluded: false,
      blocksAutomatedValuation: false,
      reproRisk: false,
      fakeRisk: false,
      packagingOnly: false
    }];
  },
  stats() {
    return { apiRequests: calls };
  }
};

const provider = withVintedPerListingBudget(rawProvider, { listingBudgetMs: 25 });
const result = await enrichVintedVisualRows(rows, {
  provider,
  state: { version: 2, items: {} },
  maxListings: 2,
  maxImages: 1
});

assert.equal(calls, 2, 'A slow first listing must not prevent the second listing from being attempted.');
assert.equal(result.meta.deferredCount, 1, 'The timed-out listing is deferred rather than failed.');
assert.equal(result.meta.failedCount, 0);
assert.equal(result.meta.completedCount, 1, 'The next listing can still complete inside its own budget.');
assert.equal(result.discoveries.length, 1);
assert.equal(result.discoveries[0].listingId, 'fast-second');
assert.equal(result.discoveries[0].components[0].label, 'Silent Hill 2');
assert.equal(result.meta.providerStats.listingBudgetMs, 25);
assert.equal(result.meta.providerStats.listingCalls, 2);
assert.equal(result.meta.providerStats.listingTimeouts, 1);

console.log('Vinted visual per-listing budget isolation tests passed.');
