import assert from 'node:assert/strict';
import {
  CEX_GAME_CATEGORY_ALLOWLIST,
  isAllowedCexGameCategory,
  isCexScoutGameCandidate,
  platformForCexGameCategory
} from './cex-value-scout-filter.mjs';

assert.ok(CEX_GAME_CATEGORY_ALLOWLIST.length >= 20, 'Game category allowlist should explicitly cover supported retro platforms.');

for (const [category, platform] of [
  ['PS1 Jogos', 'PS1'],
  ['Playstation2 Jogos', 'PS2'],
  ['NES Jogos', 'NES'],
  ['Super Nintendo Jogos', 'SNES'],
  ['Super NES Jogos', 'SNES'],
  ['Nintendo 64 Jogos', 'N64'],
  ['GameCube Jogos', 'GameCube'],
  ['GameCube Raridades', 'GameCube'],
  ['Wii Raridades', 'Wii'],
  ['Wii-U Jogos', 'Wii U'],
  ['Switch Jogos', 'Switch'],
  ['Game Boy Color Jogos', 'GBC'],
  ['GameBoy Advance Jogos', 'GBA'],
  ['Game Boy Advance Jogos', 'GBA'],
  ['GBA Jogos', 'GBA'],
  ['Nintendo DS Jogos', 'DS'],
  ['Nintendo 3DS Jogos', '3DS']
]) {
  assert.equal(platformForCexGameCategory(category), platform, `Expected allowlisted category ${category} to map to ${platform}.`);
  assert.equal(isAllowedCexGameCategory(category), true);
}

for (const category of [
  'Super NES Acessórios',
  'Super NES Consolas',
  'Switch Comandos',
  'Playstation2 Comandos',
  'Playstation2 Acessórios',
  'PS1 Acessórios',
  'GameCube Acessórios',
  'Nintendo 64 Consolas',
  'Game Boy Color Consolas',
  'GBA Consolas',
  'GBA Acessórios',
  'Switch Consolas',
  'Switch 2 Comandos',
  'Switch 2 Acessorios',
  'Switch 2 Consolas',
  'Switch 2 Jogos'
]) {
  assert.equal(isAllowedCexGameCategory(category), false, `Non-supported/non-game category must be excluded: ${category}`);
  assert.equal(platformForCexGameCategory(category), null);
}

assert.equal(isCexScoutGameCandidate({
  categoryName: 'Switch Comandos',
  boxName: 'Hori Nintendo Switch Wired Horipad Turbo - Zelda'
}), false, 'Canonical Hori Zelda controller regression must be excluded by category.');

for (const boxName of [
  'Hori Nintendo Switch Wired Horipad Turbo - Zelda',
  'Nintendo Switch Pro Controller',
  'PS2 DualShock Controller',
  'Game Boy Advance Charger',
  'GameCube Memory Card',
  'Nintendo 64 Console'
]) {
  assert.equal(isCexScoutGameCandidate({ categoryName: 'GameCube Jogos', boxName }), false,
    `Peripheral/hardware title must still be rejected inside an allowed game category: ${boxName}`);
}

assert.equal(isCexScoutGameCandidate({
  categoryName: 'Wii Raridades',
  boxName: 'Fire Emblem – Radiant Dawn, + Manual, Caixa'
}), true, 'CeX Wii Raridades titles must not be discarded by category filtering.');

assert.equal(isCexScoutGameCandidate({
  categoryName: '3DS Jogos',
  boxName: 'The Legend of Zelda: A Link Between Worlds'
}), true);
assert.equal(isCexScoutGameCandidate({
  categoryName: 'Playstation2 Raridades',
  boxName: 'Rule of Rose'
}), true);

for (const boxName of [
  'Legend of Zelda: Four Sword Adventures (No Cable), + Manual, Caixa',
  'Legend of Zelda: Four Sword Adventures (No Cable), Sem Manual, Caixa',
  'Legend of Zelda: Four Swords+Offic. Link Cable/OuterBox/Manual, Caixa',
  'Mario Party 6 c/Microphone, Outer-Box, + Manual, Caixa'
]) {
  assert.equal(isCexScoutGameCandidate({ categoryName: 'GameCube Raridades', boxName }), true,
    `Graded game bundle must be retained despite accessory wording: ${boxName}`);
}

for (const boxName of [
  'GameCube Link Cable Adapter, Perfeito',
  'Nintendo GameCube Controller (No Cable), Perfeito',
  'Official Link Cable/OuterBox, Perfeito'
]) {
  assert.equal(isCexScoutGameCandidate({ categoryName: 'GameCube Raridades', boxName }), false,
    `Real accessory must remain rejected: ${boxName}`);
}
console.log('CeX Value Scout category/peripheral filter tests passed.');
await import('./test-cex-gba-category-alias.mjs');
await import('./test-cex-value-scout-pagination.mjs');
