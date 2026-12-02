import assert from 'node:assert/strict';

import {
  fetchTargetedPricechartingPalProduct,
  refreshPricechartingPalSupplementProduct
} from './pricecharting-targeted-refresh.mjs';

const mainCatalog = {
  version: 1,
  generatedAt: '2026-09-01T00:00:00.000Z',
  source: 'pricecharting-pal-local-snapshot',
  region: 'PAL',
  currency: 'USD',
  games: [
    {
      platform: 'PS2', region: 'PAL', title: 'Already Local', normalizedTitle: 'already local', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/already-local',
      loose: 10, cib: 20, new: 40, scrapedAt: '2026-09-01T00:00:00.000Z'
    },
    {
      platform: 'PS2', region: 'PAL', title: 'Needs Prices', normalizedTitle: 'needs prices', aliases: [],
      pricechartingUrl: 'https://www.pricecharting.com/game/pal-playstation-2/needs-prices',
      loose: null, cib: null, new: null, scrapedAt: '2026-09-01T00:00:00.000Z'
    }
  ]
};

const emptySupplement = {
  version: 1,
  generatedAt: '2026-09-07T10:00:00.000Z',
  source: 'pricecharting-pal-supplement',
  region: 'PAL',
  currency: 'USD',
  games: []
};

function productHtml(title, { loose = '$12.00', cib = '$24.00', fresh = '$50.00' } = {}) {
  return `<html><body>
    <h1 id="product_name">${title}</h1>
    <div id="used_price"><span class="price">${loose}</span></div>
    <div id="complete_price"><span class="price">${cib}</span></div>
    <div id="new_price"><span class="price">${fresh}</span></div>
  </body></html>`;
}

function response({ status = 200, url, text = '' }) {
  return {
    status,
    ok: status >= 200 && status < 300,
    url,
    async text() { return text; }
  };
}

let calls = 0;
const noNetwork = async () => { calls += 1; throw new Error('network should not be called'); };
const already = await refreshPricechartingPalSupplementProduct({
  platform: 'PS2', title: 'Already Local', mainCatalog, supplement: emptySupplement, fetchImpl: noNetwork
});
assert.equal(already.status, 'already-local');
assert.equal(already.httpAttempts, 0);
assert.equal(calls, 0, 'an already usable local product must do zero network work');

calls = 0;
const fillMissingFetch = async (url) => {
  calls += 1;
  return response({
    url: 'https://www.pricecharting.com/game/pal-playstation-2/needs-prices',
    text: productHtml('Needs Prices', { loose: '$15.00', cib: '$30.00', fresh: '$60.00' })
  });
};
const filled = await refreshPricechartingPalSupplementProduct({
  platform: 'PS2', title: 'Needs Prices', mainCatalog, supplement: emptySupplement,
  fetchImpl: fillMissingFetch, now: '2026-09-07T10:10:00.000Z'
});
assert.equal(filled.status, 'repaired');
assert.equal(filled.httpAttempts, 1);
assert.equal(calls, 1);
assert.equal(filled.supplement.games.length, 1);
assert.equal(filled.supplement.games[0].pricechartingUrl, mainCatalog.games[1].pricechartingUrl);
assert.equal(filled.supplement.games[0].loose, 15);
assert.equal(filled.diagnosisAfter.status, 'matched');

calls = 0;
const newProductFetch = async (url) => {
  calls += 1;
  return response({
    url: 'https://www.pricecharting.com/game/pal-gamecube/missing-game',
    text: productHtml('Missing Game', { loose: '$25.00', cib: '$40.00', fresh: '$90.00' })
  });
};
const added = await refreshPricechartingPalSupplementProduct({
  platform: 'GameCube', title: 'Missing Game', mainCatalog, supplement: emptySupplement,
  fetchImpl: newProductFetch, now: '2026-09-07T10:11:00.000Z'
});
assert.equal(added.status, 'repaired');
assert.equal(added.httpAttempts, 1);
assert.equal(added.supplement.games[0].title, 'Missing Game');
assert.equal(added.diagnosisAfter.status, 'matched');

calls = 0;
const fallbackFetch = async (url) => {
  calls += 1;
  if (url.includes('/game/pal-playstation-2/metal-gear-solid-3-subsistence-special')) {
    return response({ status: 404, url, text: '' });
  }
  if (url.includes('/search-products?')) {
    return response({
      url,
      text: '<a href="/game/pal-playstation-2/metal-gear-solid-3-subsistence">Metal Gear Solid 3 Subsistence</a>'
    });
  }
  return response({
    url: 'https://www.pricecharting.com/game/pal-playstation-2/metal-gear-solid-3-subsistence',
    text: productHtml('Metal Gear Solid 3 Subsistence')
  });
};
const fallback = await fetchTargetedPricechartingPalProduct({
  platform: 'PS2', title: 'Metal Gear Solid 3 Subsistence Special', fetchImpl: fallbackFetch, maxRequests: 4
});
assert.equal(fallback.status, 'found');
assert.equal(fallback.source, 'public-search');
assert.equal(fallback.httpAttempts, 3);
assert.equal(calls, 3);

calls = 0;
const blocked = await fetchTargetedPricechartingPalProduct({
  platform: 'PS2', title: 'Blocked Game', maxRequests: 4,
  fetchImpl: async (url) => {
    calls += 1;
    return response({ status: 429, url, text: 'Too many requests' });
  }
});
assert.equal(blocked.status, 'blocked');
assert.equal(blocked.stopReason, 'rate-limited');
assert.equal(blocked.httpAttempts, 1);
assert.equal(calls, 1, 'anti-bot/rate-limit must stop immediately');

calls = 0;
const budgeted = await fetchTargetedPricechartingPalProduct({
  platform: 'PS2', title: 'Budget Game', maxRequests: 2,
  fetchImpl: async (url) => {
    calls += 1;
    if (calls === 1) return response({ status: 404, url, text: '' });
    return response({
      url,
      text: '<a href="/game/pal-playstation-2/budget-game-real">Budget Game</a>'
    });
  }
});
assert.equal(budgeted.status, 'budget-exhausted');
assert.equal(budgeted.httpAttempts, 2);
assert.equal(calls, 2, 'targeted refresh must never exceed its request budget');

const unsupported = await refreshPricechartingPalSupplementProduct({
  platform: 'PSP', title: 'Unsupported', mainCatalog, supplement: emptySupplement,
  fetchImpl: noNetwork
});
assert.equal(unsupported.status, 'not-repairable');
assert.equal(unsupported.httpAttempts, 0);

console.log('Bounded targeted PriceCharting PAL refresh tests passed.');
