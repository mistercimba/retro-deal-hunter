import assert from 'node:assert/strict';
import {
  QUALITY_FILTER_VERSION,
  isOlxQualityEligible,
  isOlxReviewEligible,
  needsOlxReview,
  qualityRejectReason,
  refineOlxItem
} from './olx-quality-filter.mjs';

function candidate(overrides = {}) {
  return {
    id: overrides.id ?? 'test',
    title: overrides.title ?? 'Test listing',
    description: overrides.description ?? '',
    platform: overrides.platform ?? 'PS2',
    dealType: overrides.dealType ?? 'Single',
    dealScore: overrides.dealScore ?? 100,
    searchMatches: overrides.searchMatches ?? [],
    rejectReasons: overrides.rejectReasons ?? [],
    verdict: 'REVIEW',
    ...overrides
  };
}

const rejects = [
  candidate({
    id: 'false-magic-sports',
    title: 'Cartas Basketball NBA Upper Deck',
    description: 'Veja também os meus anúncios de Magic.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'false-magic-large-sports',
    title: 'Lote de 500 cartas Basketball NBA Upper Deck',
    description: 'Veja também os meus anúncios de Magic.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'false-magic-nba-card-name',
    title: 'Lote de 500 cartas Basketball NBA Upper Deck',
    description: "Inclui 1 carta Orlando Magic's Moment e mais de 500 cartas NBA.",
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'false-magic-orlando-title',
    title: 'Lote 500 cartas Orlando Magic NBA',
    description: 'Coleção de 500 cartas de basketball da NBA.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-deck-box',
    title: 'Caixa para Deck de Magic The Gathering EDH - Rhys',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-deck-box-capacity',
    title: 'Deck box Magic The Gathering',
    description: 'Capacidade para 100 cartas com sleeves.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-deck-box-capacity-max',
    title: 'Deck box Magic The Gathering',
    description: 'Capacidade máxima de 100 cartas com sleeves.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-deck-box-storage',
    title: 'Deck box Magic The Gathering',
    description: 'Serve para guardar até 100 cartas.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-deck-box-holds',
    title: 'Deck box Magic The Gathering',
    description: 'Holds approximately 100 cards with sleeves.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-deck-box-plain-capacity-pt',
    title: 'Deck box Magic The Gathering para 100 cartas',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-deck-box-plain-capacity-en',
    title: 'Deck box Magic The Gathering for 100 cards',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    id: 'magic-empty-binder',
    title: 'Pasta vazia para cartas Magic: The Gathering',
    description: 'Vendo apenas a pasta, sem cartas.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({ title: 'Vendo mini nes 600 jogos', platform: 'NES', dealType: 'Bundle' }),
  candidate({ title: 'Impressão de Capas para Jogos (PlayStation, Nintendo, Xbox, Consolas Retro, PC)', platform: 'PS1', dealType: 'Bundle' }),
  candidate({
    title: 'Caixa jogo Wii U Party',
    description: 'Apenas a caixa. Jogo não incluído.',
    platform: 'Wii U'
  }),
  candidate({
    title: '14 Caixas/Manuais de Jogos PS2/PS3/Wii/PSP',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Jogo Gamecube Game Cube Mario Golf Toadstool Tour (só caixa e manual)',
    description: 'Só caixa e manual. Jogo não incluído.',
    platform: 'GameCube'
  }),
  candidate({
    title: 'Nintendo Wii',
    description: 'Apenas a caixa; consola não incluída.',
    platform: 'Wii',
    dealType: 'Console lead'
  }),
  candidate({ title: 'Nintendo Wii apenas caixa sem jogo', platform: 'Wii', dealType: 'Console lead' }),
  candidate({ title: 'Manual instrucoes Nintendo Gamecube', platform: 'GameCube' }),
  candidate({ title: 'Manual jogo Nintendo Wii Mario Galaxy', platform: 'Wii' }),
  candidate({ title: 'Carcaça Genérica Gameboy Advance SP (Nova)', platform: 'GBA' }),
  candidate({ title: 'Baterias novas para Gameboy advance sp da Nintendo', platform: 'GBA' }),
  candidate({ title: 'Bateria Nintendo DS Lite 2000mAh', platform: 'DS' }),
  candidate({ title: 'Folheto publicidade Nintendo Game Boy', platform: 'Game Boy' }),
  candidate({ title: 'Everdrive 64 X7 para Nintendo 64', platform: 'N64' }),
  candidate({ title: 'R4 Card Nintendo DS com 500 jogos', platform: 'DS', dealType: 'Bundle' }),
  candidate({ title: 'Raspberry Pi 4 RetroPie com 10000 jogos NES SNES Mega Drive', platform: 'SNES', dealType: 'Bundle' }),
  candidate({ title: 'Mini PC Batocera Recalbox jogos retro', platform: 'NES', dealType: 'Bundle' }),
  candidate({ title: 'Estojo de transporte para Nintendo Switch', platform: 'Switch' }),
  candidate({ title: 'Capa para Nintendo 3DS', platform: '3DS' }),
  candidate({ title: 'Controlador NYXI Wizard Gamecube', platform: 'GameCube' }),
  candidate({ title: 'Suporte Compativel para Nintendo 64', platform: 'N64' }),
  candidate({ title: 'Suporte para jogos Nintendo Switch', platform: 'Switch' }),
  candidate({ title: 'Volante para jogo Mario Kart Wii', platform: 'Wii' }),
  candidate({
    title: 'Suporte Nintendo 64',
    description: 'Consola não incluída. Vendo apenas o suporte.',
    platform: 'N64'
  }),
  candidate({
    title: 'Suporte Nintendo 64',
    description: 'Nintendo 64: suporte compatível com comando original.',
    platform: 'N64'
  }),
  candidate({
    title: 'The Legend of Zelda Wii suporte',
    description: 'Suporte compatível com The Legend of Zelda; vendo apenas o suporte.',
    platform: 'Wii'
  }),
  candidate({
    title: 'Volante Nintendo Wii',
    description: 'Console not included. Steering wheel only.',
    platform: 'Wii'
  }),
  candidate({ title: 'Consola não incluída - suporte Nintendo 64', platform: 'N64' }),
  candidate({ title: 'NINTENDO NES - Adaptador De Cartuchos Famicom', platform: 'NES' }),
  candidate({ title: 'GameCube - leitôr de discos + cabo audio/video', platform: 'GameCube' }),
  candidate({ title: 'Cabo AV Sega Mega CD', platform: 'Mega-CD' }),
  candidate({ title: 'Lote de acessórios PlayStation 2', platform: 'PS2', dealType: 'Bundle' }),
  candidate({
    title: 'Lote 5 jogos PS2',
    description: 'Anúncio para as caixas; jogo não incluído em nenhuma.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote de jogos PS3 e outros',
    description: 'Também vendo acessórios PS2 em separado.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Acessórios PS Vita / PS3 / 3DS / Switch', platform: '3DS', dealType: 'Bundle' }),
  candidate({
    title: 'Acessórios PS Vita / PS3 / 3DS / Switch',
    description: 'Acessórios para jogos da Switch vendidos em separado.',
    platform: '3DS',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Volante Logitech Nintendo Wii', platform: 'Wii' }),
  candidate({ title: 'Escudo Phantom Hourglass Zelda 170mm', platform: 'Zelda' }),
  candidate({ title: 'Amiibo Link Zelda Nintendo', platform: 'Zelda' }),
  candidate({ title: 'Amiibos nintendo - vários', platform: 'Switch', dealType: 'Bundle' }),
  candidate({ title: 'Amiibos Legend of Zelda BOTW', platform: 'Zelda', dealType: 'Bundle' }),
  candidate({ title: 'Coleção de amiibos (incompleta)', platform: 'Switch', dealType: 'Bundle' }),
  candidate({ title: 'Lote figura Amiibo Nintendo Switch', platform: 'Switch', dealType: 'Bundle' }),
  candidate({ title: 'Pack Amiibo Festival figuras Nintendo Wii U', platform: 'Wii U', dealType: 'Bundle' }),
  candidate({ title: 'Figura Mario 20cm Nintendo Switch', platform: 'Switch' }),
  candidate({ title: 'Expositor para GameBoy', platform: 'Game Boy', dealType: 'Bundle' }),
  candidate({ title: 'Nintendo Switch display stand', platform: 'Switch' }),
  candidate({
    title: '*Novo Selado* Steep X Games Edition Xbox One',
    description: 'Jogo novo e selado para Xbox One. Palavras-chave: Wii 3DS Nintendo Switch PS2.',
    platform: '3DS',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Xbox One jogos e extras',
    description: 'Não inclui jogos PS2.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Xbox One jogos e extras',
    description: 'Não inclui 5 jogos PS2.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Xbox One jogos e extras',
    description: 'PS2: não inclui 5 jogos; apenas Xbox One.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Xbox One consola',
    description: 'Não inclui consola PlayStation 2; apenas Xbox One.',
    platform: 'PS2',
    dealType: 'Single'
  }),
  candidate({
    title: 'Xbox One consola',
    description: 'PlayStation 2 não incluída; a Xbox One funciona perfeitamente.',
    platform: 'PS2',
    dealType: 'Single'
  }),
  candidate({
    title: 'PS3 Slim Desbloqueada 160GB + Extras',
    description: 'Inclui emuladores com 10 jogos PS2 e 10 jogos PS1 para download. A consola PS3 Slim está desbloqueada e a funcionar.',
    platform: 'PS1',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Lote CAIXAS + MANUAIS Game Boy Color e Game Boy Advance', platform: 'GBA', dealType: 'Bundle' }),
  candidate({ title: 'Consola Magicx zero 40', platform: 'DS', dealType: 'Bundle' }),
  candidate({ title: 'Nintendo Nes Carteirinhas e Manual Super Mario 2.', platform: 'NES', dealType: 'Console lead' }),
  candidate({
    title: 'Xbox One consola',
    description: 'Vendo comando para consola PlayStation 2.',
    platform: 'PS2',
    dealType: 'Single'
  })
];

for (const item of rejects) {
  const reason = qualityRejectReason(item);
  assert.ok(reason, `Expected rejection for: ${item.title}`);
  const refined = refineOlxItem(item);
  assert.equal(refined.qualityFilterVersion, QUALITY_FILTER_VERSION);
  assert.equal(isOlxQualityEligible(refined), false, `Expected ineligible result for: ${item.title}`);
  assert.match(refined.verdict, /^REJECT:/);
}

const legitimate = [
  candidate({ title: 'Lote de 7 Jogos Playstation 2', platform: 'PS2', dealType: 'Bundle' }),
  candidate({ title: 'PlayStation 2 +2 comandos +20 jogos', platform: 'PS2', dealType: 'Bundle' }),
  candidate({ title: 'Nintendo Wii sem jogo', platform: 'Wii', dealType: 'Console lead' }),
  candidate({ title: 'PlayStation 2 sem jogo + comando', platform: 'PS2', dealType: 'Console lead' }),
  candidate({ title: 'PlayStation 2 Slim sem jogo', platform: 'PS2', dealType: 'Console lead' }),
  candidate({ title: 'Nintendo Wii usada sem jogo', platform: 'Wii', dealType: 'Console lead' }),
  candidate({
    title: 'Nintendo Wii',
    description: 'Consola em excelente estado, vendida sem jogo.',
    platform: 'Wii',
    dealType: 'Console lead'
  }),
  candidate({
    title: 'PlayStation 2 Slim',
    description: 'Consola em excelente estado, vendida sem jogo.',
    platform: 'PS2',
    dealType: 'Console lead'
  }),
  candidate({ title: 'Pack comando e consola PlayStation 2', platform: 'PS2', dealType: 'Bundle' }),
  candidate({
    title: 'Playstation 2/ acessórios',
    description: 'Consola Playstation 2 com um comando e cabos.',
    platform: 'PS2',
    dealType: 'Single'
  }),
  candidate({
    title: 'Mario Kart Wii + volante',
    description: 'Inclui Mario Kart e volante original.',
    platform: 'Wii',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote de 5 jogos Nintendo Wii',
    description: 'Inclui quatro jogos completos. A quinta caixa é oferta; game not included.',
    platform: 'Wii',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote de jogos PS3 e outros',
    description: 'Inclui cinco jogos PS2: Gran Turismo 4, Tekken 5, God of War, SSX e Burnout.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'PS3 com extras',
    description: 'Inclui consola PlayStation 2 com um comando e cabos.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Xbox One jogos e extras',
    description: 'Não inclui jogo PS2. Inclui jogo PS1.',
    platform: 'PS1',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote caixas + manuais + 3 jogos Game Boy Advance',
    platform: 'GBA',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote caixas + manuais + cartuchos Game Boy Advance',
    platform: 'GBA',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote caixas + manuais + discos PlayStation 2',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Manual + jogo Zelda Nintendo Wii', platform: 'Wii', dealType: 'Bundle' }),
  candidate({
    title: 'Game Boy Advance SP com bateria nova + 3 jogos',
    platform: 'GBA SP',
    dealType: 'Bundle'
  }),
  candidate({ title: 'R4: Ridge Racer Type 4 PS1', platform: 'PS1', dealType: 'Single' }),
  candidate({
    title: 'Manual Samuel Nintendo Switch',
    description: 'Jogo Manual Samuel para Nintendo Switch. Cartucho incluído e em bom estado.',
    platform: 'Switch',
    dealType: 'Single'
  }),
  candidate({
    title: 'Lote de caixas e manuais com consola Game Boy Advance',
    platform: 'GBA',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote de acessórios + consola PlayStation 2',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Pokémon Shield Nintendo Switch', platform: 'Switch', dealType: 'Single' }),
  candidate({ title: 'Animal Crossing: amiibo Festival Wii U', platform: 'Wii U', dealType: 'Single' }),
  candidate({ title: 'Pack Amiibo Festival Nintendo Wii U', platform: 'Wii U', dealType: 'Bundle' }),
  candidate({ title: 'Imagine: Figure Skater Nintendo DS', platform: 'DS', dealType: 'Single' }),
  candidate({
    title: 'Game Boy Color com display IPS',
    description: 'Vendo a minha Game Boy com ecrã IPS novo.',
    platform: 'GBC',
    dealType: 'Console lead'
  }),
  candidate({
    title: 'Lote figura Amiibo + jogo Zelda Nintendo Switch',
    platform: 'Switch',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Lote de 62 cartas Magic: The Gathering em Português',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    title: 'Lote com 100 cartas Magic: The Gathering',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    title: '100 cartas Magic: The Gathering',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    title: 'Lote 500 cartas Magic: The Gathering com caixa para deck',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    title: 'Binder Magic: The Gathering com 100 cartas',
    description: 'Inclui 100 cartas Magic: The Gathering dentro do binder.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    title: 'Lote 500 cartas',
    description: 'Coleção de Magic The Gathering com 500 cartas.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({
    title: 'Lote 500 cartas',
    description: 'Coleção MTG com 500 cartas.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk',
    searchMatches: [{ label: 'Magic Bulk', query: 'magic cartas' }]
  }),
  candidate({ title: 'Suporte Nintendo 64 + jogo Mario Kart 64', platform: 'N64' }),
  candidate({
    title: 'Suporte Nintendo 64 + Mario Kart 64',
    description: 'Inclui Mario Kart 64 original.',
    platform: 'N64'
  }),
  candidate({
    title: 'Pack PS2 + acessórios',
    description: 'O pack contém uma consola PlayStation 2 e dois comandos.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Pack comando PlayStation 2',
    description: 'Inclui uma consola PlayStation 2, compatível com televisores modernos.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Xbox One consola',
    description: 'Não inclui consola PlayStation 2. Inclui consola PlayStation 1 com comando.',
    platform: 'PS1',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Xbox One jogos e extras',
    description: 'PlayStation 2 em bom estado e a funcionar.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Nintendo Wii com jogos', platform: 'Wii', dealType: 'Bundle' }),
  candidate({ title: 'Nintendo Switch + Zelda Breath of the Wild + capa oficial Zelda', platform: 'Switch', dealType: 'Bundle' })
];

for (const item of legitimate) {
  assert.equal(qualityRejectReason(item), null, `Expected listing to survive: ${item.title}`);
  const refined = refineOlxItem(item);
  assert.equal(isOlxQualityEligible(refined), true, `Expected eligible result for: ${item.title}`);
  assert.equal(isOlxReviewEligible(refined), true, `Expected review-eligible result for: ${item.title}`);
  assert.equal(refined.qualityFilterVersion, QUALITY_FILTER_VERSION);
}

const deferred = candidate({
  id: 'deferred',
  title: '',
  platform: 'Unconfirmed',
  dealType: 'Unknown',
  verdict: 'DEFERRED'
});
assert.equal(isOlxQualityEligible(deferred), true);
assert.equal(isOlxReviewEligible(deferred), false);

const accessoryFirst = candidate({ title: 'Suporte Nintendo 64', platform: 'N64' });
assert.match(qualityRejectReason(accessoryFirst), /accessory/i);

const packagingOnly = candidate({
  title: 'Lote caixas + manuais Game Boy Advance',
  platform: 'GBA',
  dealType: 'Bundle'
});
assert.match(qualityRejectReason(packagingOnly), /Packaging\/service/i);

assert.equal(needsOlxReview(null, 4), true);
assert.equal(needsOlxReview({ triageVersion: 4, qualityFilterVersion: QUALITY_FILTER_VERSION }, 4), false);
assert.equal(needsOlxReview({ triageVersion: 4, qualityFilterVersion: QUALITY_FILTER_VERSION - 1 }, 4), true);
assert.equal(needsOlxReview({ triageVersion: 3, qualityFilterVersion: QUALITY_FILTER_VERSION }, 4), true);
assert.equal(needsOlxReview({ triageVersion: 4 }, 4), true);

const existingRejection = refineOlxItem(candidate({
  title: 'Suporte para Nintendo 64',
  platform: 'N64',
  rejectReasons: ['Existing crawler rejection']
}));
assert.ok(existingRejection.rejectReasons.includes('Existing crawler rejection'));
assert.equal(new Set(existingRejection.rejectReasons).size, existingRejection.rejectReasons.length);

console.log('OLX quality classification regression tests passed.');
