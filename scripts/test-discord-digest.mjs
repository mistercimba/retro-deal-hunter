import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  buildCexDigest, buildOlxDigest, buildVintedDigest, DISCORD_LIMIT, fitDiscord, isMagicCards, sendDigest, sourceForWorkflow,
} from './discord-digest.mjs';

const started = '2026-12-02T09:30:00.000Z';
const after = '2026-12-02T09:31:00.000Z';
const before = '2026-12-02T09:00:00.000Z';

assert.equal(sourceForWorkflow('Vinted Retro Search'), 'vinted');
assert.equal(sourceForWorkflow('OLX Retro Search'), 'olx');
assert.equal(sourceForWorkflow('CeX Value Scout'), 'cex');
assert.equal(sourceForWorkflow('PR Checks'), null);

// Vinted: only fresh output; new items ranked by priority; new deals only when the shortlist has deltas.
const delta = { meta: { generatedAt: after }, items: [
  { changeType: 'new', title: 'Low', price: 5, platform: 'PS1', priority: 10, url: 'https://www.vinted.pt/items/1' },
  { changeType: 'new', title: 'High', price: 12.5, platform: 'GBA', priority: 90, url: 'https://www.vinted.pt/items/2' },
] };
const shortlist = { meta: { generatedAt: after }, items: [
  { source: 'vinted', class: '🔥 Strong Deal', title: 'Zelda', askPrice: 30, conservativeReferenceEur: 90, url: 'https://www.vinted.pt/items/3', notification: { deltas: ['new'] } },
  { source: 'vinted', class: '🔥 Strong Deal', title: 'Old deal', askPrice: 10, conservativeReferenceEur: 50, url: 'https://www.vinted.pt/items/4', notification: { deltas: [] } },
  { source: 'olx', class: '🔥 Strong Deal', title: 'OLX deal', askPrice: 10, conservativeReferenceEur: 50, url: 'https://www.olx.pt/x', notification: { deltas: ['new'] } },
] };
const vinted = buildVintedDigest({ delta, shortlist, priceDrops: null, runStartedAt: started });
assert.match(vinted, /^🟣 \*\*Vinted\*\* · \d\d:\d\d — 2 novos · 1 em destaque/);
assert.match(vinted, /Zelda — \*\*30 €\*\* \(ref\. 90 €\)/);
assert.match(vinted, /\+2 sem destaque \(jogos soltos comuns\) · ver tudo em Ofertas/, 'ordinary loose games are only counted');
assert.doesNotMatch(vinted, /High|Low/);
assert.doesNotMatch(vinted, /Old deal|OLX deal/, 'no re-posted or cross-source deals');
assert.match(vinted, /<https:\/\/www\.vinted\.pt\/items\/3>/, 'links are wrapped to suppress previews');
assert.equal(buildVintedDigest({ delta: { ...delta, meta: { generatedAt: before } }, shortlist, runStartedAt: started }), null, 'stale output sends nothing');

// OLX: detailed in this run and not rejected.
const olx = buildOlxDigest({ candidates: { meta: { generatedAt: after }, items: [
  { title: 'Fresh review', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: after, url: 'https://www.olx.pt/a' },
  { title: 'Rejected', price: 20, platform: 'NES', priority: 100, verdict: 'REJECT: bootleg', fetchedAt: after, url: 'https://www.olx.pt/b' },
  { title: 'Carried', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: before, url: 'https://www.olx.pt/c' },
] }, shortlist, priceDrops: null, runStartedAt: started });
assert.match(olx, /— 1 novos · 1 em destaque/);
assert.match(olx, /\+1 sem destaque/);
assert.match(olx, /OLX deal/);
assert.doesNotMatch(olx, /Rejected|Carried/);

// CeX: grouped counts, price movement, nothing on bootstrap or stale output.
const events = { meta: { generatedAt: after, status: 'ok', bootstrap: false }, dealAlerts: [], events: [
  { type: 'OUT_OF_STOCK', boxName: 'Sold game', platform: 'PS2', cexUrl: 'https://pt.webuy.com/1' },
  { type: 'SELL_PRICE_DROP', boxName: 'Cheaper game', platform: 'Switch', previousPrice: 18, currentPrice: 12, cexUrl: 'https://pt.webuy.com/2' },
] };
const cex = buildCexDigest({ events, runStartedAt: started });
assert.match(cex, /2 mudanças no catálogo, nada em destaque ✅/);
assert.match(cex, /Sem destaque: 📉 Desceu 1 · 💨 Esgotou 1/);
assert.doesNotMatch(cex, /Vendido|Cheaper game/, 'OUT is never called sold; games outside the Wishlist are only counted');
assert.equal(buildCexDigest({ events: { ...events, meta: { ...events.meta, bootstrap: true } }, runStartedAt: started }), null);
assert.equal(buildCexDigest({ events: { ...events, meta: { ...events.meta, generatedAt: before } }, runStartedAt: started }), null);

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

const workflow = await fs.readFile(new URL('../.github/workflows/discord-digest.yml', import.meta.url), 'utf8');
for (const name of ['Vinted Retro Search', 'OLX Retro Search', 'CeX Value Scout']) assert.match(workflow, new RegExp(`- ${name}`));
assert.match(workflow, /contents: read/);
assert.match(workflow, /WORKFLOW_NAME: \$\{\{ github\.event\.workflow\.name \}\}/, 'the run title (run-name) is not the workflow name; OLX digests were silently skipped');
assert.doesNotMatch(workflow, /git push|contents: write/);

console.log('Discord digest tests passed.');

// Wishlist: conservative title/platform match, marked and listed first, never mixed across platforms.
const { compileWishlist, wishlistMatch, platformKey } = await import('./discord-digest.mjs');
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
const wishDigest = buildVintedDigest({ delta: { meta: { generatedAt: after }, items: [
  { changeType: 'new', title: 'Shadow Warriors NES', price: 25, platform: 'NES', priority: 1, url: 'https://www.vinted.pt/items/9' },
  ...delta.items,
] }, shortlist: null, priceDrops: null, runStartedAt: started, wishlist });
assert.ok(wishDigest.indexOf('⚪ Sem avaliação ainda') >= 0 && wishDigest.indexOf('⚪ Sem avaliação ainda') < wishDigest.indexOf('sem destaque'), 'a Wishlist hit without a stored valuation is listed as unrated, before the count');
assert.match(wishDigest, /🎯 \[NES\] Shadow Warriors NES — \*\*25 €\*\*/);
assert.equal((wishDigest.match(/Shadow Warriors NES/g) ?? []).length, 1, 'a Wishlist hit is not repeated in the general list');
const cexWish = buildCexDigest({ events: { ...events, events: [...events.events,
  { type: 'RESTOCK', boxName: 'Shadow Warriors', platform: 'NES', currentPrice: 30, cexUrl: 'https://pt.webuy.com/9' }] }, runStartedAt: started, wishlist });
assert.match(cexWish, /🎯 🔁 Voltou ao stock: Shadow Warriors \[NES\] \*\*30 €\*\*/);
console.log('Discord digest Wishlist tests passed.');
assert.match(workflow, /sparse-checkout: \|[\s\S]*vendor/, 'the digest imports the vendored target reader');
assert.match(workflow, /RETRO_HUB_TARGETS_READ_TOKEN: \$\{\{ secrets\.RETRO_HUB_TARGETS_READ_TOKEN \}\}/);
const digestSource = await fs.readFile(new URL('./discord-digest.mjs', import.meta.url), 'utf8');
assert.doesNotMatch(digestSource, /writeFile|appendFile/, 'the Wishlist is never written to disk');
console.log('Discord digest workflow tests passed.');

// Owner decisions from the Collection's Ofertas page: ignored listings disappear, watched ones lead.
const { compileFeedback, readFeedbackDecisions } = await import('./discord-digest.mjs');
const feedback = compileFeedback({ 'vinted:2': 'watch', 'vinted:1': 'ignored', 'cex:9': 'watch', 'olx:b': 'notInterested', 'bad key': 'watch' });
assert.equal(feedback.size, 4, 'malformed keys are dropped');
const decided = buildVintedDigest({ delta: { meta: { generatedAt: after }, items: [
  { changeType: 'new', listingId: '1', title: 'Ignored one', price: 5, platform: 'PS1', priority: 99, url: 'https://www.vinted.pt/items/1' },
  { changeType: 'new', listingId: '2', title: 'Watched one', price: 7, platform: 'GBA', priority: 1, url: 'https://www.vinted.pt/items/2' },
  { changeType: 'new', listingId: '3', title: 'Other', price: 9, platform: 'GBA', priority: 50, url: 'https://www.vinted.pt/items/3' },
] }, shortlist: null, priceDrops: null, runStartedAt: started, feedback });
assert.doesNotMatch(decided, /Ignored one/);
assert.match(decided, /— 2 novos · 1 em destaque/);
assert.ok(decided.indexOf('A acompanhar') < decided.indexOf('sem destaque'));
assert.equal((decided.match(/Watched one/g) ?? []).length, 1, 'a watched listing is not repeated');
const olxDecided = buildOlxDigest({ candidates: { meta: { generatedAt: after }, items: [
  { id: 'a', title: 'Kept', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: after, url: 'https://www.olx.pt/a' },
  { id: 'b', title: 'Not interested', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: after, url: 'https://www.olx.pt/b' },
] }, shortlist: null, priceDrops: null, runStartedAt: started, feedback });
assert.match(olxDecided, /— 1 novos/, 'the not-interested listing is not even counted'); assert.doesNotMatch(olxDecided, /Not interested/);
const cexDecided = buildCexDigest({ events: { ...events, events: [...events.events, { type: 'SELL_PRICE_DROP', boxId: '9', boxName: 'Watched box', platform: 'PS2', previousPrice: 30, currentPrice: 20, cexUrl: 'https://pt.webuy.com/9' }] }, runStartedAt: started, feedback });
assert.match(cexDecided, /👀 📉 Desceu: Watched box \[PS2\] 30 € → \*\*20 €\*\*/);
assert.equal((cexDecided.match(/Watched box/g) ?? []).length, 1);

const okResponse = (body) => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });
const token = 'x'.repeat(40);
assert.equal((await readFeedbackDecisions({ token, fetchImpl: async () => okResponse({ status: 'ok', schemaVersion: 1, revision: 3, decisions: { 'vinted:1': 'watch' } }) })).feedback.get('vinted:1'), 'watch');
assert.equal((await readFeedbackDecisions({ token: 'short', fetchImpl: async () => { throw new Error('no call'); } })).reason, 'not-configured');
assert.equal((await readFeedbackDecisions({ token, fetchImpl: async () => ({ ok: false }) })).status, 'unavailable');
assert.equal((await readFeedbackDecisions({ token, fetchImpl: async () => okResponse({ status: 'ok', schemaVersion: 2, decisions: {} }) })).status, 'invalid');
console.log('Discord digest owner-decision tests passed.');
// The CLI must run end to end without credentials (regression: undefined variable in main).
const { spawnSync } = await import('node:child_process');
const cli = spawnSync(process.execPath, [new URL('./discord-digest.mjs', import.meta.url).pathname, 'run', 'PR Checks', started], { env: { ...process.env, DIGEST_DRY_RUN: 'true', RETRO_HUB_TARGETS_READ_TOKEN: '' }, encoding: 'utf8' });
assert.equal(cli.status, 0, cli.stderr);
const cli2 = spawnSync(process.execPath, [new URL('./discord-digest.mjs', import.meta.url).pathname, 'run', 'CeX Value Scout', '2099-01-01T00:00:00Z'], { env: { ...process.env, DIGEST_DRY_RUN: 'true', RETRO_HUB_TARGETS_READ_TOKEN: '' }, encoding: 'utf8' });
assert.equal(cli2.status, 0, cli2.stderr);
assert.match(cli2.stdout, /nothing sent/);
console.log('Discord digest CLI tests passed.');
// Magic: The Gathering lots never reach the digest (owner request 02/12).
assert.equal(isMagicCards({ title: 'Lote 200 cartas Magic' }), true);
assert.equal(isMagicCards({ title: 'MTG bulk commons' }), true);
assert.equal(isMagicCards({ title: 'Magic: The Gathering - Coleção' }), true);
assert.equal(isMagicCards({ title: 'qualquer', platform: 'Magic Bulk' }), true);
assert.equal(isMagicCards({ title: 'Disney Magical Quest SNES' }), false);
assert.equal(isMagicCards({ title: 'Magic Pengel PS2' }), false);
{
  const digest = buildVintedDigest({
    delta: { meta: { generatedAt: after }, items: [
      { changeType: 'new', listingId: 'm1', title: 'Lote cartas Magic', price: 10, url: 'https://www.vinted.pt/items/m1' },
      { changeType: 'new', listingId: 'g1', title: 'Super Mario 64', platform: 'N64', price: 20, url: 'https://www.vinted.pt/items/g1' },
    ] },
    shortlist: { items: [] }, priceDrops: { items: [] }, runStartedAt: started,
  });
  assert.ok(!digest || !/cartas Magic/.test(digest), 'Magic lot must not appear in the Vinted digest');
}
console.log('Discord digest Magic filter tests passed.');


// Relevance filter (#26): JAP and packaging-only never appear, Wishlist respects the ceiling,
// cheap consoles only when the title names hardware, one line when nothing passes.
{
  const { isJapanese, isPackagingOnly, looksLikeConsole, cexPriceIndex } = await import('./discord-digest.mjs');
  assert.equal(isJapanese('JP pack 2 zelda ocarina majora - Nintendo 64'), true);
  assert.equal(isJapanese('Pokemon Jaune PAL'), false);
  assert.equal(isPackagingOnly('NES The Legend of Zelda handleiding'), true);
  assert.equal(isPackagingOnly('Lot de 3 boîtes noires ps2'), true);
  assert.equal(isPackagingOnly('Pokemon Red met handleiding'), false);
  assert.equal(isPackagingOnly('Super Mario 64 complet avec notice'), false);
  assert.equal(looksLikeConsole('Ps2 Disney Sing It'), false, 'a game tagged as a console lead');
  assert.equal(looksLikeConsole('Tarjeta de memoria para consola PlayStation 2'), false, 'an accessory');
  assert.equal(looksLikeConsole('Nintendo wii noir'), true);
  assert.equal(looksLikeConsole('PS2 Fat SCPH-39004'), true);

  const ceilingWish = compileWishlist([{ title: 'The Legend of Zelda: Oracle of Seasons', platform: 'GBC', ceilingEur: 40 }]);
  const v = (items, extra = {}) => buildVintedDigest({ delta: { meta: { generatedAt: after }, items: items.map((it, i) => ({ changeType: 'new', listingId: `f${i}`, url: `https://www.vinted.pt/items/f${i}`, ...it })) },
    shortlist: null, priceDrops: null, runStartedAt: started, wishlist: ceilingWish, ...extra });
  assert.match(v([{ title: 'Zelda Oracle of Seasons', platform: 'GBC', price: 35 }]), /🎯 \[GBC\] Zelda Oracle of Seasons — \*\*35 €\*\* · teu teto 40 €/);
  assert.equal(v([{ title: 'Zelda Oracle of Seasons', platform: 'GBC', price: 60 }]).split('\n').length, 1, 'above the ceiling it is only counted');
  assert.match(v([{ title: 'Sonic Colours', platform: 'Wii', price: 4.99 }]), /^🟣 \*\*Vinted\*\* · \d\d:\d\d — 1 novos, nada em destaque ✅$/);
  assert.match(v([{ title: 'Zelda Ocarina of Time', platform: 'N64', price: 30 }]), /⭐ Zelda \[N64\] Zelda Ocarina of Time/);
  assert.doesNotMatch(v([{ title: 'Zelda Ocarina JAP', platform: 'N64', price: 30 }]), /Ocarina/);
  const consoles = v([
    { title: 'Ps2 Disney Sing It', platform: 'PS2', price: 1, category: 'PS2 cheap console lead' },
    ...['Nintendo Wii', 'Nintendo DS Lite', 'PlayStation 2 Slim', 'Nintendo 3DS'].map((title, i) => ({ title, platform: 'X', price: 20 + i, category: 'Wii cheap console lead' })),
  ]);
  assert.equal((consoles.match(/🕹️ Consola/g) ?? []).length, 3, 'at most 3 cheap consoles');
  assert.doesNotMatch(consoles, /Sing It/);
  const lots = v([
    { title: 'Jeu console Nintendo gamecube viewtiful Joe 2', platform: 'GameCube', price: 25, isBundle: true },
    { title: 'Lote 10 jogos PS2', platform: 'PS2', price: 30, isBundle: true },
    { title: 'Pack collector zelda switch 2', platform: 'Switch', price: 800, isBundle: true },
  ]);
  assert.match(lots, /⭐ Lote \[PS2\] Lote 10 jogos PS2/);
  assert.doesNotMatch(lots, /viewtiful|collector/, 'a single game or an 800 € pack is not a priority lot');

  const badDeals = { meta: { generatedAt: after }, items: [
    { source: 'vinted', id: 'j', class: '🔥 GRANDA BLAST', title: 'JP pack 2 zelda ocarina majora - Nintendo 64', askPrice: 20, conservativeReferenceEur: 200, url: 'https://www.vinted.pt/items/j', notification: { deltas: ['new'] } },
    { source: 'vinted', id: 'h', class: '🔥 GRANDA BLAST', title: 'NES The Legend of Zelda handleiding', askPrice: 5, conservativeReferenceEur: 60, url: 'https://www.vinted.pt/items/h', notification: { deltas: ['new'] } },
  ] };
  const cut = v([{ title: 'Sonic Colours', platform: 'Wii', price: 4.99 }], { shortlist: badDeals });
  assert.doesNotMatch(cut, /GRANDA|handleiding|JP pack/, 'JAP and manual-only listings are cut from deals too');

  const catalog = { games: [{ boxId: 'Z1', sellPrice: 45, cashPrice: 22, exchangePrice: 30, stores: ['Lisboa Colombo'], online: false }] };
  assert.equal(cexPriceIndex(catalog).get('Z1').cash, 22);
  const cexZ = buildCexDigest({ events: { meta: { generatedAt: after, status: 'ok', bootstrap: false }, events: [
    { type: 'RESTOCK', boxId: 'Z1', boxName: 'Legend of Zelda Minish Cap', platform: 'GBA', cexUrl: 'https://pt.webuy.com/z1' },
    { type: 'OUT_OF_STOCK', boxId: 'S1', boxName: 'Zelda Oracle of Seasons', platform: 'GBC', cexUrl: 'https://pt.webuy.com/s1' },
    { type: 'NEW_ONLINE', boxId: 'X1', boxName: 'FIFA 08', platform: 'PS2', cexUrl: 'https://pt.webuy.com/x1' },
  ] }, catalog, runStartedAt: started, wishlist: ceilingWish });
  assert.match(cexZ, /— 3 mudanças no catálogo · 2 em destaque/);
  assert.match(cexZ, /⭐ 🔁 Voltou ao stock: Legend of Zelda Minish Cap \[GBA\] \*\*45 €\*\* · dinheiro 22 € · vale 30 € · Lisboa Colombo/);
  assert.match(cexZ, /🎯 💨 Esgotou: Zelda Oracle of Seasons \[GBC\]/);
  assert.match(cexZ, /Resto: 🆕 Entrou 1/);
  assert.doesNotMatch(cexZ, /FIFA/);
}
console.log('Discord digest relevance filter tests passed.');

// Evaluation under each highlighted listing (#30): grouped by verdict, never a guessed verdict.
{
  const { reviewIndex } = await import('./discord-digest.mjs');
  const wish = compileWishlist([{ title: 'Zelda Minish Cap', platform: 'GBA', ceilingEur: 40 }, { title: 'Paper Mario', platform: 'N64', ceilingEur: null }]);
  const reviews = reviewIndex({ items: [
    { source: 'vinted', id: 'm1', valuation: { cex: { identitySellTotal: 58, identityCashTotal: 31 }, pricecharting: {} } },
    { source: 'vinted', id: 'p1', valuation: { cex: { identitySellTotal: 70, identityCashTotal: 35 }, pricecharting: {} } },
  ] });
  const digest = buildVintedDigest({ delta: { meta: { generatedAt: after }, items: [
    { changeType: 'new', listingId: 'm1', title: 'Zelda Minish Cap GBA', platform: 'GBA', price: 15, url: 'https://www.vinted.pt/items/m1' },
    { changeType: 'new', listingId: 'p1', title: 'Paper Mario N64 completo', platform: 'N64', price: 90, url: 'https://www.vinted.pt/items/p1' },
  ] }, shortlist: null, priceDrops: null, runStartedAt: started, wishlist: wish, reviews });
  assert.ok(digest.indexOf('**✅ Bons negócios**') < digest.indexOf('Zelda Minish Cap GBA'));
  assert.ok(digest.indexOf('**🔴 Caro**') < digest.indexOf('Paper Mario N64'));
  assert.ok(digest.indexOf('Zelda Minish Cap GBA') < digest.indexOf('**🔴 Caro**'), 'good deals come first');
  assert.match(digest, /↳ Estado por confirmar · vale ~58 € \(preço de venda CeX\) · CeX paga 31 € em dinheiro · −74%/);
  assert.match(digest, /↳ Completo \(caixa \+ manual\) · vale ~70 €/);
  assert.match(digest, /· 2 em destaque/);

  // A shortlist deal without a stored valuation falls back to the deal's own references.
  const dealOnly = buildVintedDigest({ delta: { meta: { generatedAt: after }, items: [] }, runStartedAt: started, shortlist: { meta: { generatedAt: after }, items: [
    { source: 'vinted', id: 'd1', class: '🔥 Strong Deal', title: 'Castlevania Legends Game Boy', askPrice: 20, conservativeReferenceEur: 140, cex: { sellEur: 140, cashEur: 77 }, url: 'https://www.vinted.pt/items/d1', notification: { deltas: ['new'] } },
  ] } });
  assert.match(dealOnly, /\*\*✅ Bons negócios\*\*\n🔥 Strong Deal — Castlevania Legends Game Boy — \*\*20 €\*\* \(ref\. 140 €\)/);
  assert.match(dealOnly, /↳ Estado por confirmar · vale ~140 € \(preço de venda CeX\) · CeX paga 77 € em dinheiro · −86%/);
}
console.log('Discord digest evaluation tests passed.');

// Long digests are split at section boundaries into at most 3 messages (#30).
{
  const { splitDiscord, MAX_MESSAGES } = await import('./discord-digest.mjs');
  const section = (n) => `**Secção ${n}**\n` + Array.from({ length: 12 }, (_, i) => `linha ${n}.${i} ${'x'.repeat(60)}`).join('\n');
  const text = Array.from({ length: 6 }, (_, n) => section(n)).join('\n\n');
  const parts = splitDiscord(text);
  assert.ok(parts.length > 1 && parts.length <= MAX_MESSAGES);
  assert.ok(parts.every((part) => part.length <= DISCORD_LIMIT));
  assert.ok(parts[1].startsWith('**Secção'), 'a new message starts at a section');
  let posted = 0;
  await sendDigest({ webhookUrl: 'https://discord.com/api/webhooks/1/abc', content: text, fetcher: async () => { posted += 1; return { status: 200 }; } });
  assert.equal(posted, parts.length);
  let stopped = 0;
  await sendDigest({ webhookUrl: 'https://discord.com/api/webhooks/1/abc', content: text, fetcher: async () => { stopped += 1; return { status: 500 }; } });
  assert.equal(stopped, 1, 'no further messages after a failure');
}
console.log('Discord digest split tests passed.');

// Highlights handed to the valuation step (#30): the digest's priority targets, never cut listings.
{
  const { vintedHighlightsToValue } = await import('./discord-digest.mjs');
  const delta = { meta: { generatedAt: after }, items: [
    { changeType: 'new', listingId: 'z1', title: 'Zelda Minish Cap GBA', platform: 'GBA', price: 20, url: 'https://www.vinted.pt/items/z1' },
    { changeType: 'new', listingId: 'z2', title: 'Zelda Majora JAP', platform: 'N64', price: 20, url: 'https://www.vinted.pt/items/z2' },
    { changeType: 'new', listingId: 'z3', title: 'Zelda Ocarina handleiding', platform: 'N64', price: 5, url: 'https://www.vinted.pt/items/z3' },
    { changeType: 'new', listingId: 'l1', title: 'Lote 10 jogos PS2', platform: 'PS2', price: 30, isBundle: true, url: 'https://www.vinted.pt/items/l1' },
    { changeType: 'new', listingId: 's1', title: 'Sonic Colours', platform: 'Wii', price: 5, url: 'https://www.vinted.pt/items/s1' },
    { changeType: 'price_drop', listingId: 'z4', title: 'Zelda Four Swords', platform: 'GBA', price: 30, url: 'https://www.vinted.pt/items/z4' },
  ] };
  assert.deepEqual(vintedHighlightsToValue(delta).map((item) => item.id), ['z1', 'l1']);
  assert.deepEqual(vintedHighlightsToValue(null), []);
}
console.log('Discord digest valuation-handoff tests passed.');


// #574 part 2: every highlighted listing carries a «reportar» link into the Collection's Ofertas.
{
  const { reportUrl } = await import('./discord-digest.mjs');
  assert.equal(reportUrl('vinted', '123'), 'https://retro-collection-psi.vercel.app/opportunities?reportar=vinted%3A123');
  assert.equal(reportUrl('cex', 'PS1|X 1'), null, 'no link for a malformed key');
  assert.equal(reportUrl('olx', ''), null);
  const digest = buildVintedDigest({ delta: { meta: { generatedAt: after }, items: [
    { changeType: 'new', listingId: '77', title: 'Zelda Ocarina of Time', platform: 'N64', price: 30, url: 'https://www.vinted.pt/items/77' },
  ] }, shortlist: { meta: { generatedAt: after }, items: [
    { source: 'vinted', id: '88', class: '🔥 Strong Deal', title: 'Mario Kart 64', askPrice: 20, conservativeReferenceEur: 60, url: 'https://www.vinted.pt/items/88', notification: { deltas: ['new'] } },
  ] }, priceDrops: null, runStartedAt: started });
  assert.match(digest, /Zelda Ocarina of Time — \*\*30 €\*\* <https:\/\/www\.vinted\.pt\/items\/77> · \[reportar\]\(<https:\/\/retro-collection-psi\.vercel\.app\/opportunities\?reportar=vinted%3A77>\)/);
  assert.match(digest, /Mario Kart 64 .*\[reportar\]\(<[^>]*reportar=vinted%3A88>\)/);
  const cexReport = buildCexDigest({ events: { meta: { generatedAt: after, status: 'ok', bootstrap: false }, events: [
    { type: 'RESTOCK', boxId: 'Z9', boxName: 'Zelda Minish Cap', platform: 'GBA', cexUrl: 'https://pt.webuy.com/z9' },
  ] }, runStartedAt: started });
  assert.match(cexReport, /reportar=cex%3AZ9/);
}
console.log('Discord digest report-link tests passed.');
{
  const { splitDiscord } = await import('./discord-digest.mjs');
  const entry = (i) => `⭐ Lote [PS2] jogo ${i} ${'x'.repeat(150)}\n   ↳ avaliação ${i}`;
  const text = `header\n\n**Secção**\n${Array.from({ length: 20 }, (_, i) => entry(i)).join('\n')}`;
  const parts = splitDiscord(text);
  assert.ok(parts.length >= 2 && parts.every((p) => p.length <= DISCORD_LIMIT), 'a long section is spread over messages');
  assert.ok(!parts.some((p) => p.endsWith('…')), 'nothing is cut');
  assert.ok(parts.every((p) => !p.startsWith('   ↳')), 'an entry keeps its explanation line');
  assert.equal(parts.join('\n').match(/avaliação \d+/g).length, 20);
  const slug = buildVintedDigest({ delta: { meta: { generatedAt: after }, items: [
    { changeType: 'new', listingId: '55', title: 'Zelda Ocarina of Time', platform: 'N64', price: 30, url: 'https://www.vinted.pt/items/55-zelda-ocarina-of-time-n64' },
  ] }, shortlist: null, priceDrops: null, runStartedAt: started });
  assert.match(slug, /<https:\/\/www\.vinted\.pt\/items\/55>/, 'Vinted links drop the title slug');
}
console.log('Discord digest long-section split tests passed.');
