import assert from 'node:assert/strict';
import {
  OLX_OBSERVED_QUALITY_VERSION,
  observedOlxNeedsReviewRefresh,
  observedOlxRejectReason,
  observedOlxVersionNeedsReviewRefresh,
  refineObservedOlxItem
} from './olx-observed-quality.mjs';

function candidate(overrides = {}) {
  return {
    id: overrides.id ?? 'test',
    title: overrides.title ?? 'Test listing',
    description: overrides.description ?? '',
    platform: overrides.platform ?? 'PS2',
    dealType: overrides.dealType ?? 'Single',
    rejectReasons: overrides.rejectReasons ?? [],
    verdict: 'REVIEW',
    ...overrides
  };
}

for (const item of [
  candidate({ title: 'Caixa jogo Nintendo 64 V Rally 99', platform: 'N64' }),
  candidate({ title: 'Caixa jogo Nintendo Wii Fit Plus', platform: 'Wii' }),
  candidate({ title: 'Pokédex Kanto Geração 1 - Um Clássico Nostálgico', platform: 'Game Boy' }),
  candidate({ title: 'Auriculares Lenovo Xt92 Gamer Bluetooth 5.1 Original - NOVO', platform: 'PS1' }),
  candidate({ title: 'Conversor SCART para HDMI (Full HD 1080p) – Ligar Consolas e VHS à TV Moderna', platform: 'GameCube' }),
  candidate({
    title: 'PS4 - Jogo Driveclub - RESERVADO',
    description: 'Jogo Drive Club para PlayStation 4. Vendo jogos para PS1, PS2, PS3, PS4 e PS5.',
    platform: 'PS1',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'PS4 - GTA 5 - Completo com Manuais + Mapa (Raridade)',
    description: 'Jogo GTA V para PlayStation 4. Vendo jogos para PS1, PS2, PS3, PS4 e PS5.',
    platform: 'PS1',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Consola 20000 jogos Retro (Arcade, Nintendo, PS1, Gameboy, Mega Drive)',
    platform: 'PS1',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Raspberry Pi 4 RetroPie com 10000 jogos NES SNES Mega Drive',
    platform: 'SNES',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Mini PC Batocera Recalbox jogos retro', platform: 'NES', dealType: 'Bundle' }),
  candidate({
    title: 'Cartucho MEGA MASTER Game Adapter para Sega Mega Drive / Genesis',
    platform: 'Mega Drive'
  }),
  candidate({
    title: 'Volante comando Nintendo WII WII U Mario Kart jogo jogos consola NOVO',
    description: 'Acessório volante para comandos da WII ou WII U para jogar Mario Kart.',
    platform: 'Wii U'
  }),
  candidate({
    title: 'Barra sensor infravermelhos comandos WII WIIU nintendo wii jogos NOVO',
    description: 'A barra de sensor infravermelhos é um acessório de substituição para a consola Wii.',
    platform: 'Wii U'
  }),
  candidate({
    title: 'Sensor Motion plus Motionplus Nintendo WII comandos WII Motion Plus NOVO',
    description: 'Sensor Motion Plus para comando Wii. Não inclui jogo nem consola.',
    platform: 'Wii'
  }),
  candidate({
    title: 'Peças para Nintendo switch',
    description: 'Várias peças e componentes para Nintendo Switch.',
    platform: 'Switch'
  }),
  candidate({
    title: 'Suporte de jogos nintendo switch demogorgon',
    description: 'Suporte decorativo para guardar jogos Nintendo Switch.',
    platform: 'Switch'
  }),
  candidate({
    title: 'Revista Playstation 1 anos 90',
    description: 'Revista antiga dedicada à PlayStation.',
    platform: 'PS1'
  }),
  candidate({
    title: 'Base nintendo 3ds',
    description: 'Base de carregamento para Nintendo 3DS.',
    platform: '3DS'
  }),
  candidate({
    title: 'Caderneta/Binder para Cartas (Pokémon, Magic, Invizimals)',
    description: 'A capa apresenta espaço para 396 cartas.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk'
  }),
  candidate({
    title: 'Caixa para Deck Commander MTG - Showcase Mabel',
    description: 'Protege o teu baralho Commander com esta caixa.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk'
  }),
  candidate({
    title: 'Caixa para Cartas de Jogos - Estilo Caixa de Pizza',
    description: 'Caixa vazia para guardar cartas.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk'
  }),
  candidate({
    title: 'Comandos de Colecionador Toyo Ozaki Sega Mega Drive',
    description: 'Dois comandos para a consola Sega Mega Drive.',
    platform: 'Mega Drive'
  }),
  candidate({
    title: 'Wii fit plataforma',
    description: 'Vendo plataforma Wii fit usada da consola wii',
    platform: 'Wii'
  })
]) {
  assert.ok(observedOlxRejectReason(item), `Expected observed OLX rejection for: ${item.title}`);
  const refined = refineObservedOlxItem(item);
  assert.equal(refined.observedQualityVersion, OLX_OBSERVED_QUALITY_VERSION);
  assert.ok(refined.rejectReasons.length > 0);
  assert.match(refined.verdict, /^REJECT:/);
}

const multiConsoleOriginal = candidate({
  title: 'Consolas Nintendo, Sega e PlayStation',
  platform: 'PS2',
  dealType: 'Single'
});
const multiConsole = refineObservedOlxItem(multiConsoleOriginal);
assert.equal(multiConsole.dealType, 'Bundle', 'Plural multi-console listing must not remain classified as a Single.');
assert.equal(multiConsole.rejectReasons.length, 0, 'Potential console lots must remain reviewable.');
assert.equal(observedOlxNeedsReviewRefresh(multiConsoleOriginal, multiConsole), true);

for (const title of [
  'PS2 - Penny Racers - Completo com Manuais',
  'PS2 - Pro Evolution Soccer 3 - Completo com Manuais',
  'PS2 - Medal of Honor Frontline - Completo com Manuais',
  'PS2 - Driv3r - Completo com Manuais'
]) {
  const original = candidate({ title, platform: 'PS2', dealType: 'Bundle' });
  const refined = refineObservedOlxItem(original);
  assert.equal(refined.dealType, 'Single', `Specific single-game title must not remain a Bundle: ${title}`);
  assert.equal(observedOlxNeedsReviewRefresh(original, refined), true);
}

const unitCatalogueOriginal = candidate({
  title: 'Jogos nintendo switch',
  description: 'Jogos usados: Owlboy - 25 euros Moonlighter - 20 euros Nexomon - 15 euros Civilization VI - 15 euros',
  platform: 'Switch',
  dealType: 'Single'
});
const unitCatalogue = refineObservedOlxItem(unitCatalogueOriginal);
assert.equal(unitCatalogue.rejectReasons.length, 0, 'Unit-priced catalogues must remain visible for manual review.');
assert.equal(unitCatalogue.skipAutomatedValuation, true, 'Unit-priced catalogues must not receive a synthetic single-game valuation.');
assert.match(unitCatalogue.valuationSkipReason, /unit pricing/i);
assert.equal(observedOlxNeedsReviewRefresh(unitCatalogueOriginal, unitCatalogue), true);

assert.equal(
  observedOlxVersionNeedsReviewRefresh(
    { triageVersion: 4, qualityFilterVersion: 2 },
    unitCatalogueOriginal,
    unitCatalogue
  ),
  false,
  'Introducing observed-quality state must migrate legacy seen items without reopening the queue.'
);
assert.equal(
  observedOlxVersionNeedsReviewRefresh(
    { triageVersion: 4, qualityFilterVersion: 2, observedQualityVersion: OLX_OBSERVED_QUALITY_VERSION - 1 },
    unitCatalogueOriginal,
    unitCatalogue
  ),
  true,
  'A later observed-policy version change may selectively reopen a materially changed listing.'
);
assert.equal(
  observedOlxVersionNeedsReviewRefresh(
    { triageVersion: 4, qualityFilterVersion: 2, observedQualityVersion: OLX_OBSERVED_QUALITY_VERSION },
    unitCatalogueOriginal,
    unitCatalogue
  ),
  false,
  'Current observed-policy state must never reopen a listing solely because refinement is material.'
);

const compactEuroCatalogue = refineObservedOlxItem(candidate({
  title: 'Jogos Nintendo Switch',
  description: 'Owlboy 25€; Moonlighter 20€; Nexomon 15€',
  platform: 'Switch'
}));
assert.equal(compactEuroCatalogue.skipAutomatedValuation, true,
  'Compact euro prices like 25€ must also identify a unit-priced catalogue.');

const explicitUnitCatalogue = refineObservedOlxItem(candidate({
  title: 'Jogos PlayStation 2 originais preço unitário',
  description: 'Contacte para saber o preço de cada jogo.',
  platform: 'PS2'
}));
assert.equal(explicitUnitCatalogue.skipAutomatedValuation, true);

for (const item of [
  candidate({ title: 'Jogo Nintendo 64 V Rally 99 com caixa', platform: 'N64' }),
  candidate({
    title: 'Caixa jogo Nintendo 64 V Rally 99',
    description: 'Inclui o jogo original e caixa.',
    platform: 'N64'
  }),
  candidate({ title: 'Pokémon Yellow - Game Boy Color', platform: 'GBC' }),
  candidate({ title: 'R4: Ridge Racer Type 4 PS1', platform: 'PS1' }),
  candidate({ title: 'Consola Nintendo Wii', platform: 'Wii', dealType: 'Console lead' }),
  candidate({ title: 'Jogo SingStar PS2 + auriculares', platform: 'PS2', dealType: 'Bundle' }),
  candidate({ title: 'Jogo GameCube + conversor SCART HDMI', platform: 'GameCube', dealType: 'Bundle' }),
  candidate({
    title: 'Lote de jogos PS3 e outros',
    description: 'Inclui cinco jogos PS2: Gran Turismo 4, Tekken 5, God of War, SSX e Burnout.',
    platform: 'PS2',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Comando Wii + 2 jogos',
    description: 'Inclui Mario Kart Wii e Wii Sports.',
    platform: 'Wii',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Binder Magic com 200 cartas',
    description: 'Inclui 200 cartas MTG dentro do binder.',
    platform: 'Magic Bulk',
    dealType: 'Magic bulk'
  }),
  candidate({
    title: 'Jogo Mario Kart Wii + volante',
    description: 'Inclui o jogo original e o volante.',
    platform: 'Wii',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Wii Fit + plataforma + jogo',
    description: 'Inclui plataforma Balance Board e jogo Wii Fit.',
    platform: 'Wii',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Jogo Wii Sports Resort + Sensor Motion Plus',
    description: 'Inclui jogo original Wii Sports Resort e Sensor Motion Plus.',
    platform: 'Wii',
    dealType: 'Bundle'
  }),
  candidate({
    title: 'Consola Nintendo Switch avariada para peças ou reparação',
    description: 'Consola completa que não liga; vendida inteira para reparar.',
    platform: 'Switch',
    dealType: 'Console lead'
  }),
  candidate({
    title: 'Jogo Nintendo Switch + suporte de jogos',
    description: 'Inclui um jogo físico e um suporte decorativo.',
    platform: 'Switch',
    dealType: 'Bundle'
  }),
  candidate({ title: 'Base Wars NES', description: 'Jogo original NES.', platform: 'NES' })
]) {
  assert.equal(observedOlxRejectReason(item), null, `Legitimate control must not be rejected: ${item.title}`);
}

const normalGameOriginal = candidate({
  title: 'Jogo Nintendo Switch Shadow Labyrinth',
  description: 'Jogo novo.',
  platform: 'Switch'
});
const normalGame = refineObservedOlxItem(normalGameOriginal);
assert.notEqual(normalGame.skipAutomatedValuation, true, 'A concrete single game must remain eligible for automated valuation.');
assert.equal(observedOlxNeedsReviewRefresh(normalGameOriginal, normalGame), false,
  'A policy version bump alone must not reopen unchanged OLX listings.');

console.log('Observed OLX quality and valuation-integrity regression tests passed.');
