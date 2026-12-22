import assert from 'node:assert/strict';
import { isReproduction, listingAuthenticity, listingCompleteness, listingTextLine } from './listing-text-signals.mjs';
import { isCutListing } from './listing-cut.mjs';
import { inferListingCondition } from './marketplace-valuation.mjs';
import { scoreDeal } from './deal-score.mjs';

// Wording taken from real Vinted and OLX listings (data/ on 22/12).
const authenticity = (title, description) => listingAuthenticity(title, description).status;
for (const [title, description] of [
  ['Pack Zelda 2 Juegos - Game Boy Advance GBA', 'Juegos fabricados actualmente. Pack de 2 juegos'],
  ['Pack 2 juegos Zelda the minish cap', 'Fabricación actual 2 juegos por 19.98 Funcionan muy bien'],
  ['Pack 2 juegos gba Zelda', 'Cartuchos de reproducción creados recientemente'],
  ['Repros Game Boy Color - Lot Zelda Oracle of Ages', ''],
  ['Lot jeux Zelda sur GBA', 'The Minish Cap Jeux répro du ction, fonctionnels'],
  ['Lot 5 jeux GBA', "Attention, ce sont des REPRODUCTIONS (pas des cartouches Nintendo d'origine)"],
  ['Cartouche Zelda the Minish cap gameBoy Advance', 'Cartouche en parfait état Cardmod Parfaitement fonctionnel'],
  ['The legend of Zelda collection Nintendo Game Boy advance', '⚠️ carte mode⚠️ vous savez ce que vous achetez'],
  ['Jogo gameboy - 8 em 1', 'Jogo conforme fotografia'],
  ['Castlevania Symphony of the Night', 'para PlayStation 1. É uma repro. Só com PlayStation desbl.'],
  ['Jogos Sega Saturn (cópias)', 'para jogar com o cartucho Action Replay'],
  ['Pokémon Emerald GBA', 'O jogo não é original mas funciona bem'],
  ['Pokémon Emerald GBA', 'No es original, es una repro']
]) assert.equal(authenticity(title, description), 'repro', `${title} | ${description}`);

for (const [title, description] of [
  ['Lot 2 Jeux Zelda Game Boy Color', 'Ce ne sont PAS des reproductions/contrefaçons chinoises. Cartouches originales'],
  ['Jeu Link - Zelda 2 - Nintendo NES', 'Version originale, pas de reproduction'],
  ['Jogo Nintendo 64 – Zelda Ocarina of Time', 'cartucho Nintendo 64 original, não é reprodução'],
  ['Popeye 2 Game Boy Color Original – Funcional', 'Cartucho testado'],
  ['Mario Tennis para Nintendo Gameboy Color', 'Jogo original, caixa custumizada.']
]) assert.equal(authenticity(title, description), 'original', `${title} | ${description}`);

for (const [title, description] of [
  ['Consola portátil', 'Reprodução de filme, câmaras de vídeo, jogos, fotos'],
  ['World wide Soccer 97 sega saturn', 'Caixa não é original (caixa de DVD), com manual pt'],
  ['The Legend of Zelda Nintendo NES', 'La boîte est une reproduction maison de très bonne qualité !'],
  ['Nintendo Switch | 30 in 1 Game Collection: Vol. 1', 'Usado - muito bom estado.'],
  ['SEGA Mega Drive II - 6 jogos em 1', ''],
  ['Zelda A Link to the Past Four Swords GBA', '']
]) assert.equal(authenticity(title, description), 'unstated', `${title} | ${description}`);

assert.equal(authenticity('Lote de Jogos Gameboy Advance', 'Não sei quais são originais ou possíveis reproduções'), 'uncertain');
assert.equal(isReproduction('Lote de Jogos Gameboy Advance', 'Não sei quais são originais ou possíveis reproduções'), true);
assert.equal(isCutListing('Repro Zelda Minish Cap GBA'), true, 'a reproduction named in the title never reaches Discord');
assert.equal(isCutListing('Zelda Minish Cap GBA original'), false);

for (const [expected, title, description] of [
  ['CIB', 'Resident Evil 4 PS2', 'Versão platina completo com manual.'],
  ['CIB', 'Zelda Oracle Of Ages Game Boy Color', 'En boite Avec cale Avec notice Avec fascicule'],
  ['CIB', 'World Cup USA 94 - Sega Mega Drive', 'Inclui caixa, manual e cartucho.'],
  ['CIB', 'Yu-Gi-Oh PS2 completo', 'em ótima condição'],
  // First production alert (22/12): plurals were missed and it said «Não diz se está completo».
  ['CIB', 'yo kai watch 2 3ds nintendo', 'viene venduta con la sua scatola originale e manuali, in condizioni come da foto'],
  ['CIB', 'Dragon Ball Z Budokai PS2', 'Com caixas e manuais originais'],
  ['Loose', 'Pokémon Pearl DS', 'Sem caixas nem manuais'],
  ['Loose', 'Zelda Breath of the Wild Switch', 'APENAS O CARTUCHO do Jogo . (sem a caixa)'],
  ['Loose', 'Zelda Tears of Kingdom Switch', 'em formato de cartão de jogo. CAIXA NÃO INCLUIDA'],
  ['Loose', 'Zelda nintendo nes', 'Cartouche seule Testé et fonctionnel'],
  ['Loose', 'Wave Race 64', 'Vendo cartucho do jogo da Nintendo 64 em bom estado'],
  ['Loose', 'Alien Hominid GBA', 'cartucho original, sem caixa nem manual'],
  ['BoxedNoManual', 'Shark Tale PS2', 'Caixa original + disco em bom estado. Sem manual.'],
  ['BoxedNoManual', 'Zelda Twilight Princess', 'Jeu et boîte en français Manque la notice'],
  ['New', 'Zelda Twilight Princess Wii', 'neuf sous blister fr'],
  [null, 'Zelda II NES', 'La boîte est une reproduction maison, avec notice'],
  [null, 'Wii - Jogo Fifa 14', 'Em ótimo estado. Veja os meus outros anúncios, jogos com caixa e manual'],
  [null, 'Sonic Unleashed Wii', 'Jogo em excelentes condições']
]) assert.equal(listingCompleteness(title, description), expected, `${title} | ${description}`);

// The price reference follows what the description says, for one game only.
const single = { single: true };
assert.equal(inferListingCondition('Resident Evil 4 PS2', 'completo com manual', single), 'CIB');
assert.equal(inferListingCondition('Resident Evil 4 PS2', 'completo com manual'), 'Unknown', 'in a lot it may be about one game');
assert.equal(inferListingCondition('Zelda NES', 'caixa e manual. A caixa é uma reprodução', single), 'Unknown');
assert.equal(inferListingCondition('Shark Tale PS2', 'Caixa original. Sem manual', single), 'Unknown');

const lookup = { confidence: 'high', match: { sellPrice: 60 } };
const deal = (description) => scoreDeal({
  listing: { source: 'vinted', id: '1', title: 'Zelda A Link to the Past GBA', platform: 'GBA', price: 9.99, description,
    sourceTriage: { confidence: 'high' }, lookups: [lookup] },
  valuation: { askPrice: 9.99, inferredCondition: 'Loose', conservativeReferenceEur: 60, cex: { sellTotal: 60, cashTotal: 30 },
    coverage: { targetCount: 1, cexExactCount: 1, cexIdentityExactCount: 1, pricechartingUsableCount: 0 }, pricecharting: { references: [] }, safety: {} }
}).class;
assert.match(deal(''), /^🔥/);
assert.match(deal('Original, no es una reproducción'), /^🔥/);
assert.equal(deal('Juego fabricado actualmente, multi idioma'), 'Pass');

assert.equal(listingTextLine({ completeness: 'CIB', authenticity: 'original', descriptionRead: true }), 'Completo · diz ser original');
assert.equal(listingTextLine({ completeness: 'Loose', authenticity: 'unstated', descriptionRead: true }), 'Só o jogo, sem caixa · ⚠️ não diz se é original');
assert.equal(listingTextLine({}), 'Não diz se está completo · ⚠️ não diz se é original (só li o título)');

console.log('Listing text signals tests passed.');
