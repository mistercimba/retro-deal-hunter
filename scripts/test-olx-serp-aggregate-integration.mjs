import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runOlxFreshWithRecovery } from './run-olx-fresh.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-serp-aggregate-integration-'));
const jsonResponse = (payload) => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  async text() { return JSON.stringify(payload); }
});

try {
  const searchConfigPath = path.join(root, 'olx-searches.json');
  const serpConfigPath = path.join(root, 'olx-fresh-serp.json');
  const feedbackPath = path.join(root, 'feedback.json');
  const seenPath = path.join(root, 'olx-seen.json');
  const fxCachePath = path.join(root, 'cex-value-cache.json');
  const feedPath = path.join(root, 'fresh-listings.json');
  const notificationStatePath = path.join(root, 'notification-state.json');
  const shadowStatePath = path.join(root, 'olx-serp-aggregate-shadow.json');

  await fs.writeFile(searchConfigPath, JSON.stringify({
    baseUrl: 'https://www.olx.pt/ads/',
    searches: [{ label: 'unused', query: 'unused', priority: 1 }]
  }));
  await fs.writeFile(serpConfigPath, JSON.stringify({
    baseUrl: 'https://www.olx.pt/ads/',
    maxAgeDays: 7,
    searches: [
      { label: 'SERP Nintendo retro', query: 'jogos nintendo', priority: 130, serpQuery: 'nintendo-detail' },
      { label: 'SERP PlayStation retro', query: 'jogos playstation', priority: 120, serpQuery: 'playstation-detail' },
      { label: 'SERP handheld Sega Wii', query: 'jogos sega', priority: 110, serpQuery: 'handheld-hybrid', aggregateShadow: true }
    ]
  }));
  await fs.writeFile(feedbackPath, JSON.stringify({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  await fs.writeFile(seenPath, JSON.stringify({ ids: {} }));
  await fs.writeFile(fxCachePath, JSON.stringify({ version: 3, fx: null, items: {} }));

  const payloads = [
    { organic_results: [] },
    { organic_results: [] },
    {
      organic_results: [
        {
          title: 'Nintendo 3DS XL vermelha • OLX.pt',
          link: 'https://www.olx.pt/d/anuncio/nintendo-3ds-xl-vermelha-IDCANON2.html',
          snippet: 'há 1 hora ... 140 €: Nintendo 3DS XL vermelha e funcional.'
        },
        {
          title: 'Consolas Nintendo usadas • OLX.pt',
          link: 'https://www.olx.pt/tecnologia-e-informatica/videojogos-consolas/',
          snippet: 'nitendo 3DS XL vermelha. Usado. 140 €. Fátima. Hoje às 10:00'
        },
        {
          title: 'Acessórios Wii • OLX.pt',
          link: 'https://www.olx.pt/tecnologia-e-informatica/videojogos-consolas/acessorios/',
          snippet: 'Sensor movimento nitendo Wii. Usado. 10 €. Lisboa. Hoje às 09:55'
        }
      ]
    }
  ];
  let calls = 0;
  const outcome = await runOlxFreshWithRecovery({
    configPath: searchConfigPath,
    serpConfigPath,
    feedbackPath,
    seenPath,
    feedPath,
    fxCachePath,
    notificationStatePath,
    serpAggregateShadowStatePath: shadowStatePath,
    serpOnly: true,
    serpRequestBudget: 3,
    now: '2026-09-12T10:05:00.000Z',
    sleepClient: async () => {},
    apiKey: 'test-key',
    serpFetchClient: async () => jsonResponse(payloads[calls++])
  });

  assert.equal(calls, 3, 'shadow lane must stay inside the existing three-request ceiling');
  assert.equal(outcome.result.additions.length, 1, 'aggregate rows must not become Fresh additions');
  assert.equal(outcome.result.additions[0].listingId, 'IDCANON2');
  assert.equal(outcome.result.aggregateShadow.canonicalSlot3DetailCount, 1);
  assert.equal(outcome.result.aggregateShadow.rawAggregateCount, 2);
  assert.equal(outcome.result.aggregateShadow.strictAggregateCount, 2);
  assert.equal(outcome.result.aggregateShadow.shadowEligibleCount, 1);
  assert.equal(outcome.result.aggregateShadow.newShadowCount, 1);
  assert.equal(outcome.result.aggregateShadow.identityResolution.candidateObservationCount, 1);
  assert.equal(outcome.result.aggregateShadow.identityResolution.resolvedCount, 1);
  assert.equal(outcome.result.aggregateShadow.identityResolution.ambiguousCount, 0);
  assert.equal(outcome.result.aggregateShadow.notificationCount, 0);
  assert.equal(outcome.result.aggregateShadow.valuationRequestCount, 0);

  const feed = JSON.parse(await fs.readFile(feedPath, 'utf8'));
  assert.equal(feed.items.length, 1,
    'identity resolution must not create a second Fresh feed item');
  assert.equal(feed.items[0].listingId, 'IDCANON2');
  assert.equal(feed.items.some((item) => item.title === 'nitendo 3DS XL vermelha'), false,
    'aggregate-only evidence must never enter the Fresh feed');

  const shadow = JSON.parse(await fs.readFile(shadowStatePath, 'utf8'));
  assert.equal(shadow.version, 2);
  assert.equal(shadow.items.length, 1);
  assert.equal(shadow.items[0].title, 'nitendo 3DS XL vermelha');
  assert.equal(shadow.items[0].listingId, 'IDCANON2');
  assert.equal(shadow.items[0].detailUrl, 'https://www.olx.pt/d/anuncio/nintendo-3ds-xl-vermelha-IDCANON2.html');
  assert.equal(shadow.items[0].identityResolution.status, 'resolved');
  assert.equal(shadow.items[0].identityResolution.priceExact, true);
  assert.equal(shadow.items[0].identityResolution.platformExact, true);
  assert.equal(shadow.items[0].observationCount, 1);
  assert.equal(shadow.items.some((item) => /Motion Plus/i.test(item.title)), false,
    'existing Fresh accessory filters must reject accessory aggregate rows');
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('OLX SERP aggregate shadow integration test passed.');
