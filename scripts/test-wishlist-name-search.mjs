import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import {
  LIMITS, MAX_ALERTS_PER_RUN, confirmedByDetail, consolesIn, createFingerprint, isEmptyVintedResult, isVeryCheap, judgeListing, metLater,
  normalizeState, priceBand, pruneFound, ranRecently, runNameSearch, searchText, searchableTargets, selectTargets, summaryLines,
} from './wishlist-name-search.mjs';
import { buildNameSearchMessage } from './discord-digest.mjs';

const secret = 'test-secret-'.repeat(4);
const fingerprint = createFingerprint(secret);
const now = Date.parse('2026-12-22T12:00:00.000Z');
const row = (title, platform, ceilingEur = 40, priority = 'Média') => ({ key: `v1:${title}:${platform}`, title, platform, ceilingEur, priority });
const rows = [
  row('Metroid Fusion', 'Game Boy Advance', 40, 'Alta'), row('Soul Blazer', 'SNES'), row('Wii Sports', 'Wii', 10),
  row('Ico (PAL)', 'Sony Playstation 2', 20), row('Sem Teto', 'NES', null), row('Halo', 'Abacus'),
];
const { usable, skipped, withCeiling } = searchableTargets(rows, fingerprint);
const target = (title) => usable.find((t) => t.title.startsWith(title));

// Selection: a console is required, a ceiling is not; priority and longest wait first.
assert.deepEqual(skipped, { unknownConsole: 1 });
assert.deepEqual([usable.length, withCeiling], [5, 4]);
assert.equal(target('Ico').platform, 'ps2');
assert.equal(searchText('Ico (PAL)'), 'Ico');
assert.equal(searchText('Pokémon: Edição Rubi'), 'Pokémon Edição Rubi');
assert.equal(selectTargets(usable, {}, 1, now)[0].title, 'Metroid Fusion');
const hoursAgo = (h) => new Date(now - h * 3_600_000).toISOString();
const searched = { [target('Sem').id]: hoursAgo(1), [target('Metroid').id]: hoursAgo(10), [target('Soul').id]: hoursAgo(15), [target('Wii').id]: hoursAgo(30), [target('Ico').id]: hoursAgo(1) };
assert.deepEqual(selectTargets(usable, searched, 3, now).map((t) => t.title), ['Wii Sports', 'Metroid Fusion', 'Soul Blazer']);

// Consoles in free text.
assert.deepEqual([...consolesIn('Zelda Game Boy Advance')], ['gba']);
assert.deepEqual([...consolesIn('Mario Wii U')], ['wiiu']);
assert.deepEqual([...consolesIn('Tekken PlayStation 2')], ['ps2']);
assert.deepEqual([...consolesIn('Tekken Playstation')], ['ps1']);

// Judging.
const item = (title, price = 20, extra = {}) => ({ id: '1', title, price, currency: 'EUR', ...extra });
const metroid = target('Metroid');
assert.equal(judgeListing(metroid, item('Metroid Fusion GBA')), 'hit');
assert.equal(judgeListing(metroid, item('Metroid Fusion')), 'confirm');
assert.equal(judgeListing(metroid, item('Metroid Fusion GBA', 40.01)), null);
assert.equal(judgeListing(metroid, item('Metroid Fusion GBA', 0)), null);
assert.equal(judgeListing(metroid, item('Metroid Fusion Wii U')), null);
assert.equal(judgeListing(metroid, item('Metroid Zero Mission GBA')), null);
assert.equal(judgeListing(metroid, item('Metroid Fusion GBA (JAP)')), null);
assert.equal(judgeListing(metroid, item('Notice Metroid Fusion GBA')), null);
assert.equal(judgeListing(metroid, item('Compro Metroid Fusion GBA')), null);
assert.equal(judgeListing(target('Wii'), item('Wii Sports', 5)), 'hit');
assert.equal(judgeListing(target('Soul'), item('Soul Blazer', 30, { currency: 'USD' })), null);
assert.equal(confirmedByDetail(metroid, { title: 'Metroid Fusion', description: 'Jogo para Game Boy Advance' }), true);
assert.equal(confirmedByDetail(metroid, { title: 'Metroid Fusion', description: 'Como novo' }), false);
assert.equal(confirmedByDetail(metroid, { title: 'Metroid Fusion', description: 'Repro para GBA' }), false);
assert.equal(judgeListing(metroid, item('Metroid Fusion GBA repro')), null);

// Without a ceiling any price is read, and compared with what CeX charges.
const free = target('Sem');
assert.equal(judgeListing(free, item('Sem Teto NES', 900)), 'hit');
const [toads] = searchableTargets([row('Battletoads', 'NES', null)], fingerprint).usable;
assert.deepEqual([priceBand(toads, 42, 42), priceBand(toads, 43, 42), priceBand(toads, 5, null), priceBand(metroid, 5, 42)], ['below', 'above', 'unknown', 'ceiling']);

// An empty results page is not a failure; a block is.
const page = (over) => ({ status: 200, vintedBrowserValidation: { blockedBy: [], itemLinkCount: 0, bytes: 90_000, ...over } });
assert.equal(isEmptyVintedResult(page()), true);
assert.equal(isEmptyVintedResult(page({ blockedBy: ['captcha'] })), false);
assert.equal(isEmptyVintedResult({ ...page(), status: 403 }), false);
assert.equal(isEmptyVintedResult(new Error('x')), false);

// A run counts, confirms the console and remembers listings as fingerprints.
const state = normalizeState(null, now);
const catalogue = {
  'Metroid Fusion': [item('Metroid Fusion GBA', 30, { id: '101' }), item('Metroid Fusion', 25, { id: '102' }), item('Metroid Fusion', 26, { id: '103' }), item('Metroid Fusion GBA', 31, { id: '104' }), item('Metroid Fusion GBA', 32, { id: '105' })],
  'Soul Blazer': [],
};
const provider = {
  async search(query) { return catalogue[query] ?? []; },
  async detail(it) { return { title: it.title, description: it.id === '102' ? 'para GBA' : 'bom estado' }; },
};
const options = { source: 'vinted', targets: usable, state, provider, fingerprint, consoleSeen: (id) => id === '101' || id === '102',
  feedback: new Map([['vinted:105', 'ignored']]), now, pause: async () => {} };
const run = await runNameSearch(options);
assert.equal(run.searched, 5);
assert.equal(run.empty, 4);
assert.equal(run.fresh, 3); // 101, 102 and 104; 103 stays unconfirmed, 105 was ignored by the owner
assert.equal(run.escaped, 2); // 102 (no console in the title) and 104 (never met)
assert.deepEqual([run.lines, run.linesGood, run.escapedGood], [1, 1, 2]); // one line per game
assert.equal(run.unconfirmed, 1);
assert.equal((await runNameSearch(options)).fresh, 0, 'a listing counts once');

// Games without a ceiling: counted at any price, and apart when at or below CeX.
const openState = normalizeState({ version: 1, startedAt: '2026-12-22T09:06:00.000Z' }, now);
assert.equal(openState.startedAt, new Date(now).toISOString(), 'the empty first version starts again');
const open = await runNameSearch({ ...options, targets: [toads], state: openState, referenceFor: () => 42,
  provider: { async search() { return [item('Battletoads NES', 60, { id: '201' }), item('Battletoads NES', 40, { id: '202' })]; } } });
assert.deepEqual([open.escaped, open.escapedGood, open.lines, open.linesGood], [2, 1, 1, 1]);
assert.match(summaryLines(openState, 1).join('\n'), /1 at or below the CeX price, 1 above it, 0 without/);

// Privacy: neither the state nor the summary names a game, a query or a listing.
const published = [JSON.stringify(state), ...summaryLines(state, usable.length)].join('\n').toLowerCase();
for (const secretText of ['metroid', 'fusion', 'soul', 'blazer', 'wii', 'ico', '"101"', '"102"', 'vinted.pt', secret]) assert.ok(!published.includes(secretText), 'private text leaked');

// A block stops the run at once; repeated failures stop it after three.
let calls = 0;
const failing = (status) => ({ async search() { calls += 1; throw Object.assign(new Error('https://www.vinted.pt/catalog?search_text=Metroid'), { status }); } });
const blocked = await runNameSearch({ ...options, state: normalizeState(null, now), provider: failing(403) });
assert.deepEqual([calls, blocked.blocked, blocked.searched], [1, true, 0]);
calls = 0;
await runNameSearch({ ...options, state: normalizeState(null, now), provider: failing(502) });
assert.equal(calls, 3);

// Very cheap: at most half the CeX price and at least 10 € saved.
assert.deepEqual([isVeryCheap(20, 40), isVeryCheap(20.5, 40), isVeryCheap(8, 17), isVeryCheap(5, null), isVeryCheap(0, 40)], [true, false, false, false, false]);

// Alerts: never-met listings only, one per game, checked on the page, once.
const weekOld = () => ({ ...normalizeState(null, now - 7 * 86_400_000), found: {}, searched: { vinted: {}, olx: {} }, totals: {}, lastRunAt: {} });
const alertRun = (items, details = {}, over = {}) => runNameSearch({ ...options, feedback: new Map(), targets: [toads], state: weekOld(), consoleSeen: (id) => id === '300', referenceFor: (_, title, text) => (/sem caixa/i.test(text) ? 20 : 60),
  provider: { async search() { return items; }, async detail(it) { if (details[it.id] === 'fail') throw new Error('x'); return { title: it.title, description: details[it.id] ?? 'bom estado' }; } }, ...over });
const cheapOnes = [item('Battletoads NES', 10, { id: '300' }), item('Battletoads NES', 11, { id: '301' }), item('Battletoads NES', 12, { id: '302' }), item('Battletoads NES', 13, { id: '303' }), item('Battletoads NES', 14, { id: '304' }), item('Battletoads NES', 31, { id: '305' })];
const alerted = await alertRun(cheapOnes, { 301: 'Repro', 302: 'vendo sem caixa' });
assert.deepEqual([alerted.alerts.map((a) => a.item.id), alerted.checks, alerted.rejected], [['303'], 3, 2]);
assert.deepEqual((await alertRun(cheapOnes, { 301: 'fail' })).alerts.map((a) => a.item.id), ['301'], 'an unreadable page does not hide a bargain');
assert.equal((await alertRun([item('Battletoads 2 NES', 10, { id: '306' }), item('Battletoads NES', 31, { id: '307' })])).alerts.length, 0, 'another number of the series, or not cheap enough');
const onceState = weekOld();
assert.equal((await alertRun(cheapOnes, {}, { state: onceState })).alerts.length, 1);
assert.equal((await alertRun(cheapOnes, {}, { state: onceState })).alerts.length, 0, 'never twice');
assert.deepEqual([metLater(onceState, 'vinted', ['301', '302'], fingerprint), metLater(onceState, 'vinted', ['302'], fingerprint)], [1, 0]);
assert.match(summaryLines(onceState, 1).join('\n'), /vinted alerts per day: 2026-12-22=1/);
assert.ok(!/battletoads|"30\d"/i.test(JSON.stringify(onceState)));

// A lost state must not send every old listing: a game's first search is silent.
const lost = normalizeState(null, now);
assert.equal((await alertRun(cheapOnes, {}, { state: lost })).alerts.length, 0);
assert.deepEqual((await alertRun([item('Battletoads NES', 9, { id: '310' })], {}, { state: lost, now: now + 3_600_000 })).alerts.map((a) => a.item.id), ['310']);

// Many games at once stay within one short message.
const many = searchableTargets(['Alfa', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golfe', 'Hotel', 'India', 'Juliett'].map((name) => row(name, 'NES', null)), fingerprint).usable;
const flood = await alertRun([], {}, { targets: many, provider: { async search(query) { return [item(`${query} NES`, 10, { id: query })]; }, async detail(it) { return it; } } });
assert.equal(flood.alerts.length, MAX_ALERTS_PER_RUN);

// The message.
assert.equal(buildNameSearchMessage({ source: 'vinted', at: '2026-12-22T12:00:00Z', rows: [] }), '');
const message = buildNameSearchMessage({ source: 'vinted', at: '2026-12-22T12:00:00Z', rows: [{ item: { title: 'Battletoads NES', url: 'https://www.vinted.pt/items/303-battletoads', price: 13 }, platformName: 'NES', cex: 60 }] });
assert.equal(message, '🟣 **Vinted** · 12:00 — 1 da wishlist, muito barato\n🎯 [Battletoads NES](<https://www.vinted.pt/items/303>) [NES] — **13 €** (CeX 60 €)');

// Listings no search returned for a month are forgotten.
const aged = { found: { a: { day: '2026-11-01' }, b: { day: '2026-11-01', last: '2026-12-20' }, c: { day: '2026-12-21' } } };
pruneFound(aged, now);
assert.deepEqual(Object.keys(aged.found), ['b', 'c']);

// Cadence.
assert.equal(ranRecently(state, 'vinted', now + 30 * 60_000), true);
assert.equal(ranRecently(state, 'vinted', now + 60 * 60_000), false);
assert.equal(ranRecently(state, 'olx', now), false);
assert.ok(LIMITS.vinted.names <= 10 && LIMITS.olx.names <= 12);

// The command withholds raw errors, and the source never prints one.
const source = await fs.readFile(new URL('./wishlist-name-search.mjs', import.meta.url), 'utf8');
assert.ok(!/console\.\w+\([^\n]*error/i.test(source.replace(/^\s*\/\/.*$/gm, '')), 'errors must never be printed');
const missingToken = await promisify(execFile)(process.execPath, ['scripts/wishlist-name-search.mjs', 'Vinted Retro Search', '/nonexistent/state.json'],
  { env: { ...process.env, RETRO_HUB_TARGETS_READ_TOKEN: '' } }).catch((failure) => failure);
assert.equal(missingToken.code, 1);
assert.match(missingToken.stdout, /Wishlist read: unavailable \(not-configured\)/);

// Workflow: read-only, no artifact and no commit; the webhook only as a secret.
const workflow = await fs.readFile(new URL('../.github/workflows/wishlist-name-search.yml', import.meta.url), 'utf8');
assert.match(workflow, /permissions:\n  contents: read\n/);
assert.ok(!/https:\/\/discord|upload-artifact|git push|git commit|contents: write|DEBUG/.test(workflow));
console.log('PASS Wishlist name search: selection, matching, privacy, limits and very cheap alerts');
