import assert from 'node:assert/strict';
import {
  editionCompatible,
  parseProductPage,
  parseSearchLinks,
  platformConfig,
  referenceFor
} from './pricecharting.mjs';

const productHtml = `
  <h1 id="product_name"><a>PAL Playstation 2</a> Burnout 3: Takedown</h1>
  <table id="price_data"><tr>
    <td id="used_price"><span class="price js-price">$7.98</span><span>3 sales per month</span></td>
    <td id="complete_price"><span class="price js-price">$9.59</span><span>2 sales per month</span></td>
    <td id="new_price"><span class="price js-price">$20.00</span></td>
  </tr></table>`;

const burnout = parseProductPage(
  productHtml,
  'https://www.pricecharting.com/game/pal-playstation-2/burnout-3-takedown',
  'PS2',
  'Burnout 3 Takedown'
);
assert.equal(burnout?.looseUsd, 7.98);
assert.equal(burnout?.cibUsd, 9.59);
assert.equal(burnout?.looseVolumeAnnual, 36);
assert.equal(burnout?.matchConfidence, 'high');

const searchHtml = `
  <table>
    <tr><td><a href="/game/pal-playstation-2/peter-jackson%27s-king-kong">Peter Jackson's King Kong</a></td></tr>
    <tr><td><a href="/game/pal-playstation-2/peter-jackson%27s-king-kong-limited-collector%27s-edition">Peter Jackson's King Kong Limited Collector's Edition</a></td></tr>
  </table>`;
const collectorLinks = parseSearchLinks(
  searchHtml,
  'PS2',
  "Peter Jackson's King Kong Limited Collector's Edition"
);
assert.equal(collectorLinks.length, 1);
assert.match(collectorLinks[0].url, /limited-collector/);
assert.equal(editionCompatible("King Kong Limited Collector's Edition", 'King Kong'), false);
assert.equal(editionCompatible('King Kong', "King Kong Limited Collector's Edition"), false);

// Portugal valuation is PAL-only for Switch. A global/non-PAL page must never
// win because it happens to have a higher or more attractive market value.
assert.deepEqual(platformConfig('Switch')?.slugs, ['pal-nintendo-switch']);
const samuraiSearch = `
  <a href="/game/nintendo-switch/samurai-shodown">Samurai Shodown</a>
  <a href="/game/pal-nintendo-switch/samurai-shodown">Samurai Shodown PAL Nintendo Switch</a>`;
const samuraiLinks = parseSearchLinks(samuraiSearch, 'Switch', 'Samurai Shodown');
assert.equal(samuraiLinks.length, 1);
assert.match(samuraiLinks[0].url, /pal-nintendo-switch/);

// Day One is a materially different edition. The plain 20th Anniversary CeX
// item must not inherit the Day One Edition PriceCharting valuation.
assert.equal(
  editionCompatible('Guilty Gear 20th Anniversary', 'Guilty Gear 20th Anniversary Day One Edition'),
  false
);
assert.equal(
  editionCompatible('Guilty Gear 20th Anniversary Day One Edition', 'Guilty Gear 20th Anniversary'),
  false
);
const guiltyGearSearch = `
  <a href="/game/pal-nintendo-switch/guilty-gear-20th-anniversary-day-one-edition">Guilty Gear 20th Anniversary Day One Edition</a>
  <a href="/game/pal-nintendo-switch/guilty-gear-20th-anniversary">Guilty Gear 20th Anniversary</a>`;
const guiltyGearLinks = parseSearchLinks(guiltyGearSearch, 'Switch', 'Guilty Gear 20th Anniversary');
assert.equal(guiltyGearLinks.length, 1);
assert.match(guiltyGearLinks[0].url, /20th-anniversary$/);

// Marketplace titles may contain Portuguese condition/noise terms. They must
// still resolve to the clean PAL product title.
const gbc720 = parseProductPage(
  `<h1 id="product_name">720º PAL Game Boy Color</h1><td id="used_price"><span class="price">$7.76</span></td><td id="complete_price"><span class="price">$11.51</span></td>`,
  'https://www.pricecharting.com/game/pal-gameboy-color/720',
  'GBC',
  '720º – Game Boy Color (Original, Com Caixa)'
);
assert.equal(gbc720?.matchConfidence, 'high');
assert.equal(gbc720?.looseUsd, 7.76);
assert.equal(gbc720?.cibUsd, 11.51);

const nesBuy = referenceFor('NES', { looseUsd: 50, looseVolumeAnnual: 10 }, 0.85, 20);
assert.equal(nesBuy?.verdict, 'BUY');
assert.equal(nesBuy?.referenceCondition, 'Loose');

const ps2Buy = referenceFor('PS2', {
  looseUsd: 40,
  cibUsd: 50,
  looseVolumeAnnual: 20,
  cibVolumeAnnual: 20
}, 0.85, 20);
assert.equal(ps2Buy?.verdict, 'BUY');

const ps2CibOnly = referenceFor('PS2', {
  looseUsd: 18,
  cibUsd: 50,
  looseVolumeAnnual: 20,
  cibVolumeAnnual: 20
}, 0.85, 20);
assert.equal(ps2CibOnly?.verdict, 'WATCH');

const rareBuy = referenceFor('NES', { looseUsd: 100, looseVolumeAnnual: 0.5 }, 0.85, 20);
assert.equal(rareBuy?.verdict, 'WATCH');

console.log('PriceCharting matcher regression tests passed.');
