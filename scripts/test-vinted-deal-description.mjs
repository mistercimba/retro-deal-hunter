import assert from 'node:assert/strict';
import { readDealDescriptions } from './vinted-deal-description.mjs';

const listing = (id, extra = {}) => ({
  source: 'vinted', id, url: `https://www.vinted.pt/items/${id}`, description: '', price: 10,
  dealScore: { class: '🔥 Strong Deal', score: 60 }, ...extra
});
const providerOf = (pages, calls = []) => ({ budget }) => ({
  budget,
  async fetch({ url }) {
    calls.push(url.split('/').pop());
    const page = pages[url.split('/').pop()];
    if (page instanceof Error) throw page;
    return page;
  },
  async close() { calls.push('close'); }
});
const failure = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

{
  const calls = [];
  const items = [
    listing('1'), listing('2', { dealScore: { class: '🔥 GRANDA BLAST', score: 90 } }),
    listing('3', { dealScore: { class: '👀 Watch', score: 40 } }),
    listing('4', { description: 'já lida' }), listing('5', { source: 'olx' })
  ];
  const result = await readDealDescriptions(items, {
    budget: 4, createProvider: providerOf({ 1: { description: ' Juegos fabricados actualmente ' }, 2: { description: 'Original' } }, calls)
  });
  assert.deepEqual(calls, ['2', '1', 'close'], 'only unread Vinted 🔥, best first, and the browser is closed');
  assert.equal(items[0].description, 'Juegos fabricados actualmente');
  assert.deepEqual(result.read.map((item) => item.id), ['2', '1']);
  assert.deepEqual(result.meta, { wanted: 2, attempted: 2, read: 2, failed: 0 });
}
{
  const result = await readDealDescriptions([listing('1'), listing('2')], { budget: 1, createProvider: providerOf({ 1: { description: 'a' }, 2: { description: 'b' } }) });
  assert.equal(result.meta.attempted, 1, 'the budget is a hard limit');
}
{
  const items = [listing('1'), listing('2'), listing('3')];
  const result = await readDealDescriptions(items, { budget: 3, createProvider: providerOf({ 1: failure(404), 2: failure(403), 3: { description: 'c' } }) });
  assert.deepEqual(result.meta, { wanted: 3, attempted: 2, read: 0, failed: 2 }, 'a removed listing is skipped, a block stops the run');
  assert.equal(items[0].description, '');
  assert.match(items[0].dealScore.class, /^🔥/, 'an unread page does not hide the deal');
}
{
  const never = () => { throw new Error('no browser expected'); };
  assert.equal((await readDealDescriptions([listing('1')], { budget: 0, createProvider: never })).meta.wanted, 1);
  assert.equal((await readDealDescriptions([], { budget: 4, createProvider: never })).meta.wanted, 0);
}
console.log('Vinted deal description tests passed.');
