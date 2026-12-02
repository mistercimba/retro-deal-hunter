import assert from 'node:assert/strict';
import { parseListingSemantics } from './semantic-listing-parser.mjs';

const portuguese = parseListingSemantics({
  title: 'Zelda Twilight Princess GameCube - troco por Mario Kart Double Dash',
  description: 'Completo e a funcionar.'
});
assert.equal(portuguese.intent, 'trade-with-wanted-target');
assert.equal(portuguese.offeredTitle, 'Zelda Twilight Princess GameCube');
assert.equal(portuguese.wantedText, 'Mario Kart Double Dash');
assert.equal(portuguese.hasWantedContext, true);
assert.equal(portuguese.signals[0].language, 'pt');

const multiline = parseListingSemantics({
  title: 'Lote jogos PS2',
  description: 'Gran Turismo 4\nTekken 5\nTroco por Mario Kart 8 Deluxe'
});
assert.deepEqual(multiline.offeredDescriptionSegments, ['Gran Turismo 4', 'Tekken 5']);
assert.doesNotMatch(multiline.offeredText, /Mario Kart/i);
assert.equal(multiline.wantedText, 'Mario Kart 8 Deluxe');

for (const [description, expectedLanguage] of [
  ['Games included: Tekken 5; looking for Zelda Wind Waker', 'en'],
  ['Jeu PS2 complet; échange contre Zelda Wind Waker', 'fr'],
  ['Gioco PS2 completo; cerco Rule of Rose', 'it'],
  ['Juego PS2 completo; cambio por Zelda Wind Waker', 'es']
]) {
  const parsed = parseListingSemantics({ title: 'PS2 lot', description });
  assert.equal(parsed.signals.at(-1)?.language, expectedLanguage);
  assert.doesNotMatch(parsed.offeredText, /Zelda Wind Waker|Rule of Rose/i);
}

for (const [title, expectedWanted] of [
  ['Compro jogos GameCube', 'jogos GameCube'],
  ['Procuro Mario Kart Double Dash', 'Mario Kart Double Dash'],
  ['Looking for Zelda Wind Waker', 'Zelda Wind Waker'],
  ['Wanted: Silent Hill 2', 'Silent Hill 2'],
  ['[WANTED] Mario Kart Double Dash', 'Mario Kart Double Dash'],
  ['Cerco Rule of Rose', 'Rule of Rose']
]) {
  const parsed = parseListingSemantics({ title, description: 'Pago bem.' });
  assert.equal(parsed.intent, 'wanted-only', `Expected wanted-only: ${title}`);
  assert.equal(parsed.offeredTitle, '');
  assert.equal(parsed.wantedText, expectedWanted);
}

for (const title of [
  'Need for Speed: Most Wanted PS2',
  'Need for Speed Most Wanted - GameCube',
  'Wanted: Dead PS5',
  'Wanted: Weapons of Fate PS3'
]) {
  const parsed = parseListingSemantics({ title });
  assert.equal(parsed.hasWantedContext, false, `Product title must not become wanted intent: ${title}`);
  assert.equal(parsed.intent, 'offered');
  assert.equal(parsed.offeredTitle, title);
}

for (const description of [
  'Complete. Not looking for trades.',
  'Completo. Não procuro trocas.',
  'Completo. No busco cambios.',
  'Complet. Ne recherche pas des échanges.'
]) {
  const parsed = parseListingSemantics({ title: 'Zelda GameCube', description });
  assert.equal(parsed.hasWantedContext, false, `Negated intent must remain ordinary listing text: ${description}`);
  assert.equal(parsed.wantedText, '');
  assert.match(parsed.offeredDescription, /./);
}

const ordinary = parseListingSemantics({ title: 'Mario Kart 8 Deluxe Nintendo Switch', description: 'Completo com manual.' });
assert.equal(ordinary.intent, 'offered');
assert.equal(ordinary.offeredTitle, 'Mario Kart 8 Deluxe Nintendo Switch');
assert.equal(ordinary.offeredDescription, 'Completo com manual.');
assert.equal(ordinary.wantedText, '');
assert.equal(ordinary.hasWantedContext, false);

console.log('semantic listing parser tests passed');
