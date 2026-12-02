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
      platform: '3DS', title: 'Cocoto Alien Brick Breaker', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/cocoto-alien-brick-breaker',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: '3DS', title: 'Ben 10: Galactic Racing', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/ben-10-galactic-racing',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: '3DS', title: '7th Dragon III Code VFD', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-nintendo-3ds/7th-dragon-iii-code-vfd',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: 'PS2', title: 'Mega Man Legacy', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/mega-man-legacy',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: 'PS2', title: 'Megaman Legacy', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/megaman-legacy',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: 'PS2', title: 'Men', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/men',
      loose: 10, cib: 20, new: 30
    },
    {
      platform: 'PS2', title: 'Adventure Time: Finn and Jake Investigations', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/adventure-time-finn-and-jake-investigations',
      loose: 10, cib: 20, new: 30
    }
  ]
});

const boundary = lookupPricechartingLocalDetailed({
  platform: '3DS', title: 'Cocoto Alien BrickBreaker'
}, index);
assert.equal(boundary?.match.title, 'Cocoto Alien Brick Breaker');
assert.equal(boundary?.confidence, 'medium');
assert.equal(boundary?.matchedBy, 'token-boundary-equivalent');

assert.equal(lookupPricechartingLocalDetailed({
  platform: '3DS', title: 'Ben 10 Galatic Racing'
}, index), null, 'substantive spelling differences must not be hidden by compact matching');

assert.equal(lookupPricechartingLocalDetailed({
  platform: '3DS', title: '7th Dragon III Code VFO'
}, index), null, 'substantive acronym/version differences must remain unresolved');

assert.equal(lookupPricechartingLocalDetailed({
  platform: 'PS2', title: 'Me Gaman Legacy'
}, index), null, 'multiple products with the same compact signature must fail closed');

assert.equal(lookupPricechartingLocalDetailed({
  platform: 'PS2', title: 'X-Men'
}, index), null, 'short compact signatures and one-character identity tokens must not collapse to a generic title');

const tokenEquivalent = lookupPricechartingLocalDetailed({
  platform: 'PS2', title: 'Adventure Time: Finn & Jake Investigations'
}, index);
assert.equal(tokenEquivalent?.matchedBy, 'token-equivalent', 'existing safer token equivalence keeps precedence');

console.log('Safe token-boundary PriceCharting local matching tests passed.');
