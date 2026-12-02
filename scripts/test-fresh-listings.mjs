import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  FRESH_LISTINGS_VERSION,
  freshListingKey,
  freshLocalLookupTitles,
  inferFreshPlatform,
  mergeFreshListings,
  publishFreshListings
} from './fresh-listings.mjs';

const localCatalog = buildPricechartingLocalCatalogIndex({
  version: 1,
  currency: 'USD',
  games: [
    {
      platform: 'PS2', region: 'PAL', title: 'Suikoden V', normalizedTitle: 'suikoden v', aliases: ['Suikoden 5'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/suikoden-v', loose: 50, cib: 80, new: 120
    },
    {
      platform: 'NES', region: 'PAL', title: 'Legend of Zelda', normalizedTitle: 'legend of zelda', aliases: ['Zelda'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nes/legend-of-zelda', loose: 25, cib: 70, new: 140
    }
  ]
});
const localFx = { rate: 0.9, source: 'test-fx', fetchedAt: '2026-09-04T09:00:00Z' };

assert.equal(localCatalog.currency, 'USD');
assert.equal(freshListingKey('OLX', 'ID123'), 'olx:ID123');
assert.equal(freshListingKey('', 'ID123'), null);
assert.equal(inferFreshPlatform('Suikoden V PS2'), 'PS2');
assert.equal(inferFreshPlatform('Nintendo GameCube Resident Evil 4'), 'GameCube');
assert.equal(inferFreshPlatform('PSP game'), null, 'PSP stays excluded');
assert.deepEqual(freshLocalLookupTitles('Suikoden 5 PS2', 'PS2'), ['Suikoden 5 PS2', 'Suikoden 5']);

const first = mergeFreshListings({ version: 1, items: [] }, [
  {
    source: 'olx', listingId: 'ID1', title: 'Suikoden 5 PS2', price: 10, currency: 'EUR',
    url: 'https://www.olx.pt/d/anuncio/test-ID1.html', firstSeenAt: '2026-09-04T10:00:00Z'
  },
  {
    source: 'vinted', listingId: '2', title: 'Zelda Nintendo NES', price: '15.5', currency: 'EUR', platform: 'NES',
    url: 'https://www.vinted.pt/items/2-test', firstSeenAt: '2026-09-04T10:01:00Z'
  },
  { source: '', listingId: 'broken', title: 'ignored' }
], { now: '2026-09-04T10:02:00Z', localCatalog, localFx });

assert.equal(first.version, FRESH_LISTINGS_VERSION);
assert.equal(first.meta.addedThisRun, 2);
assert.equal(first.items.length, 2);
assert.equal(first.meta.sourceCounts.olx, 1);
assert.equal(first.meta.sourceCounts.vinted, 1);
const suikoden = first.items.find((item) => item.key === 'olx:ID1');
assert.equal(suikoden.platform, 'PS2');
assert.equal(suikoden.localMatch.title, 'Suikoden V');
assert.equal(suikoden.localCurrency, 'USD');
assert.equal(suikoden.localLoose, 50);
assert.equal(suikoden.localCib, 80);
assert.equal(suikoden.localNew, 120);
assert.equal(suikoden.localFxUsdEur, 0.9);
assert.equal(suikoden.localFxSource, 'test-fx');
assert.equal(suikoden.localFxFetchedAt, '2026-09-04T09:00:00.000Z');
assert.equal(suikoden.localLooseEur, 45);
assert.equal(suikoden.localCibEur, 72);
assert.equal(suikoden.localNewEur, 108);

const noFx = mergeFreshListings({ version: 1, items: [] }, [
  {
    source: 'olx', listingId: 'NOFX', title: 'Suikoden V PS2', price: 10, currency: 'EUR',
    url: 'https://www.olx.pt/d/anuncio/test-NOFX.html'
  }
], { now: '2026-09-04T10:03:00Z', localCatalog });
assert.equal(noFx.items[0].localCurrency, 'USD', 'raw local prices remain explicitly USD without FX');
assert.equal(noFx.items[0].localLoose, 50);
assert.equal(noFx.items[0].localLooseEur, null, 'EUR is never invented without a local FX rate');

const second = mergeFreshListings(first, [
  {
    source: 'olx', listingId: 'ID1', title: 'Suikoden 5 PS2', price: 8, currency: 'EUR',
    url: 'https://www.olx.pt/d/anuncio/test-ID1.html'
  }
], { now: '2026-09-04T11:00:00Z', localCatalog, localFx });
const updated = second.items.find((item) => item.key === 'olx:ID1');
assert.equal(second.meta.addedThisRun, 0, 're-observation is not new');
assert.equal(updated.firstSeenAt, '2026-09-04T10:00:00.000Z', 'first sighting is stable');
assert.equal(updated.lastSeenAt, '2026-09-04T11:00:00.000Z');
assert.equal(updated.price, 8);
assert.equal(updated.localLooseEur, 45, 're-observation preserves deterministic local EUR enrichment');

const retained = mergeFreshListings(second, [], {
  now: '2026-09-05T11:00:01Z', retentionDays: 1, localCatalog, localFx
});
assert.equal(retained.items.length, 0, 'feed items expire once they are older than the retention window');

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'fresh-listings-'));
try {
  const file = path.join(root, 'fresh-listings.json');
  await publishFreshListings([{ source: 'vinted', listingId: '99', title: 'Unknown Retro Game', price: 4 }], {
    file, now: '2026-09-04T12:00:00Z', localCatalog, localFx
  });
  const disk = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(disk.items[0].listingId, '99');
  assert.equal(disk.items[0].localMatch, null, 'missing valuation never blocks publication');
  assert.equal(disk.items[0].localCurrency, null);
  assert.equal(disk.items[0].localLooseEur, null);
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('Fresh listings fast-lane tests passed.');

// Listing photos for the Collection's Ofertas cards (2026-12-02): https marketplace CDNs only.
{
  const { freshListingPhoto, normalizeFreshListing } = await import('./fresh-listings.mjs');
  const assertPhoto = (await import('node:assert/strict')).default;
  assertPhoto.equal(freshListingPhoto({ photoUrl: 'https://images1.vinted.net/t/x/310x430/a.webp?s=1' }), 'https://images1.vinted.net/t/x/310x430/a.webp?s=1');
  assertPhoto.equal(freshListingPhoto({ image: 'https://ireland.apollo.olxcdn.com/v1/files/abc-PT/image' }), 'https://ireland.apollo.olxcdn.com/v1/files/abc-PT/image');
  assertPhoto.equal(freshListingPhoto({ photoUrl: 'http://images1.vinted.net/a.webp' }), null, 'https only');
  assertPhoto.equal(freshListingPhoto({ photoUrl: 'https://evil.example/a.webp' }), null, 'marketplace CDNs only');
  assertPhoto.equal(freshListingPhoto({ photoUrl: 'https://vinted.net.evil.example/a.webp' }), null, 'no suffix tricks');
  assertPhoto.equal(freshListingPhoto({}), null);
  const normalized = normalizeFreshListing({ source: 'vinted', listingId: '1', title: 'Zelda', price: 10, photoUrl: 'https://images1.vinted.net/p.webp' }, { localCatalog: null });
  assertPhoto.equal(normalized.photoUrl, 'https://images1.vinted.net/p.webp');
  const kept = mergeFreshListings({ version: 2, meta: {}, items: [{ ...normalized, lastSeenAt: '2026-12-01T00:00:00Z' }] },
    [{ source: 'vinted', listingId: '1', title: 'Zelda', price: 10, url: normalized.url }], { now: '2026-12-02T00:00:00Z', localCatalog: null });
  assertPhoto.equal(kept.items[0].photoUrl, 'https://images1.vinted.net/p.webp', 're-sighting without photo keeps the earlier photo');
  console.log('Fresh listing photo tests passed.');
}
