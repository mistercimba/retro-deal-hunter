import assert from 'node:assert/strict';

import {
  buildPricechartingLocalCatalogIndex,
  lookupPricechartingLocalDetailed
} from './pricecharting-local-catalog.mjs';

const index = buildPricechartingLocalCatalogIndex({
  source: 'test',
  currency: 'USD',
  games: [
    {
      platform: '3DS', title: 'Adventure Time: Finn and Jake Investigations', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/adventure-time-finn-and-jake-investigations',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: '3DS', title: 'The Adventures Of Tintin: The Secret Of The Unicorn', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/the-adventures-of-tintin-the-secret-of-the-unicorn',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: '3DS', title: '7th Dragon III Code VFD', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/7th-dragon-iii-code-vfd',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: '3DS', title: 'Ben 10: Galactic Racing', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/ben-10-galactic-racing',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: 'PS2', title: 'The Thing', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/the-thing',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: 'PS2', title: 'Thing', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/thing',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: 'PS2', title: 'Alias Canonical', aliases: ['Alias and Name'],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/alias-canonical',
      loose: 10, cib: 20, new: 30
    }
  ]
});

const ampersand = lookupPricechartingLocalDetailed({
  platform: '3DS', title: 'Adventure Time: Finn & Jake Investigations'
}, index);
assert.equal(ampersand?.match.title, 'Adventure Time: Finn and Jake Investigations');
assert.equal(ampersand?.confidence, 'medium');
assert.equal(ampersand?.matchedBy, 'token-equivalent');

const articles = lookupPricechartingLocalDetailed({
  platform: '3DS', title: 'Adventures Of Tintin: Secret Of Unicorn'
}, index);
assert.equal(articles?.match.title, 'The Adventures Of Tintin: The Secret Of The Unicorn');
assert.equal(articles?.matchedBy, 'token-equivalent');

assert.equal(lookupPricechartingLocalDetailed({
  platform: '3DS', title: '7th Dragon III: Code VFO'
}, index), null, 'one substantive token typo must not be auto-matched');

assert.equal(lookupPricechartingLocalDetailed({
  platform: '3DS', title: 'Ben 10 Galatic Racing'
}, index), null, 'spelling-near matches below exact token equivalence must remain unresolved');

assert.equal(lookupPricechartingLocalDetailed({
  platform: 'PS2', title: 'A Thing'
}, index), null, 'multiple token-equivalent products must fail closed');

const aliasDirect = lookupPricechartingLocalDetailed({ platform: 'PS2', title: 'Alias and Name' }, index);
assert.equal(aliasDirect?.matchedBy, 'alias', 'exact verified aliases must keep precedence over token equivalence');

const aliasEquivalent = lookupPricechartingLocalDetailed({ platform: 'PS2', title: 'Alias & Name' }, index);
assert.equal(aliasEquivalent?.match.title, 'Alias Canonical');
assert.equal(aliasEquivalent?.matchedBy, 'token-equivalent');

console.log('Safe token-equivalent PriceCharting local matching tests passed.');
