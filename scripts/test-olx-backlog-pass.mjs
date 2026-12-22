import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { compileWishlist } from './discord-digest.mjs';
import { backlogMatches, backlogMessages, MAX_LINES, openMatches, pickRows } from './olx-backlog-pass.mjs';

const wishlist = compileWishlist([
  { title: 'Max Payne', platform: 'PS2', priority: '', ceilingEur: null },
  { title: 'Oracle of Ages', platform: 'Game Boy Color', priority: '', ceilingEur: null },
]);
const reference = (target) => ({ ps2: 10, gbc: 60 })[target.platform];
const old = '2026-12-01T10:00:00.000Z';
const entry = (id, title, price, extra = {}) => ({ id, title, price, currency: 'EUR', url: `https://www.olx.pt/d/anuncio/${id}.html`, firstDiscoveredAt: old, lastDiscoveredAt: old, searchMatches: [{ query: 'jogos ps2' }], ...extra });
const list = [
  entry('a', 'PS2 - Max Payne', 8), entry('b', 'PS2 - Max Payne', 12), entry('c', 'Outro jogo PS2', 3),
  entry('d', 'Max Payne PS2', 7, { lastDiscoveredAt: '2026-12-20T10:00:00.000Z' }),
  entry('e', 'Zelda Oracle of Ages', 50, { searchMatches: [{ query: 'jogos game boy color' }] }),
  entry('f', 'Max Payne PS2', 5), entry('g', 'Max Payne PS2', 5), entry('h', 'Max Payne PS2', 5, { firstDiscoveredAt: '2026-12-23T10:00:00.000Z' }),
];
const queue = { entries: Object.fromEntries(list.map((item) => [item.id, item])) };
const matches = backlogMatches({ queue, seen: { ids: { f: {} } }, wishlist, reference, feedback: new Map([['olx:g', 'ignored']]) });
assert.deepEqual(matches.map((item) => item.id), ['d', 'a', 'e'], 'price, already opened, ignored and later cards are left out; latest seen first');

const pages = {
  a: { title: 'PS2 - Max Payne', description: 'Completo', price: 8, currency: 'EUR', availability: 'https://schema.org/InStock' },
  d: { title: 'Max Payne PS2', description: '', price: null },
  e: { title: 'Zelda Oracle of Ages', description: 'Para Nintendo Switch', price: 50, currency: 'EUR' },
};
const run = (open) => openMatches({ matches, open, wishlist, reference, pause: async () => {} });
const { rows, count } = await run(async (item) => pages[item.id]);
assert.deepEqual(rows.map((r) => r.item.id), ['a'], 'gone and other-console listings are dropped');
assert.deepEqual(count, { matches: 3, opened: 3, gone: 1, failed: 0, dropped: 1, stopped: false });
assert.match(backlogMessages(rows)[0], /1 da wishlist ainda à venda\n🎯 \[PS2 - Max Payne\]\(<[^>]+>\) \[PS2\] — \*\*8 €\*\*/);
assert.equal(backlogMessages(Array.from({ length: 21 }, () => rows[0])).length, 3);
assert.ok(backlogMessages(Array.from({ length: 21 }, () => ({ ...rows[0], item: { ...rows[0].item, title: 'Max Payne '.repeat(12), url: `https://www.olx.pt/d/anuncio/${'x'.repeat(70)}.html` } }))).every((m) => m.length <= 2000));
assert.deepEqual(backlogMessages([]), []);
{
  const many = Array.from({ length: 50 }, (_, i) => ({ ...rows[0], item: { ...rows[0].item, price: 10 - i / 10 } }));
  const picked = pickRows(many, reference);
  assert.deepEqual([picked.length, picked[0].item.price], [MAX_LINES, many[49].item.price], 'too many: the best prices');
  assert.match(backlogMessages(picked, 50)[0], /50 da wishlist ainda à venda \(os 40 mais baratos face à CeX\)/);
}
assert.equal((await run(async () => { throw Object.assign(new Error('x'), { status: 410 }); })).count.gone, 3);
const blocked = await run(async () => { throw Object.assign(new Error('x'), { status: 403 }); });
assert.deepEqual([blocked.count.failed, blocked.count.stopped], [1, true], 'a block stops the pass');

const workflow = await fs.readFile(new URL('../.github/workflows/olx-backlog-pass.yml', import.meta.url), 'utf8');
assert.match(workflow, /workflow_dispatch/);
assert.doesNotMatch(workflow, /schedule:|contents: write|git push/);
console.log('PASS OLX backlog pass');
