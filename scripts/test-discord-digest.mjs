import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  buildCexDigest, buildOlxDigest, buildVintedDigest, DISCORD_LIMIT, fitDiscord, sendDigest, sourceForWorkflow,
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
assert.match(vinted, /2 anúncios novos/);
assert.ok(vinted.indexOf('High') < vinted.indexOf('Low'), 'higher priority first');
assert.match(vinted, /Zelda — \*\*30 €\*\* \(ref\. 90 €\)/);
assert.doesNotMatch(vinted, /Old deal|OLX deal/, 'no re-posted or cross-source deals');
assert.match(vinted, /<https:\/\/www\.vinted\.pt\/items\/2>/, 'links are wrapped to suppress previews');
assert.equal(buildVintedDigest({ delta: { ...delta, meta: { generatedAt: before } }, shortlist, runStartedAt: started }), null, 'stale output sends nothing');

// OLX: detailed in this run and not rejected.
const olx = buildOlxDigest({ candidates: { meta: { generatedAt: after }, items: [
  { title: 'Fresh review', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: after, url: 'https://www.olx.pt/a' },
  { title: 'Rejected', price: 20, platform: 'NES', priority: 100, verdict: 'REJECT: bootleg', fetchedAt: after, url: 'https://www.olx.pt/b' },
  { title: 'Carried', price: 20, platform: 'NES', priority: 100, verdict: 'REVIEW', fetchedAt: before, url: 'https://www.olx.pt/c' },
] }, shortlist, priceDrops: null, runStartedAt: started });
assert.match(olx, /1 anúncios analisados/);
assert.match(olx, /Fresh review/);
assert.match(olx, /OLX deal/);
assert.doesNotMatch(olx, /Rejected|Carried/);

// CeX: grouped counts, price movement, nothing on bootstrap or stale output.
const events = { meta: { generatedAt: after, status: 'ok', bootstrap: false }, dealAlerts: [], events: [
  { type: 'OUT_OF_STOCK', boxName: 'Sold game', platform: 'PS2', cexUrl: 'https://pt.webuy.com/1' },
  { type: 'SELL_PRICE_DROP', boxName: 'Cheaper game', platform: 'Switch', previousPrice: 18, currentPrice: 12, cexUrl: 'https://pt.webuy.com/2' },
] };
const cex = buildCexDigest({ events, runStartedAt: started });
assert.match(cex, /2 mudanças no catálogo/);
assert.match(cex, /Desceu: 1 · ✅ Vendido \/ esgotou: 1/);
assert.match(cex, /Cheaper game \[Switch\] 18 € → \*\*12 €\*\*/);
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
assert.doesNotMatch(workflow, /git push|contents: write/);

console.log('Discord digest tests passed.');
