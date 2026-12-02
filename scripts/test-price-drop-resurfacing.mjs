import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  detectMeaningfulPriceDrop,
  mergeReviewItems,
  numericMarketplacePrice,
  priceDropLabel
} from './marketplace-price-drop.mjs';
import { resurfaceOlxPriceDrops, resurfaceVintedPriceDrops } from './resurface-price-drops.mjs';
import { syncVintedPriceDropCache } from './sync-vinted-price-drop-cache.mjs';

assert.equal(numericMarketplacePrice('25,50'), 25.5);
assert.equal(numericMarketplacePrice(null), null);

const blast = detectMeaningfulPriceDrop({ previousPrice: 80, currentPrice: 25 });
assert.deepEqual(blast, {
  type: 'PRICE_DROP',
  previousPrice: 80,
  currentPrice: 25,
  dropAmount: 55,
  dropPercent: 68.8
});
assert.equal(priceDropLabel(blast, 'EUR'), '80.00 EUR → 25.00 EUR (-68.8%)');
assert.equal(detectMeaningfulPriceDrop({ previousPrice: 100, currentPrice: 85 }), null);
assert.equal(detectMeaningfulPriceDrop({ previousPrice: 10, currentPrice: 7 }), null);
assert.ok(detectMeaningfulPriceDrop({ previousPrice: 20, currentPrice: 15 }));
assert.equal(detectMeaningfulPriceDrop({ previousPrice: 20, currentPrice: 20 }), null);
assert.equal(detectMeaningfulPriceDrop({ previousPrice: 20, currentPrice: 25 }), null);

const merged = mergeReviewItems(
  [{ id: '1', title: 'Existing', price: 25 }, { id: '2', title: 'New' }],
  [{ id: '1', title: 'Existing', price: 20, marketplaceEvent: { type: 'PRICE_DROP' } }, { id: '3', title: 'Drop' }]
);
assert.equal(merged.length, 3);
assert.equal(merged.find((item) => item.id === '1').price, 20);
assert.equal(merged.find((item) => item.id === '1').marketplaceEvent.type, 'PRICE_DROP');

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'retro-price-drop-'));
const vintedDir = path.join(root, 'vinted');
await fs.mkdir(vintedDir, { recursive: true });
const oldVintedLatest = path.join(root, 'vinted-latest-before.json');
await fs.writeFile(oldVintedLatest, JSON.stringify({
  meta: { generatedAt: '2026-08-20T18:00:00Z' },
  items: [
    { id: 'v1', title: 'Dino Crisis PS1', price: '80', currency: 'EUR', url: 'https://www.vinted.pt/items/v1' },
    { id: 'v-missing', title: 'Zelda NES', price: '80', currency: 'EUR', url: 'https://www.vinted.pt/items/v-missing' }
  ]
}));
await fs.writeFile(path.join(vintedDir, 'latest.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T00:00:00Z', newCount: 0 },
  items: [{ id: 'v1', title: 'Dino Crisis PS1', price: '25', currency: 'EUR', url: 'https://www.vinted.pt/items/v1' }]
}));
await fs.writeFile(path.join(vintedDir, 'new.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T00:00:00Z', newCount: 0 },
  items: []
}));

const vinted = await resurfaceVintedPriceDrops({
  dataDir: vintedDir,
  previousLatestPath: oldVintedLatest,
  minDropAmount: 5,
  minDropPercent: 20
});
assert.equal(vinted.drops.length, 1, 'First deployment run must use the pre-search latest snapshot as its baseline.');
assert.equal(vinted.reviewItems.length, 1);
assert.equal(vinted.reviewItems[0].marketplaceEvent.previousPrice, 80);
assert.equal(vinted.reviewItems[0].marketplaceEvent.currentPrice, 25);
assert.equal(vinted.state.v1.lastPrice, 25);
assert.equal(vinted.state.v1.firstSeenAt, '2026-08-20T18:00:00Z');
assert.equal(vinted.state['v-missing'].lastPrice, 80, 'Bootstrap state must retain snapshot listings missing from the current result.');

const nextVintedSnapshot = path.join(root, 'vinted-latest-before-next.json');
await fs.writeFile(nextVintedSnapshot, JSON.stringify({
  meta: { generatedAt: '2026-08-21T00:00:00Z' },
  items: [{ id: 'v1', title: 'Dino Crisis PS1', price: '25', currency: 'EUR', url: 'https://www.vinted.pt/items/v1' }]
}));
await fs.writeFile(path.join(vintedDir, 'latest.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T06:00:00Z', newCount: 0 },
  items: [
    { id: 'v1', title: 'Dino Crisis PS1', price: '25', currency: 'EUR', url: 'https://www.vinted.pt/items/v1' },
    { id: 'v-missing', title: 'Zelda NES', price: '25', currency: 'EUR', url: 'https://www.vinted.pt/items/v-missing' }
  ]
}));
await fs.writeFile(path.join(vintedDir, 'new.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T06:00:00Z', newCount: 0 },
  items: []
}));
const vintedAgain = await resurfaceVintedPriceDrops({
  dataDir: vintedDir,
  previousLatestPath: nextVintedSnapshot,
  minDropAmount: 5,
  minDropPercent: 20
});
assert.equal(vintedAgain.drops.length, 1, 'A temporarily missing bootstrap listing must still alert if it reappears materially cheaper.');
assert.equal(vintedAgain.drops[0].id, 'v-missing');
assert.equal(vintedAgain.drops[0].marketplaceEvent.previousPrice, 80);
assert.equal(vintedAgain.drops[0].marketplaceEvent.currentPrice, 25);
assert.equal(vintedAgain.state.v1.lastPrice, 25);

await fs.writeFile(path.join(vintedDir, 'latest.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T12:00:00Z', newCount: 0 },
  items: [
    { id: 'v1', title: 'Dino Crisis PS1', price: '25', currency: 'EUR', url: 'https://www.vinted.pt/items/v1' },
    { id: 'v-missing', title: 'Zelda NES', price: '25', currency: 'EUR', url: 'https://www.vinted.pt/items/v-missing' }
  ]
}));
await fs.writeFile(path.join(vintedDir, 'new.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T12:00:00Z', newCount: 0 },
  items: []
}));
const vintedThird = await resurfaceVintedPriceDrops({
  dataDir: vintedDir,
  previousLatestPath: nextVintedSnapshot,
  minDropAmount: 5,
  minDropPercent: 20
});
assert.equal(vintedThird.drops.length, 0, 'Persisted state must win over bootstrap snapshots and avoid repeat alerts.');

const suppressingFeedback = path.join(root, 'feedback.json');
await fs.writeFile(suppressingFeedback, JSON.stringify({
  version: 1,
  listings: { 'vinted:v-missing': { source: 'vinted', listingId: 'v-missing', status: 'rejected' } },
  sellers: {},
  wantedTargets: []
}));
await fs.writeFile(path.join(vintedDir, 'new.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T12:00:00Z' },
  items: [{ id: 'v-missing', title: 'Stale rejected item', price: 25, currency: 'EUR' }]
}));
const feedbackGuarded = await resurfaceVintedPriceDrops({
  dataDir: vintedDir,
  previousLatestPath: oldVintedLatest,
  feedbackPath: suppressingFeedback,
  minDropAmount: 5,
  minDropPercent: 20
});
assert.equal(feedbackGuarded.reviewItems.some((item) => item.id === 'v-missing'), false,
  'Price-drop resurfacing must not resurrect a feedback-suppressed listing from stale state.');

const localizedCacheDir = path.join(root, 'localized-cache');
await fs.mkdir(localizedCacheDir, { recursive: true });
await fs.writeFile(path.join(localizedCacheDir, 'vinted-price-drops.json'), JSON.stringify({
  meta: { generatedAt: '2026-08-21T12:00:00Z' },
  items: [{
    id: 'localized',
    title: 'Resident Evil PS1',
    price: '25,50',
    currency: 'EUR',
    marketplaceEvent: {
      type: 'PRICE_DROP',
      previousPrice: 80,
      currentPrice: 25.5,
      dropAmount: 54.5,
      dropPercent: 68.1
    }
  }]
}));
await fs.writeFile(path.join(localizedCacheDir, 'detail-cache.json'), JSON.stringify({
  items: {
    localized: {
      id: 'localized',
      price: '80',
      currency: 'EUR',
      description: 'Cached description should survive price synchronization.'
    }
  }
}));
const localizedCache = await syncVintedPriceDropCache({ dataDir: localizedCacheDir });
assert.equal(localizedCache.updatedCount, 1);
assert.equal(localizedCache.cache.items.localized.price, 25.5, 'Detail cache must store the normalized numeric current price.');
assert.equal(typeof localizedCache.cache.items.localized.price, 'number');
assert.equal(localizedCache.cache.items.localized.description, 'Cached description should survive price synchronization.');

const olxDir = path.join(root, 'olx');
await fs.mkdir(olxDir, { recursive: true });
const oldSeen = path.join(root, 'olx-seen-before.json');
await fs.writeFile(oldSeen, JSON.stringify({ ids: { o1: { lastPrice: 80, lastEffectivePrice: 80, triageVersion: 4 } } }));
await fs.writeFile(path.join(olxDir, 'olx-candidates.json'), JSON.stringify({
  generationId: 'refined-olx',
  meta: { generatedAt: '2026-08-21T00:00:00Z' },
  items: [{
    id: 'o1',
    title: 'Dino Crisis PS1',
    price: 25,
    effectivePrice: 25,
    currency: 'EUR',
    platform: 'PS1',
    rejectReasons: [],
    url: 'https://www.olx.pt/d/anuncio/test-IDabc.html'
  }]
}));
await fs.writeFile(path.join(olxDir, 'olx-new-review.json'), JSON.stringify({
  generationId: 'refined-olx',
  meta: { generatedAt: '2026-08-21T00:00:00Z', newCandidates: 0 },
  items: []
}));
await fs.writeFile(path.join(olxDir, 'refine-olx-generation.json'), JSON.stringify({
  version: 1, generationId: 'refined-olx'
}));

const olx = await resurfaceOlxPriceDrops({
  dataDir: olxDir,
  previousSeenPath: oldSeen,
  minDropAmount: 5,
  minDropPercent: 20
});
assert.equal(olx.drops.length, 1);
assert.equal(olx.reviewItems.length, 1);
assert.equal(olx.reviewItems[0].marketplaceEvent.dropPercent, 68.8);

const vintedReport = await fs.readFile(path.join(vintedDir, 'vinted-price-drops.md'), 'utf8');
assert.match(vintedReport, /Price drops detected: 0/);
assert.match(vintedReport, /Globally notifiable: 0/);
const olxReport = await fs.readFile(path.join(olxDir, 'olx-price-drops.md'), 'utf8');
assert.match(olxReport, /80\.00 EUR → 25\.00 EUR/);
const olxReview = await fs.readFile(path.join(olxDir, 'olx-new-review.md'), 'utf8');
assert.match(olxReview, /Candidates: 1/);
assert.match(olxReview, /Dino Crisis PS1/);
assert.match(olxReview, /25,00 EUR/);

await fs.rm(root, { recursive: true, force: true });
console.log('Marketplace price-drop resurfacing regression tests passed.');
