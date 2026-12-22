import assert from 'node:assert/strict';
import { dealType, inferPlatform, looksLikeConsoleTitle, productTargetPriority, queryIdentityEvidence, shouldReject } from './search-olx.mjs';
import { identifyOlxTarget, qualityRejectReason } from './olx-quality-filter.mjs';

function listing(title, price = 20, description = '') {
  return { title, description, price };
}

for (const title of [
  'PS2 - World Super Police',
  'PS2 - Alpine Racer 3',
  'PS2 - Batman Begins',
  'PS2 - Aqua Teen Hunger Force'
]) {
  const item = listing(title);
  const platform = inferPlatform(item);
  assert.equal(platform, 'PS2', `Expected PS2 platform for: ${title}`);
  assert.equal(looksLikeConsoleTitle(title, platform), false, `Expected game rather than console hardware: ${title}`);
  assert.equal(dealType(item, platform), 'Single', `Expected single game classification for: ${title}`);
}

for (const [title, platform] of [
  ['Sega Master System - Bank Panic', 'Master System'],
  ['Nintendo Wii - We Dance', 'Wii']
]) {
  const item = listing(title);
  assert.equal(inferPlatform(item), platform);
  assert.equal(looksLikeConsoleTitle(title, platform), false, `Expected individual game: ${title}`);
  assert.equal(dealType(item, platform), 'Single');
}

for (const title of ['PlayStation 2', 'PlayStation 2 Slim', 'Nintendo Wii', 'PlayStation 2 + comando']) {
  const item = listing(title);
  const platform = inferPlatform(item);
  assert.equal(looksLikeConsoleTitle(title, platform), true, `Expected console hardware control: ${title}`);
  assert.equal(dealType(item, platform), 'Console lead', `Expected console lead control: ${title}`);
}

const standaloneAccessory = listing('Comando PlayStation 2');
assert.equal(inferPlatform(standaloneAccessory), null, 'accessory compatibility must not become product identity');
assert.equal(looksLikeConsoleTitle(standaloneAccessory.title, 'PS2'), false);
assert.equal(dealType(standaloneAccessory, 'PS2'), 'Single');

const gameCubeGame = listing('GameCube - Mario Kart Double Dash');
assert.equal(inferPlatform(gameCubeGame), 'GameCube');
assert.equal(dealType(gameCubeGame, 'GameCube'), 'Single');

const jogoOnHardwareCapablePlatform = listing('Jogo Game Boy Advance SP - Mario vs. Donkey Kong');
assert.equal(looksLikeConsoleTitle(jogoOnHardwareCapablePlatform.title, 'GBA SP'), false,
  'A Jogo-led title is a game even when the inferred platform can also denote hardware.');
assert.equal(dealType(jogoOnHardwareCapablePlatform, 'GBA SP'), 'Single');

const singularWithSellerBoilerplate = listing(
  'Jogo Nintendo DS Pokémon Ranger',
  25,
  'Tenho outros jogos e consolas nos meus anúncios.'
);
assert.equal(dealType(singularWithSellerBoilerplate, 'DS'), 'Single',
  'A singular named game must not become a bundle from plural seller boilerplate.');

assert.equal(dealType(listing('Jogo Nintendo DS + 4 jogos'), 'DS'), 'Bundle',
  'Explicit multi-game evidence remains a bundle.');
assert.equal(dealType(listing('Nintendo Wii + 2 jogos'), 'Wii'), 'Bundle',
  'A genuine console-plus-games listing remains a bundle.');

const explicitPsp = listing('Jogo PSP LocoRoco', 12, 'Encontrado na pesquisa Nintendo DS jogos.');
assert.equal(inferPlatform(explicitPsp), null,
  'An explicit unsupported PSP title must beat a weaker DS description/search inference.');

for (const title of ['FIFA 14 PSP', 'PES 2014 PSP']) {
  assert.equal(inferPlatform(listing(title, 10, 'Jogos Nintendo DS e PS2 disponíveis.')), null,
    `Explicit PSP title must remain unsupported: ${title}`);
}

const pcGame = listing(
  'Jogo PC - Pirates of the Caribbean: The Legend of Jack Sparrow',
  10,
  'Veja também os meus jogos para GameCube e outras consolas retro.'
);
assert.equal(inferPlatform(pcGame), null, 'Explicit PC title must override description-only console context');
assert.match(
  qualityRejectReason({ ...pcGame, platform: 'GameCube', dealType: 'Single', rejectReasons: [] }),
  /Unsupported platform/,
  'The quality pass must reject an explicit PC title misclassified as a supported console'
);

// Real provenance regressions: neither a collector query nor description
// keywords are allowed to manufacture the offered product's identity.
const piggyBank = listing('Mealheiro The Legend of Zelda Link Nintendo', 15, 'Ideal para fãs de jogos Nintendo Switch.');
assert.equal(inferPlatform(piggyBank), null, 'the Zelda piggy-bank must not inherit Switch from its description');

const genericConsole = listing('Video game consola', 35, 'Nintendo Switch com muitos jogos incluídos.');
assert.deepEqual(identifyOlxTarget(genericConsole, (text) => /switch/.test(text) ? 'Switch' : null), {
  identifiedTarget: null,
  identificationConfidence: 'low',
  identificationEvidence: 'description-only',
  unconfirmedTarget: 'Switch'
});
assert.equal(inferPlatform(genericConsole), null, 'generic console title plus description-only platform stays unconfirmed');

const switchGame = listing('Super Mario Odyssey Nintendo Switch');
assert.equal(inferPlatform(switchGame), 'Switch');
assert.deepEqual(queryIdentityEvidence([
  { label: 'Zelda', query: 'zelda jogo nintendo', priority: 150 },
  { label: 'Switch', query: 'switch mario', priority: 80 }
], switchGame.title, 'Switch'), [{
  label: 'Switch', query: 'switch mario', overlapTerms: ['switch', 'mario'], confidenceBonus: 5
}], 'a Switch game returned by a Zelda search keeps Switch identity and ignores Zelda priority');

const explicitCollectorGame = listing('The Legend of Zelda NES cartucho');
assert.equal(inferPlatform(explicitCollectorGame), 'NES');
assert.equal(queryIdentityEvidence([
  { label: 'NES', query: 'jogos nes', priority: 60 }
], explicitCollectorGame.title, 'NES')[0].confidenceBonus, 5,
'title-explicit collector games retain aligned query evidence and its bounded bonus');

function priority(title, dealType, searchMatches) {
  const identifiedTarget = inferPlatform(listing(title));
  const matched = queryIdentityEvidence(searchMatches, title, identifiedTarget);
  return productTargetPriority({ identifiedTarget, identificationConfidence: 'high', dealType, title }, matched);
}
assert.equal(priority('The Legend of Zelda NES cartucho', 'Single', [{ label: 'NES', query: 'jogos nes', priority: 999 }]), 65);
assert.equal(priority('Lote jogos GameCube', 'Bundle', [{ label: 'Bundle', query: 'lote gamecube', priority: 1 }]), 85);
assert.equal(priority('Consola PlayStation 2 Slim', 'Console lead', [{ label: 'Console Lead', query: 'consola ps2', priority: 1 }]), 70);
assert.equal(priority('Lote jogos Dreamcast', 'Bundle', [{ label: 'Sega', query: 'jogos dreamcast', priority: 999 }]), 75);
assert.equal(priority('Zelda Wind Waker GameCube', 'Single', [{ label: 'Zelda', query: 'zelda jogo nintendo', priority: 999 }]), 85,
  'Zelda, lots and consoles carry only the priority of their platform (#42)');
assert.equal(priority('Super Mario Odyssey Nintendo Switch', 'Single', [{ label: 'Zelda', query: 'zelda jogo nintendo', priority: 999 }]), 40,
  'ordinary Switch products must not inherit collector priority from a Zelda result page');

// Magic is no longer a search target (#19): a Magic card lot has no supported platform.
const magicBulkLot = listing('Lote 65 Cartas Magic The Gathering');
assert.equal(inferPlatform(magicBulkLot), null, 'retired Magic target is not an OLX identity');
assert.deepEqual(shouldReject(magicBulkLot, inferPlatform(magicBulkLot)), ['Supported platform not confirmed from listing content'],
  'a Magic card lot is rejected like any listing without a supported platform');

console.log('OLX game/console classification regression tests passed.');
