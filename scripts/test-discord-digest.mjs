import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  buildCexDigest, buildOlxDigest, buildVintedDigest, compileFeedback, compileWishlist, DISCORD_LIMIT, fitDiscord, isMagicCards, isPackagingOnly,
  platformKey, producerSearched, QUIET_WHEN_EMPTY, readFeedbackDecisions, sendDigest, sourceForWorkflow, wishlistMatch,
} from './discord-digest.mjs';

const started = '2026-12-02T09:30:00.000Z';
const after = '2026-12-02T09:31:00.000Z';
const before = '2026-12-02T09:00:00.000Z';

assert.equal(sourceForWorkflow('Vinted Retro Search'), 'vinted');
assert.equal(sourceForWorkflow('OLX Retro Search'), 'olx');
assert.equal(sourceForWorkflow('CeX Value Scout'), 'cex');
assert.equal(sourceForWorkflow('PR Checks'), null);

// Wishlist: conservative title/platform match.
assert.equal(platformKey('NDS'), platformKey('Nintendo DS'));
assert.equal(platformKey('Game Boy Advance'), 'gba');
const wishlist = compileWishlist([
  { title: 'The Legend of Zelda: Oracle of Seasons', platform: 'GBC', priority: 'Alta', ceilingEur: 40 },
  { title: 'Shadow Warriors', platform: 'NES', priority: 'Média', ceilingEur: null },
]);
assert.ok(wishlistMatch(wishlist, 'Zelda Oracle of Seasons GBC PAL', 'GBC'));
assert.equal(wishlistMatch(wishlist, 'Zelda Oracle of Ages', 'GBC'), null, 'every significant word must appear');
assert.equal(wishlistMatch(wishlist, 'Shadow Warriors', 'PS2'), null, 'platforms must agree when both are known');
assert.ok(wishlistMatch(wishlist, 'Shadow Warriors cartucho', null), 'unknown listing platform still matches by title');
console.log('Discord digest Wishlist match tests passed.');

// #40: no fixed preferences. Zelda, lots, consoles and ordinary games never reach Discord;
// a run without Wishlist, followed or very cheap items sends nothing.
assert.equal(QUIET_WHEN_EMPTY, true);
const v = (items, extra = {}) => buildVintedDigest({ delta: { meta: { generatedAt: after }, items: items.map((it, i) => ({ changeType: 'new', listingId: `f${i}`, url: `https://www.vinted.pt/items/f${i}`, ...it })) },
  priceDrops: null, runStartedAt: started, wishlist, ...extra });
{
  const quiet = v([
    { title: 'Zelda Ocarina of Time', platform: 'N64', price: 30 },
    { title: 'Lote 10 jogos PS2', platform: 'PS2', price: 30, isBundle: true },
    { title: 'Nintendo Wii', platform: 'Wii', price: 20, category: 'Wii cheap console lead' },
    { title: 'Sonic Colours', platform: 'Wii', price: 4.99 },
  ]);
  assert.equal(quiet, '', 'nothing from the Wishlist: no message');
  assert.equal(buildVintedDigest({ delta: { meta: { generatedAt: before }, items: [] }, runStartedAt: started }), null, 'stale output sends nothing');
}
{
  const digest = v([
    { title: 'Zelda Oracle of Seasons GBC', platform: 'GBC', price: 35 },
    { title: 'Zelda Oracle of Seasons caixa', platform: 'GBC', price: 60 },
    { title: 'Shadow Warriors NES', platform: 'NES', price: 25, url: 'https://www.vinted.pt/items/9-shadow-warriors-nes' },
    { title: 'Zelda Ocarina of Time', platform: 'N64', price: 30 },
  ]);
  const lines = digest.split('\n');
  assert.match(lines[0], /^🟣 \*\*Vinted\*\* · \d\d:\d\d — 2 da wishlist$/);
  assert.equal(lines.length, 3, 'one line per game, nothing else');
  assert.match(lines[1], /^🎯 \[Shadow Warriors NES\]\(<https:\/\/www\.vinted\.pt\/items\/9>\) \[NES\] — \*\*25 €\*\* · \[reportar\]/, 'cheapest first, the title is the link, no slug');
  assert.match(lines[2], /^🎯 \[Zelda Oracle of Seasons GBC\]\(<https:\/\/www\.vinted\.pt\/items\/f0>\) \[GBC\] — \*\*35 €\*\* \(teto 40 €\) · \[reportar\]\(<[^>]*reportar=vinted%3Af0>\)$/);
  assert.doesNotMatch(digest, /60 €|Ocarina|↳|sem destaque/, 'above the ceiling, non-Wishlist and evaluation lines are gone');
}
{
  const jap = v([{ title: 'Zelda Oracle of Seasons JAP', platform: 'GBC', price: 20 }, { title: 'Zelda Oracle of Seasons manual', platform: 'GBC', price: 5 }]);
  assert.equal(jap, '', 'JAP and packaging-only are still cut');
  const odd = v([{ title: 'Shadow [Warriors] (NES)', platform: 'Zelda', price: 10 }]);
  assert.match(odd, /🎯 \[Shadow Warriors NES\]\(<[^>]+>\) — \*\*10 €\*\*/, 'link text is sanitised and a non-platform tag is hidden');
}
console.log('Discord digest Wishlist-only tests passed.');

// Price drops only for the Wishlist (under the ceiling) or listings the owner follows.
{
  const priceDrops = { meta: { generatedAt: after }, items: [
    { id: 'd1', title: 'Zelda Oracle of Seasons', platform: 'GBC', previousPrice: 50, price: 38, url: 'https://www.vinted.pt/items/d1' },
    { id: 'd2', title: 'FIFA 08', platform: 'PS2', previousPrice: 5, price: 3, url: 'https://www.vinted.pt/items/d2' },
    { id: 'd3', title: 'Pokémon Ruby', platform: 'GBA', previousPrice: 40, price: 30, url: 'https://www.vinted.pt/items/d3' },
  ] };
  const feedback = compileFeedback({ 'vinted:d3': 'watch' });
  const digest = v([], { priceDrops, feedback });
  assert.match(digest, /🎯 📉 \[Zelda Oracle of Seasons\]\(<[^>]+>\) \[GBC\] — 50 € → \*\*38 €\*\* \(teto 40 €\)/);
  assert.match(digest, /👀 📉 \[Pokémon Ruby\]/);
  assert.doesNotMatch(digest, /FIFA/);
  assert.match(digest.split('\n')[0], /— 1 da wishlist · 1 a acompanhar$/);
}

// Owner decisions from the Collection's Ofertas page: ignored listings disappear, watched ones lead.
{
  const feedback = compileFeedback({ 'vinted:2': 'watch', 'vinted:1': 'ignored', 'cex:9': 'watch', 'olx:b': 'notInterested', 'bad key': 'watch' });
  assert.equal(feedback.size, 4, 'malformed keys are dropped');
  const decided = buildVintedDigest({ delta: { meta: { generatedAt: after }, items: [
    { changeType: 'new', listingId: '1', title: 'Shadow Warriors', price: 5, platform: 'NES', url: 'https://www.vinted.pt/items/1' },
    { changeType: 'new', listingId: '2', title: 'Watched one', price: 7, platform: 'GBA', url: 'https://www.vinted.pt/items/2' },
    { changeType: 'new', listingId: '3', title: 'Other', price: 9, platform: 'GBA', url: 'https://www.vinted.pt/items/3' },
  ] }, priceDrops: null, runStartedAt: started, wishlist, feedback });
  assert.doesNotMatch(decided, /Shadow Warriors|Other/, 'an ignored Wishlist hit is gone');
  assert.match(decided, /^🟣 \*\*Vinted\*\* · \d\d:\d\d — 1 a acompanhar\n👀 \[Watched one\]/);
  const olxDecided = buildOlxDigest({ candidates: { meta: { generatedAt: after }, items: [
    { id: 'a', title: 'Shadow Warriors', price: 20, platform: 'NES', priority: 0, verdict: 'REVIEW', fetchedAt: after, url: 'https://www.olx.pt/a' },
    { id: 'b', title: 'Shadow Warriors NES', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: after, url: 'https://www.olx.pt/b' },
    { id: 'c', title: 'Shadow Warriors', price: 20, platform: 'NES', priority: 100, verdict: 'REJECT: bootleg', fetchedAt: after, url: 'https://www.olx.pt/c' },
    { id: 'd', title: 'Shadow Warriors', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: before, url: 'https://www.olx.pt/d' },
  ] }, priceDrops: null, runStartedAt: started, wishlist, feedback });
  assert.match(olxDecided, /^🟢 \*\*OLX\*\* · \d\d:\d\d — 1 da wishlist\n🎯 \[Shadow Warriors\]\(<https:\/\/www\.olx\.pt\/a>\)/);
  assert.equal(olxDecided.split('\n').length, 2, 'not-interested, rejected and carried-over listings are not shown');
}

const okResponse = (body) => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
const token = 'x'.repeat(40);
assert.equal((await readFeedbackDecisions({ token, fetchImpl: async () => okResponse({ status: 'ok', schemaVersion: 1, revision: 3, decisions: { 'vinted:1': 'watch' } }) })).feedback.get('vinted:1'), 'watch');
assert.equal((await readFeedbackDecisions({ token: 'short', fetchImpl: async () => { throw new Error('no call'); } })).reason, 'not-configured');
assert.equal((await readFeedbackDecisions({ token, fetchImpl: async () => ({ ok: false }) })).status, 'unavailable');
assert.equal((await readFeedbackDecisions({ token, fetchImpl: async () => okResponse({ status: 'ok', schemaVersion: 2, decisions: {} }) })).status, 'invalid');
console.log('Discord digest owner-decision tests passed.');

// CeX: Wishlist arrivals under the ceiling, its sell-outs, followed boxes and BUY-verdict alerts only.
{
  const catalog = { games: [{ boxId: 'S1', sellPrice: 35, cashPrice: 15, exchangePrice: 20, stores: ['Lisboa Colombo'], online: false }] };
  const events = { meta: { generatedAt: after, status: 'ok', bootstrap: false }, dealAlerts: [
    { boxId: 'B1', boxName: 'Castlevania Legends', platform: 'Game Boy', verdict: 'BUY', sellPrice: 20, discountPct: 62, cexUrl: 'https://pt.webuy.com/b1' },
    { boxId: 'W1', boxName: 'FIFA 08', platform: 'PS2', verdict: 'WATCH', sellPrice: 1, cexUrl: 'https://pt.webuy.com/w1' },
  ], events: [
    { type: 'RESTOCK', boxId: 'S1', boxName: 'Zelda Oracle of Seasons', platform: 'GBC', cexUrl: 'https://pt.webuy.com/s1' },
    { type: 'NEW_ONLINE', boxId: 'S2', boxName: 'Zelda Oracle of Seasons Caixa', platform: 'GBC', currentPrice: 55, cexUrl: 'https://pt.webuy.com/s2' },
    { type: 'OUT_OF_STOCK', boxId: 'N1', boxName: 'Shadow Warriors', platform: 'NES', currentPrice: 30, cexUrl: 'https://pt.webuy.com/n1' },
    { type: 'NEW_ONLINE', boxId: 'Z1', boxName: 'Legend of Zelda Minish Cap', platform: 'GBA', cexUrl: 'https://pt.webuy.com/z1' },
    { type: 'CASH_PRICE_INCREASE', boxId: 'S1', boxName: 'Zelda Oracle of Seasons', platform: 'GBC', cexUrl: 'https://pt.webuy.com/s1' },
    { type: 'SELL_PRICE_DROP', boxId: '9', boxName: 'Watched box', platform: 'PS2', previousPrice: 30, currentPrice: 20, cexUrl: 'https://pt.webuy.com/9' },
  ] };
  const feedback = compileFeedback({ 'cex:9': 'watch' });
  const cex = buildCexDigest({ events, catalog, runStartedAt: started, wishlist, feedback });
  const lines = cex.split('\n');
  assert.match(lines[0], /^🔴 \*\*CeX\*\* · \d\d:\d\d — 2 da wishlist · 1 a acompanhar · 1 muito barato$/);
  assert.match(cex, /👀 Desceu: \[Watched box\]\(<https:\/\/pt\.webuy\.com\/9>\) \[PS2\] — 30 € → \*\*20 €\*\*/);
  assert.match(cex, /🎯 Voltou ao stock: \[Zelda Oracle of Seasons\]\(<[^>]+>\) \[GBC\] — \*\*35 €\*\* \(teto 40 €\) · Lisboa Colombo · \[reportar\]\(<[^>]*reportar=cex%3AS1>\)/);
  assert.match(cex, /🎯 💨 Esgotou: \[Shadow Warriors\]\(<[^>]+>\) \[NES\] — era 30 €/);
  assert.match(cex, /🔥 \[Castlevania Legends\]\(<[^>]+>\) \[Game Boy\] — \*\*20 €\*\* \(−62%\)/);
  assert.doesNotMatch(cex, /Minish|FIFA|Caixa|dinheiro|Paga mais|Resto|Sem destaque/, 'no Zelda priority, WATCH alerts, over-ceiling, trade-in or count lines');
  assert.equal(lines.length, 5);
  assert.equal(buildCexDigest({ events: { ...events, dealAlerts: [] }, runStartedAt: started }), '', 'nothing relevant: no message');
  assert.equal(buildCexDigest({ events: { ...events, meta: { ...events.meta, bootstrap: true } }, runStartedAt: started }), null);
  assert.equal(buildCexDigest({ events: { ...events, meta: { ...events.meta, generatedAt: before } }, runStartedAt: started }), null);
}
console.log('Discord digest CeX tests passed.');

// Discord limits and transport: one attempt, no mentions, suppressed embeds, webhook must be Discord.
const long = Array.from({ length: 200 }, (_, i) => `line ${i} ${'x'.repeat(30)}`).join('\n');
assert.ok(fitDiscord(long).length <= DISCORD_LIMIT);
let calls = 0, sent;
const status = await sendDigest({ webhookUrl: 'https://discord.com/api/webhooks/1/abc', content: 'hello', fetcher: async (url, init) => { calls += 1; sent = { url, body: JSON.parse(init.body) }; return { status: 200 }; } });
assert.equal(status, 200);
assert.equal(calls, 1);
assert.deepEqual(sent.body.allowed_mentions, { parse: [] });
assert.equal(sent.body.flags, 4);
await assert.rejects(() => sendDigest({ webhookUrl: 'https://evil.example/hook', content: 'x', fetcher: async () => ({ status: 200 }) }));
{
  const { splitDiscord, MAX_MESSAGES } = await import('./discord-digest.mjs');
  const section = (n) => `**Secção ${n}**\n` + Array.from({ length: 12 }, (_, i) => `linha ${n}.${i} ${'x'.repeat(60)}`).join('\n');
  const text = Array.from({ length: 6 }, (_, n) => section(n)).join('\n\n');
  const parts = splitDiscord(text);
  assert.ok(parts.length > 1 && parts.length <= MAX_MESSAGES);
  assert.ok(parts.every((part) => part.length <= DISCORD_LIMIT));
  let stopped = 0;
  await sendDigest({ webhookUrl: 'https://discord.com/api/webhooks/1/abc', content: text, fetcher: async () => { stopped += 1; return { status: 500 }; } });
  assert.equal(stopped, 1, 'no further messages after a failure');
}
console.log('Discord digest transport tests passed.');

// #72: OLX runs 52540498364 (searched) and 52540813023 (skipped) of 29/12 sent the same digest twice.
{
  const run = (jobs, status = 200) => ({ repository: 'o/r', runId: '1', token: 't', fetcher: async () => ({ status, json: async () => ({ jobs }) }) });
  assert.equal(await producerSearched(run([{ name: 'gate', conclusion: 'success' }, { name: 'search', conclusion: 'success' }])), true);
  assert.equal(await producerSearched(run([{ name: 'gate', conclusion: 'success' }, { name: 'search', conclusion: 'skipped' }])), false);
  assert.equal(await producerSearched(run([{ name: 'scout', conclusion: 'success' }])), true, 'CeX has a single job');
  assert.equal(await producerSearched(run(null, 403)), true, 'an API refusal never silences a digest');
  assert.equal(await producerSearched({ ...run([]), fetcher: async () => { throw new Error('offline'); } }), true);
  assert.equal(await producerSearched({}), true, 'without credentials it behaves as before');
}
console.log('Discord digest producer-run tests passed.');

const workflow = await fs.readFile(new URL('../.github/workflows/discord-digest.yml', import.meta.url), 'utf8');
for (const name of ['Vinted Retro Search', 'OLX Retro Search', 'CeX Value Scout']) assert.match(workflow, new RegExp(`- ${name}`));
assert.match(workflow, /contents: read/);
assert.match(workflow, /actions: read/, 'needed to see whether the producer run searched');
assert.match(workflow, /PRODUCER_RUN_ID: \$\{\{ github\.event\.workflow_run\.id \}\}/);
assert.match(workflow, /WORKFLOW_NAME: \$\{\{ github\.event\.workflow\.name \}\}/, 'the run title (run-name) is not the workflow name; OLX digests were silently skipped');
assert.doesNotMatch(workflow, /git push|contents: write/);
assert.match(workflow, /sparse-checkout: \|[\s\S]*vendor/, 'the digest imports the vendored target reader');
assert.match(workflow, /RETRO_HUB_TARGETS_READ_TOKEN: \$\{\{ secrets\.RETRO_HUB_TARGETS_READ_TOKEN \}\}/);
const digestSource = await fs.readFile(new URL('./discord-digest.mjs', import.meta.url), 'utf8');
assert.doesNotMatch(digestSource, /writeFile|appendFile/, 'the Wishlist is never written to disk');
console.log('Discord digest workflow tests passed.');

// The CLI must run end to end without credentials.
const { spawnSync } = await import('node:child_process');
const cli = spawnSync(process.execPath, [new URL('./discord-digest.mjs', import.meta.url).pathname, 'run', 'PR Checks', started], { env: { ...process.env, DIGEST_DRY_RUN: 'true', RETRO_HUB_TARGETS_READ_TOKEN: '' }, encoding: 'utf8' });
assert.equal(cli.status, 0, cli.stderr);
const cli2 = spawnSync(process.execPath, [new URL('./discord-digest.mjs', import.meta.url).pathname, 'run', 'CeX Value Scout', '2099-01-01T00:00:00Z'], { env: { ...process.env, DIGEST_DRY_RUN: 'true', RETRO_HUB_TARGETS_READ_TOKEN: '' }, encoding: 'utf8' });
assert.equal(cli2.status, 0, cli2.stderr);
assert.match(cli2.stdout, /nothing sent/);
console.log('Discord digest CLI tests passed.');

// #61: Wishlist games whose title does not name the console.
{
  const { compileWishlist: compile, consoleKey } = await import('./discord-digest.mjs');
  assert.equal(consoleKey('Sony PlayStation 2'), 'ps2');
  const games = compile([
    { title: 'The Legend of Zelda: Oracle of Ages', platform: 'Game Boy Color', priority: 'Alta', ceilingEur: null },
    { title: 'Max Payne', platform: 'PS2', priority: 'Alta', ceilingEur: null },
    { title: 'Max Payne', platform: 'GBA', priority: 'Alta', ceilingEur: null },
    { title: 'Def Jam: Fight for NY', platform: 'GameCube', priority: 'Alta', ceilingEur: 40 },
  ]);
  const cex = (target) => ({ gbc: 60, ps2: 10, gba: 12 })[target.platform] ?? null;
  const vinted = (rows, extra = {}) => buildVintedDigest({
    delta: { meta: { generatedAt: after }, items: extra.delta ?? [] },
    raw: { meta: { generatedAt: extra.rawAt ?? after }, items: rows.map((row, i) => ({ id: `r${i}`, currency: 'EUR', url: `https://www.vinted.pt/items/r${i}`, ...row })) },
    priceDrops: null, runStartedAt: started, wishlist: games, reference: cex, feedback: extra.feedback });
  const one = (title, searchMatches, price = '9.00', extra) => vinted([{ title, price, searchMatches }], extra);

  const oracle = one('Zelda Oracle of Ages', ['Game Boy'], '50.00');
  assert.equal(oracle.split('\n')[1], '🎯 [Zelda Oracle of Ages](<https://www.vinted.pt/items/r0>) — **50 €** (CeX 60 €) · Game Boy Color por confirmar');
  assert.match(oracle, /— 1 da wishlist$/m);
  assert.equal(one('Zelda Oracle of Ages', ['Game Boy'], '61.00'), '', 'above the CeX price');
  assert.equal(one('Def Jam Fight For NY', ['GameCube'], '45.00'), '', "above the owner's ceiling");
  assert.equal(one('Zelda Oracle of Ages', ['PS1', 'Switch']), '', 'only searches for other consoles found it');
  assert.equal(one('Max Payne PS4', ['PS2']), '', 'the title names another console');
  assert.equal(one('Max Payne 2', ['PS2']), '', 'a sequel is another game');
  assert.equal(one('Max Payne II', ['PS2']), '');
  assert.match(one('Max Payne estado 9/10', ['PS2']), /PS2 por confirmar/);
  assert.match(one('Max Payne', ['GBA']), /CeX 12 €\) · GBA por confirmar/, 'the same title on two consoles: the searched one');
  for (const title of ['Zelda Oracle of Ages japonês', 'Zelda Oracle of Ages repro', 'Guide Zelda Oracle of Ages', 'Procuro Zelda Oracle of Ages', 'Porta-chaves Zelda Oracle of Ages', 'Manette Zelda Oracle of Ages']) {
    assert.equal(one(title, ['Game Boy']), '', title);
  }
  assert.equal(one('Max Payne', ['PS2'], '9.00', { rawAt: before }), '', 'an older run is never repeated');
  assert.equal(one('Max Payne', ['PS2'], '9.00', { feedback: compileFeedback({ 'vinted:r0': 'ignored' }) }), '');
  const both = vinted([{ title: 'Max Payne', price: '5.00', searchMatches: ['PS2'] }, { title: 'Max Payne PS2', price: '9.00', searchMatches: ['PS2'] }],
    { delta: [{ changeType: 'new', listingId: 'r1', title: 'Max Payne PS2', platform: 'PS2', price: 9, url: 'https://www.vinted.pt/items/r1' }] }).split('\n');
  assert.equal(both.length, 3, 'a published listing is not repeated');
  assert.match(both[1], /\[PS2\]/, 'certain ones first');

  const olx = ({ items = [], entries = [], timings = {}, seenIds = {} }) => buildOlxDigest({
    candidates: { meta: { generatedAt: after }, items }, queue: { entries: Object.fromEntries(entries.map((entry) => [entry.id, entry])), timings }, seen: { ids: seenIds },
    priceDrops: null, runStartedAt: started, wishlist: games, reference: cex });
  const card = { id: 'IDa', url: 'https://www.olx.pt/d/anuncio/a-IDa.html', title: 'Zelda Oracle of Ages', price: 50, currency: 'EUR', firstDiscoveredAt: after, searchMatches: [{ label: 'GBC', query: 'jogos game boy color' }] };
  const line = '🎯 [Zelda Oracle of Ages](<https://www.olx.pt/d/anuncio/a-IDa.html>) — **50 €** (CeX 60 €) · Game Boy Color por confirmar';
  assert.equal(olx({ entries: [card] }).split('\n')[1], line);
  assert.equal(olx({ entries: [{ ...card, firstDiscoveredAt: before }] }), '', 'already waiting in an earlier run');
  assert.equal(olx({ entries: [card], timings: { IDa: { firstDirectObservedAt: before } } }), '', 'met before, back in the queue');
  assert.equal(olx({ entries: [card], seenIds: { IDa: { firstSeenAt: before } } }), '');
  const opened = { ...card, platform: 'Unconfirmed', fetchedAt: after, rejectReasons: ['Supported platform not confirmed from listing content'], verdict: 'REJECT: Supported platform not confirmed from listing content' };
  // #63: a card still waiting to be opened, with the console in the title.
  const titled = { ...card, title: 'Zelda Oracle of Ages Game Boy Color' };
  assert.match(olx({ entries: [titled] }), /\[Game Boy Color\] — \*\*50 €\*\* \(CeX 60 €\)$/m);
  assert.equal(olx({ entries: [{ ...titled, title: 'Zelda Oracle of Ages Switch' }] }), '');
  assert.equal(olx({ entries: [{ ...titled, title: 'Zelda Oracle of Ages Game Boy Color apenas caixa' }] }), '');
  assert.equal(olx({ entries: [{ ...titled, price: 61 }] }), '');
  assert.equal(olx({ entries: [{ ...titled, firstDiscoveredAt: before }] }), '', 'shown once');
  // Opened again every few hours: one 🎯 only, and 👀 as before.
  const known = { id: 'IDb', url: 'https://www.olx.pt/d/anuncio/b-IDb.html', title: 'Max Payne PS2', platform: 'PS2', price: 9, fetchedAt: after, verdict: 'REVIEW' };
  assert.match(olx({ items: [known], seenIds: { IDb: { firstSeenAt: after } } }), /Max Payne PS2/);
  assert.equal(olx({ items: [known], seenIds: { IDb: { firstSeenAt: before } } }), '', 'opened again');
  assert.equal(olx({ items: [known], seenIds: { IDb: { firstSeenAt: after } }, timings: { IDb: { firstDirectObservedAt: before, detailSelectedAt: after } } }), '', 'its card was compared when it was found');
  assert.match(buildOlxDigest({ candidates: { meta: { generatedAt: after }, items: [known] }, queue: { entries: {} }, seen: { ids: { IDb: { firstSeenAt: before } } }, priceDrops: null, runStartedAt: started, wishlist: games, reference: cex, feedback: compileFeedback({ 'olx:IDb': 'watch' }) }), /👀 \[Max Payne PS2\]/);
  assert.match(olx({ items: [{ ...opened, description: 'Cartucho para Game Boy Color' }], timings: { IDa: { firstDirectObservedAt: after } } }), /\[Game Boy Color\] — \*\*50 €\*\* \(CeX 60 €\)$/m, 'the description names the console');
  assert.equal(olx({ items: [{ ...opened, description: 'Para Nintendo Switch' }], timings: { IDa: { firstDirectObservedAt: after } } }), '', 'the description names another console');
  assert.equal(olx({ items: [opened], timings: { IDa: { firstDirectObservedAt: before } } }), '', 'opened again every few hours, shown once');
  assert.equal(olx({ items: [opened] }), '', 'no first date: not called new');
  assert.equal(olx({ items: [{ ...opened, rejectReasons: [...opened.rejectReasons, 'Possible reproduction/bootleg'] }], entries: [card], timings: { IDa: { firstDirectObservedAt: after } } }), '', 'rejected for another reason');
}
console.log('Discord digest Wishlist without console tests passed.');

// Magic: The Gathering lots never reach the digest (owner request 02/12).
assert.equal(isMagicCards({ title: 'Lote 200 cartas Magic' }), true);
assert.equal(isMagicCards({ title: 'MTG bulk commons' }), true);
assert.equal(isMagicCards({ title: 'Magic: The Gathering - Coleção' }), true);
assert.equal(isMagicCards({ title: 'qualquer', platform: 'Magic Bulk' }), true);
assert.equal(isMagicCards({ title: 'Disney Magical Quest SNES' }), false);
assert.equal(isMagicCards({ title: 'Magic Pengel PS2' }), false);
{
  const { isJapanese, isPackagingOnly } = await import('./discord-digest.mjs');
  assert.equal(isJapanese('JP pack 2 zelda ocarina majora - Nintendo 64'), true);
  assert.equal(isJapanese('Pokemon Jaune PAL'), false);
  assert.equal(isPackagingOnly('NES The Legend of Zelda handleiding'), true);
  assert.equal(isPackagingOnly('Pokemon Red met handleiding'), false);
}
console.log('Discord digest cut tests passed.');

{
  const { reportUrl } = await import('./discord-digest.mjs');
  assert.equal(reportUrl('vinted', '123'), 'https://retro-collection-psi.vercel.app/opportunities?reportar=vinted%3A123');
  assert.equal(reportUrl('cex', 'PS1|X 1'), null, 'no link for a malformed key');
}
console.log('Discord digest report-link tests passed.');

{
  const { compileWishlist: compile, isOtherNumber } = await import('./discord-digest.mjs');
  const finds = (wanted, title, platform = null) => wishlistMatch(compile([].concat(wanted).map((name) => ({ title: name, platform: 'PlayStation' }))), title, platform)?.title ?? null;
  assert.equal(finds('Dino Crisis', 'Dino Crisis 2 PS1 completo', 'PS1'), null, 'the sequel is another game');
  assert.equal(finds('Final Fantasy', 'Final Fantasy VIII PS1'), null, 'roman numbers too');
  assert.equal(finds('Dino Crisis', 'Dino Crisis PS1 completo', 'PS1'), 'Dino Crisis');
  assert.equal(finds('Dino Crisis 2', 'Dino Crisis 2 PS1', 'PS1'), 'Dino Crisis 2');
  assert.equal(finds(['Dino Crisis', 'Dino Crisis 2'], 'Dino Crisis 2 PS1'), 'Dino Crisis 2', 'when both are wanted, the right one is named');
  assert.equal(finds('Dino Crisis', 'Lote Dino Crisis 2 + Dino Crisis PS1'), 'Dino Crisis', 'a lot with both still counts');
  assert.equal(finds('Final Fantasy Tactics', 'Final Fantasy Tactics 2 discos'), 'Final Fantasy Tactics', 'a number that counts discs is not a sequel');
  assert.equal(finds('Dino Crisis', 'Dino Crisis PlayStation 2'), 'Dino Crisis', 'the number of the console is not a sequel');
  assert.equal(isOtherNumber('The Getaway', 'Getaway 2 PS2'), true, 'listings leave the article out');
}
// Same words, other thing (#78).
{
  const match = (wanted, title, platform = 'PS1') => Boolean(wishlistMatch(compileWishlist([{ title: wanted, platform }]), title, null));
  assert.equal(match('Tombi!', 'Metal slug X PS1 ITA ( no tombi, no suikoden,no hogs of war)'), false, 'named only to say it is not there');
  assert.ok(match('Tombi!', 'Tombi PS1 sem caixa'));
  assert.ok(match('No More Heroes', 'No More Heroes Wii', 'Wii'));
  assert.equal(match('Mega Man V', 'Mega Man – Game Boy', 'Game Boy'), false);
  assert.ok(match('Mega Man V', 'Mega Man V Game Boy', 'Game Boy'));
  assert.equal(match('Mega Man', 'Mega Man V Game Boy', 'Game Boy'), false);
  assert.equal(match('F-Zero', 'Project Zero', 'SNES'), false);
  assert.equal(match('Gran Turismo 2', 'gran turismo - air land battle - super robot wars - ddr 2'), false, 'the number belongs to another game');
  assert.ok(match('Gran Turismo 2', 'Gran Turismo 2 PS1'));
  assert.equal(match('Syphon Filter', 'Syphon Filter PS1 Ntsc-U'), false);
  assert.ok(match('Syphon Filter', 'Syphon Filter PS1 PAL (não NTSC)'));
  assert.equal(match('Paper Mario', 'Mario Story / Paper Mario – Nintendo 64', 'N64'), false);
  assert.equal(match('The Legend of Zelda', 'Game & Watch The Légende Of Zelda', 'NES'), false);
  assert.ok(match('Game & Watch Gallery', 'Game & Watch Gallery Game Boy', 'Game Boy'));
  assert.equal(match('Tombi!', 'Tomba tombi limited run games ps1'), false);
  for (const title of ['Libretto castlevania', 'Inserto originale Gran Turismo 2 PS1 PAL', 'Folheto jogo Ps2 Onimusha 3', 'Jaquette Grand Theft Auto PS1']) assert.ok(isPackagingOnly(title), title);
  for (const title of ['Libretto e gioco Castlevania NES', 'Jaquette + jeu PS1', 'Notice et jeu Zelda', 'Insert Coin PS2 completo']) assert.ok(!isPackagingOnly(title), title);
}

console.log('Discord digest other-sequel tests passed.');

// #80: the page of a very cheap Vinted listing is read before the alert.
{
  const { compileWishlist: compile, buildVintedDigest: build, readCheapPages } = await import('./discord-digest.mjs');
  const games = compile([
    { title: 'Metroid Fusion', platform: 'GBA', priority: 'Alta', ceilingEur: null },
    { title: 'Max Payne', platform: 'PS2', priority: 'Alta', ceilingEur: null },
  ]);
  const input = {
    delta: { meta: { generatedAt: after }, items: [
      { changeType: 'new', listingId: 'm1', title: 'Metroid Fusion GBA', platform: 'GBA', price: 20, url: 'https://www.vinted.pt/items/m1' },
      { changeType: 'new', listingId: 'm2', title: 'Metroid Fusion GBA', platform: 'GBA', price: 45, url: 'https://www.vinted.pt/items/m2' },
      { changeType: 'new', listingId: 'p1', title: 'Max Payne PS2', platform: 'PS2', price: 3, url: 'https://www.vinted.pt/items/p1' }] },
    raw: { meta: { generatedAt: after }, items: [{ id: 'r1', title: 'Metroid Fusion', price: '10.00', currency: 'EUR', searchMatches: ['GBA'], url: 'https://www.vinted.pt/items/r1' }] },
    priceDrops: null, runStartedAt: started, wishlist: games, reference: (target) => (target.platform === 'gba' ? 60 : 10) };
  const cheap = [];
  const before80 = build({ ...input, onCheap: (row) => cheap.push(row) });
  assert.deepEqual(cheap.map((row) => row.item.id).sort(), ['m1', 'p1', 'r1'], 'only at half the CeX price or less, console named or not');
  assert.equal(build(input), before80, 'collecting them changes nothing');
  const withPages = (pages) => build({ ...input, pages: new Map(Object.entries(pages)) });
  const line = (text, id) => text.split('\n').find((row) => row.includes(`/items/${id}>`));

  for (const description of ['Repro, funciona bem', 'Versão japonesa', 'Jogo para Nintendo DS']) {
    assert.equal(line(withPages({ m1: { title: 'Metroid Fusion', description } }), 'm1'), undefined, description);
  }
  assert.equal(line(withPages({ r1: { title: 'Metroid Fusion', description: 'reprodução' } }), 'r1'), undefined, 'also when the title names no console');
  assert.match(line(withPages({ m1: { title: 'Metroid Fusion GBA', description: 'Como novo' } }), 'm1'), /⚠️ não diz ser original/);
  assert.match(line(withPages({ m1: { title: 'Metroid Fusion GBA', description: 'Não sei se é repro' } }), 'm1'), /⚠️ (?:pode ser reprodução|não diz ser original)/);
  assert.doesNotMatch(line(withPages({ m1: { title: 'Metroid Fusion GBA', description: 'Cartucho original' } }), 'm1'), /⚠️/);
  assert.doesNotMatch(line(withPages({ p1: { title: 'Max Payne PS2', description: 'Como novo' } }), 'p1'), /⚠️/, 'discs are not copied this way');
  assert.match(line(withPages({ r1: { title: 'Metroid Fusion', description: 'Original, Game Boy Advance' } }), 'r1'), /\[[^\]]*(?:GBA|Game Boy Advance)[^\]]*\] —/, 'the page can confirm the console');
  assert.equal(line(withPages({}), 'm1'), line(before80, 'm1'), 'an unread page keeps the alert');

  const provider = (fetch, state = {}) => ({ state, createProvider: ({ budget }) => { state.budget = budget; return { fetch: async ({ url }) => { (state.urls ??= []).push(url.split('/').pop()); return fetch(url); }, close: async () => { state.closed = true; } }; } });
  const fail = (status) => () => { throw Object.assign(new Error('https://secret'), { status }); };
  const ok = provider(async () => ({ title: 'x', description: '' }));
  assert.equal((await readCheapPages([...cheap, cheap[0]], { ...ok, budget: 2 })).meta.read, 2);
  assert.deepEqual(ok.state.urls, ['r1', 'p1'], 'cheapest against CeX first, each once, within the budget');
  assert.equal(ok.state.closed, true);
  const gone = provider(fail(404));
  await readCheapPages(cheap, gone);
  assert.equal(gone.state.urls.length, 3, 'a removed listing does not stop the others');
  const blocked = provider(fail(403));
  assert.equal((await readCheapPages(cheap, blocked)).pages.size, 0);
  assert.equal(blocked.state.urls.length, 1, 'a block stops at once');
  const stuck = provider(() => new Promise(() => {}));
  assert.equal((await readCheapPages(cheap, { ...stuck, deadlineMs: 20 })).pages.size, 0, 'a stuck browser never holds the digest');

  assert.match(workflow, /runs-on: \$\{\{ github\.event\.workflow\.name == 'Vinted Retro Search' && 'windows-latest' \|\| 'ubuntu-latest' \}\}/);
  assert.match(workflow, /continue-on-error: true\s+run: npm install[^\n]*playwright-core@/, 'no browser still sends the digest');
}
console.log('Discord digest page-check tests passed.');
