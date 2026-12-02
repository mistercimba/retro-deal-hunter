import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runOlxFreshWithRecovery } from './run-olx-fresh.mjs';
import { parseSerpListingPrice, serpListingAgeDays } from './olx-serp-fresh.mjs';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'olx-fresh-serp-fallback-'));
const card = (id, title, price = 10) => `<article data-cy="l-card"><a href="/d/anuncio/${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id}.html"><h2 data-testid="ad-title">${title}</h2><p data-testid="ad-price">${price} €</p></a></article>`;
const page = (...cards) => `<html><body>${cards.join('')}</body></html>`;
const unavailable = () => {
  const error = new Error('403 Forbidden');
  error.status = 403;
  error.retryable = false;
  return error;
};
const jsonResponse = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: status === 200 ? 'OK' : 'Error',
  async text() { return JSON.stringify(payload); }
});

async function writeConfig(file, searches, extra = {}) {
  await fs.writeFile(file, JSON.stringify({ baseUrl: 'https://www.olx.pt/ads/', ...extra, searches }));
}

assert.equal(parseSerpListingPrice('há 4 dias ... 30 €: Dragon Ball Z Budokai Tenkaichi PS2 jogo completo'), 30);
assert.equal(parseSerpListingPrice('17/08/2026 ... 15 €: Jogo de PlayStation 2 com manual'), 15);
assert.equal(parseSerpListingPrice('há 6 dias ... Donkey Kong Country Game Boy Color. 15 €. Almada.'), null,
  'a price belonging to a related result inside the snippet must not be treated as the listing price');
assert.equal(parseSerpListingPrice('Publicado 18 de agosto de 2026. Playstation 2 - PS2 com 6 jogos. 100 €. Estado: Usado.'), 100);
assert.ok(serpListingAgeDays('há 17 horas ...', new Date('2026-09-11T16:00:00Z')) < 1);
assert.equal(serpListingAgeDays('04/09/2026 ...', new Date('2026-09-11T16:00:00Z')), 7);

try {
  const searchConfigPath = path.join(root, 'olx-searches.json');
  const serpConfigPath = path.join(root, 'olx-fresh-serp.json');
  const feedbackPath = path.join(root, 'feedback.json');
  const seenPath = path.join(root, 'olx-seen.json');
  const fxCachePath = path.join(root, 'cex-value-cache.json');

  await writeConfig(searchConfigPath, [
    { label: 'Probe A', query: 'probe-a', priority: 100 },
    { label: 'Probe B', query: 'probe-b', priority: 90 },
    { label: 'Probe C', query: 'probe-c', priority: 80 }
  ]);
  await writeConfig(serpConfigPath, [
    { label: 'SERP Nintendo retro', query: 'jogos nintendo', priority: 130, serpQuery: 'site:olx.pt/d/anuncio (zelda OR gamecube OR nes)' },
    { label: 'SERP PlayStation retro', query: 'jogos playstation', priority: 120, serpQuery: 'site:olx.pt/d/anuncio (ps2 OR ps1)' },
    { label: 'SERP handheld Sega', query: 'jogos sega', priority: 110, serpQuery: 'site:olx.pt/d/anuncio (game boy OR sega)' }
  ], { maxAgeDays: 7 });
  await fs.writeFile(feedbackPath, JSON.stringify({ version: 1, listings: {}, sellers: {}, wantedTargets: [] }));
  await fs.writeFile(seenPath, JSON.stringify({ ids: {} }));
  await fs.writeFile(fxCachePath, JSON.stringify({ version: 3, fx: null, items: {} }));

  const diagnosticPayloads = [
    {
      organic_results: [
        {
          title: 'Consola Gamecube Arcos E Mogofores • OLX.pt',
          link: 'https://www.olx.pt/d/anuncio/consola-gamecube-IDITDsY.html',
          snippet: 'há 2 dias ... 95 €: Preço pelo conjunto Gamecube chipada: 95€ Consola Gamecube edição Metroid.'
        },
        {
          title: 'Bio Bytes T-Rex Dinosaur eletrónico portátil Almada • OLX.pt',
          link: 'https://www.olx.pt/d/anuncio/bio-bytes-t-rex-dinosaur-eletrnico-porttil-IDJ5wQ1.html',
          snippet: 'há 6 dias ... Donkey Kong Country Game Boy Color. 15 €. Almada, Cova Da Piedade.'
        },
        {
          title: 'Zelda NES antigo Lisboa • OLX.pt',
          link: 'https://www.olx.pt/d/anuncio/zelda-nes-antigo-IDOLD01.html',
          snippet: '03/09/2026 ... 20 €: Zelda NES original.'
        }
      ]
    },
    {
      organic_results: [
        {
          title: 'Dragon Ball Z Budokai Tenkaichi PS2 Algés • OLX.pt',
          link: 'https://www.olx.pt/d/anuncio/dragon-ball-z-budokai-tenkaichi-ps2-IDHrEJx.html',
          snippet: 'há 4 dias ... 30 €: Dragon Ball Z Budokai Tenkaichi PS2 jogo completo e em excelente condições.'
        },
        {
          title: 'Conversor Ps2 to HDMI BitFunx • OLX.pt',
          link: 'https://www.olx.pt/d/anuncio/conversor-ps2-to-hdmi-bitfunx-IDJck6w.html',
          snippet: 'há 4 dias ... 13 €: Conversor Ps2 para HDMI BitFunx - Novo e Lacrado.'
        }
      ]
    },
    { organic_results: [] }
  ];

  {
    const feedPath = path.join(root, 'direct-serp-feed.json');
    const notificationStatePath = path.join(root, 'direct-serp-notifications.json');
    const calls = [];
    const result = await runOlxFreshWithRecovery({
      configPath: searchConfigPath,
      serpConfigPath,
      feedbackPath,
      seenPath,
      feedPath,
      fxCachePath,
      notificationStatePath,
      serpOnly: true,
      serpRequestBudget: 3,
      now: '2026-09-11T16:30:00Z',
      sleepClient: async () => {},
      apiKey: 'test-key',
      serpFetchClient: async (url) => {
        calls.push(url);
        return jsonResponse(diagnosticPayloads[calls.length - 1]);
      }
    });

    assert.equal(result.mode, 'serp-fallback-direct');
    assert.equal(result.probe.skipped, true);
    assert.equal(calls.length, 3, 'emergency SERP mode is bounded to the three configured indexed searches');
    assert.ok(calls.every((url) => url.startsWith('https://scrappa.co/api/search-light?')));
    assert.ok(calls.every((url) => new URL(url).searchParams.get('dateRestrict') === 'd7'));
    assert.equal(result.result.search.requests, 3);
    assert.equal(result.result.search.successfulRequests, 3);
    assert.deepEqual(
      result.result.additions.map((item) => item.listingId).sort(),
      ['IDHrEJx', 'IDITDsY'],
      'only recent OLX detail results with reliable own-price evidence and valid product evidence are published'
    );
  }

  {
    const feedPath = path.join(root, 'probe-fallback-feed.json');
    const notificationStatePath = path.join(root, 'probe-fallback-notifications.json');
    let olxCalls = 0;
    let serpCalls = 0;
    const result = await runOlxFreshWithRecovery({
      configPath: searchConfigPath,
      serpConfigPath,
      feedbackPath,
      seenPath,
      feedPath,
      fxCachePath,
      notificationStatePath,
      probeRequestBudget: 3,
      serpRequestBudget: 3,
      delayMs: 0,
      now: '2026-09-11T16:31:00Z',
      sleepClient: async () => {},
      apiKey: 'test-key',
      fetchClient: async () => { olxCalls += 1; throw unavailable(); },
      serpFetchClient: async () => { serpCalls += 1; return jsonResponse({ organic_results: [] }); }
    });

    assert.equal(result.mode, 'serp-fallback');
    assert.equal(olxCalls, 3, 'normal recovery still performs only the established three direct OLX probes');
    assert.equal(serpCalls, 3, 'total direct-search outage switches to three bounded SERP queries');
    assert.equal(result.result.search.successfulRequests, 3, 'successful empty SERP responses are healthy source evidence');
  }

  {
    const feedPath = path.join(root, 'healthy-search-feed.json');
    const notificationStatePath = path.join(root, 'healthy-search-notifications.json');
    let serpCalls = 0;
    const result = await runOlxFreshWithRecovery({
      configPath: searchConfigPath,
      serpConfigPath,
      feedbackPath,
      seenPath,
      feedPath,
      fxCachePath,
      notificationStatePath,
      probeRequestBudget: 3,
      requestBudget: 3,
      delayMs: 0,
      now: '2026-09-11T16:31:30Z',
      sleepClient: async () => {},
      apiKey: 'test-key',
      fetchClient: async () => page(card('IDNORMAL', 'Suikoden V PS2')),
      serpFetchClient: async () => { serpCalls += 1; throw new Error('SERP fallback must not run after a healthy direct probe'); }
    });

    assert.equal(result.mode, 'search');
    assert.equal(result.probe.healthy, true);
    assert.equal(serpCalls, 0, 'healthy normal OLX search remains authoritative');
  }

  {
    const feedPath = path.join(root, 'failed-serp-feed.json');
    const notificationStatePath = path.join(root, 'failed-serp-notifications.json');
    const originalFeed = JSON.stringify({ version: 1, meta: {}, items: [] });
    await fs.writeFile(feedPath, originalFeed);
    let serpCalls = 0;

    await assert.rejects(
      runOlxFreshWithRecovery({
        configPath: searchConfigPath,
        serpConfigPath,
        feedbackPath,
        seenPath,
        feedPath,
        fxCachePath,
        notificationStatePath,
        serpOnly: true,
        serpRequestBudget: 3,
        now: '2026-09-11T16:32:00Z',
        sleepClient: async () => {},
        apiKey: 'test-key',
        serpFetchClient: async () => { serpCalls += 1; return jsonResponse({ error: 'unavailable' }, 503); }
      }),
      (error) => error?.code === 'OLX_SEARCH_SOURCE_UNAVAILABLE',
      'total SERP provider failure must still fail closed'
    );
    assert.equal(serpCalls, 3);
    assert.equal(await fs.readFile(feedPath, 'utf8'), originalFeed, 'total SERP failure must not mutate the feed');
    await assert.rejects(
      () => fs.access(notificationStatePath),
      (error) => error?.code === 'ENOENT',
      'total SERP failure must not create notification-ledger state'
    );
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

console.log('OLX Fresh bounded SERP recovery tests passed.');
