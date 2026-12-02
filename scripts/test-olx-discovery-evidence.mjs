import assert from 'node:assert/strict';
import {
  inferOlxTargetFromText,
  queryTermOverlap,
  verifiedStrategicDiscoveryEvidence
} from './olx-discovery-evidence.mjs';
import { olxQueueScore, olxQueueTier } from './olx-review-queue-core.mjs';

const entry = ({ id = 'fixture', title, price = 80, query, priority = 120 }) => ({
  id,
  url: `https://example.test/${id}`,
  title,
  price,
  currency: 'EUR',
  searchMatches: [{ label: 'Strategic', query, priority }]
});

function evidence(value) {
  return verifiedStrategicDiscoveryEvidence(value, {
    score: olxQueueScore(value),
    tier: olxQueueTier(value)
  });
}

assert.equal(inferOlxTargetFromText('PlayStation 2 Slim'), 'PS2');
assert.deepEqual(queryTermOverlap('jogos nintendo ds', 'Professor Layton para Nintendo DS'), ['ds'],
  'shared overlap retains the existing stop-word-normalized query evidence');

const mismatch = entry({
  id: 'mismatch',
  title: 'Super Mario Odyssey Nintendo Switch',
  query: 'lote jogos zelda nes'
});
assert.equal(evidence(mismatch), null, 'raw high priority cannot override a mismatched card target');

const broad = entry({
  id: 'broad',
  title: 'Lote Nintendo com 10 jogos',
  query: 'lote jogos nintendo'
});
assert.equal(evidence(broad), null, 'a broad query without a concrete target cannot enter the strategic lane');

const paraphrasedBundle = entry({
  id: 'ps2-six-games',
  title: 'Lote PlayStation 2 Slim com 6 jogos',
  query: 'lote ps2'
});
assert.equal(olxQueueTier(paraphrasedBundle), 2);
assert.ok(olxQueueScore(paraphrasedBundle) >= 40);
assert.deepEqual(evidence(paraphrasedBundle), {
  label: 'Strategic',
  priority: 120,
  query: 'lote ps2',
  target: 'PS2'
}, 'paraphrased PlayStation wording is valid bundle intent without literal query coverage');


const consoleAndGames = entry({
  id: 'ps2-console-games',
  title: 'Consola PlayStation 2 Slim com 6 jogos',
  query: 'consola ps2'
});
assert.equal(olxQueueTier(consoleAndGames), 1,
  'console-and-games evidence retains its existing urgent Tier-1 treatment rather than requiring a Tier-2 lane');

const magicBulk = entry({
  id: 'magic-bulk',
  title: 'Coleção de 300 cartas Magic The Gathering',
  query: 'colecao cartas magic'
});
assert.equal(evidence(magicBulk)?.target, 'Magic Bulk', 'substantial Magic-card collections qualify');

const magicStorage = entry({
  id: 'magic-storage',
  title: 'Deck box Magic para guardar cartas',
  query: 'colecao cartas magic'
});
assert.equal(evidence(magicStorage), null, 'Magic storage is not a strategic bulk candidate');

const magicCardBoxStorage = entry({
  id: 'magic-card-box-storage',
  title: 'Caixa de Cartas Magic The Gathering com Espaço para Dados',
  query: 'colecao cartas magic'
});
assert.equal(evidence(magicCardBoxStorage), null,
  'a card box with explicit storage use cannot borrow Magic-bulk lane eligibility');

const magicCommanderBox = entry({
  id: 'magic-commander-box',
  title: 'Caixa Jogo MTG Commander Ur Dragon',
  query: 'colecao cartas magic'
});
assert.equal(evidence(magicCommanderBox), null,
  'a Magic product box without substantial-card evidence cannot enter the bulk lane');

const incompatible = entry({
  id: 'mixed-platform',
  title: 'Consola PS2 com 8 jogos e Steam PC',
  query: 'lote ps2'
});
assert.equal(evidence(incompatible), null, 'explicit incompatible platform evidence blocks lane promotion');

const belowFloor = entry({
  id: 'below-floor',
  title: 'Consola PS2 com 6 jogos',
  price: 300,
  query: 'lote ps2'
});
assert.ok(olxQueueScore(belowFloor) < 40);
assert.equal(evidence(belowFloor), null, 'the score floor blocks weak card evidence');

console.log('OLX strategic discovery evidence tests passed.');
