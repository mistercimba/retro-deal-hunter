import assert from 'node:assert/strict';

import { buildPricechartingLocalCatalogIndex } from './pricecharting-local-catalog.mjs';
import {
  PRICECHARTING_LOCAL_LOOKUP_REASONS,
  classifyPricechartingLocalLookup,
  pricechartingLocalEntryHasUsablePrice
} from './pricecharting-local-miss.mjs';

const catalog = buildPricechartingLocalCatalogIndex({
  games: [
    {
      platform: 'PS2',
      title: 'Metal Gear Solid 3 Subsistence',
      aliases: ['MGS 3 Subsistence'],
      loose: 20,
      cib: 35,
      new: 80,
      pricechartingUrl: 'https://example.invalid/mgs3'
    },
    {
      platform: 'PS2',
      title: 'No Price Game',
      aliases: [],
      loose: null,
      cib: null,
      new: null
    },
    { platform: 'PS2', title: 'Alpha', aliases: ['Shared Alias'], loose: 5 },
    { platform: 'PS2', title: 'Beta', aliases: ['Shared Alias'], loose: 6 }
  ]
});

const matched = classifyPricechartingLocalLookup({
  platform: 'PS2',
  title: 'Metal Gear Solid 3 Subsistence'
}, catalog);
assert.equal(matched.status, 'matched');
assert.equal(matched.reason, PRICECHARTING_LOCAL_LOOKUP_REASONS.MATCHED);
assert.equal(matched.match?.title, 'Metal Gear Solid 3 Subsistence');
assert.equal(pricechartingLocalEntryHasUsablePrice(matched.match), true);

const alias = classifyPricechartingLocalLookup({ platform: 'PS2', title: 'MGS 3 Subsistence' }, catalog);
assert.equal(alias.status, 'matched');
assert.equal(alias.matchedBy, 'alias');

const missingPrice = classifyPricechartingLocalLookup({ platform: 'PS2', title: 'No Price Game' }, catalog);
assert.equal(missingPrice.reason, PRICECHARTING_LOCAL_LOOKUP_REASONS.PRICE_DATA_MISSING);
assert.equal(pricechartingLocalEntryHasUsablePrice(missingPrice.match), false);

const ambiguous = classifyPricechartingLocalLookup({ platform: 'PS2', title: 'Shared Alias' }, catalog);
assert.equal(ambiguous.reason, PRICECHARTING_LOCAL_LOOKUP_REASONS.AMBIGUOUS_LOCAL_MATCH);

const nearMiss = classifyPricechartingLocalLookup({
  platform: 'PS2',
  title: 'Metal Gear Solid 3 Subsistence Special'
}, catalog);
assert.equal(nearMiss.reason, PRICECHARTING_LOCAL_LOOKUP_REASONS.LOCAL_MATCH_FAILED);
assert.equal(nearMiss.suggestions[0]?.title, 'Metal Gear Solid 3 Subsistence');
assert.ok(nearMiss.suggestions[0]?.score >= 0.45);

const absent = classifyPricechartingLocalLookup({ platform: 'PS2', title: 'Definitely Imaginary Racing 2099' }, catalog);
assert.equal(absent.reason, PRICECHARTING_LOCAL_LOOKUP_REASONS.NOT_IN_LOCAL_CATALOG);
assert.deepEqual(absent.suggestions, []);

const unsupportedPlatform = classifyPricechartingLocalLookup({ platform: 'PSP', title: 'Metal Gear Solid' }, catalog);
assert.equal(unsupportedPlatform.reason, PRICECHARTING_LOCAL_LOOKUP_REASONS.UNSUPPORTED_PLATFORM_OR_REGION);

const unsupportedRegion = classifyPricechartingLocalLookup({
  platform: 'PS2',
  title: 'Metal Gear Solid 3 Subsistence',
  region: 'NTSC-U'
}, catalog);
assert.equal(unsupportedRegion.reason, PRICECHARTING_LOCAL_LOOKUP_REASONS.UNSUPPORTED_PLATFORM_OR_REGION);

console.log('PriceCharting local miss classification tests passed.');
