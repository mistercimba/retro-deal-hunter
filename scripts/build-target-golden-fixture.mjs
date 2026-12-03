// Builds test/fixtures/target-golden-listings.json for the golden target test (#19).
// Run by hand only when the fixture must be refreshed:
//   node scripts/build-target-golden-fixture.mjs
// It keeps only public listing text (title, description, price, platform hints and the
// search that found it). No seller, location, photo or owner data is copied.
import fs from 'node:fs/promises';
import path from 'node:path';

const OUT = path.resolve('test/fixtures/target-golden-listings.json');
const OLX_QUEUE_PER_LABEL = 60;

const readJson = async (file) => JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
const byId = (a, b) => String(a.id).localeCompare(String(b.id));

function vintedListing(item) {
  return {
    id: String(item.id),
    title: item.title ?? '',
    price: item.price ?? null,
    currency: item.currency ?? 'EUR',
    condition: item.condition ?? null,
    sourcePlatform: item.sourcePlatform ?? null,
    sourceCategory: item.sourceCategory ?? null,
    searchMatches: Array.isArray(item.searchMatches) ? item.searchMatches.map(String) : []
  };
}

function olxListing(item) {
  return {
    id: String(item.id),
    title: item.title ?? '',
    description: item.description ?? '',
    price: item.price ?? null,
    currency: item.currency ?? 'EUR',
    category: item.category ?? null,
    searchMatches: (Array.isArray(item.searchMatches) ? item.searchMatches : [])
      .map((match) => ({ label: match?.label ?? null, query: match?.query ?? null }))
  };
}

const latest = await readJson('data/latest.json');
const candidates = await readJson('data/olx-candidates.json');
const queue = await readJson('data/olx-review-queue.json');

const vinted = latest.items.map(vintedListing).sort(byId);

const olxById = new Map();
for (const item of candidates.items) olxById.set(String(item.id), olxListing(item));

const queueEntries = (Array.isArray(queue.entries) ? queue.entries : Object.values(queue.entries)).sort(byId);
const perLabel = new Map();
for (const entry of queueEntries) {
  if (olxById.has(String(entry.id)) || !entry.title) continue;
  const label = entry.searchMatches?.[0]?.label ?? '(none)';
  const count = perLabel.get(label) ?? 0;
  if (count >= OLX_QUEUE_PER_LABEL) continue;
  perLabel.set(label, count + 1);
  olxById.set(String(entry.id), olxListing(entry));
}
const olx = [...olxById.values()].sort(byId);

await fs.writeFile(OUT, JSON.stringify({
  description: 'Public marketplace listings frozen for the golden target test (#19). Text fields only.',
  builtFrom: ['data/latest.json', 'data/olx-candidates.json', 'data/olx-review-queue.json'],
  vinted,
  olx
}) + '\n');

console.log(`Golden fixture: ${vinted.length} Vinted + ${olx.length} OLX listings.`);
console.log('OLX queue sample per first search label:', Object.fromEntries([...perLabel].sort()));
