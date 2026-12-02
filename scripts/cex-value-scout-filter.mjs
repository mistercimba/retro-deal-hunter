import { normalizeTitle } from './pricecharting.mjs';

const GAME_CATEGORY_PLATFORM = new Map([
  ['playstation jogos', 'PS1'],
  ['playstation1 jogos', 'PS1'],
  ['ps1 jogos', 'PS1'],
  ['playstation2 jogos', 'PS2'],
  ['playstation2 raridades', 'PS2'],
  ['nes jogos', 'NES'],
  ['snes jogos', 'SNES'],
  ['super nes jogos', 'SNES'],
  ['super nintendo jogos', 'SNES'],
  ['nintendo 64 jogos', 'N64'],
  ['gamecube jogos', 'GameCube'],
  ['gamecube raridades', 'GameCube'],
  ['wii jogos', 'Wii'],
  ['wii raridades', 'Wii'],
  ['wii u jogos', 'Wii U'],
  ['switch jogos', 'Switch'],
  ['gameboy jogos', 'Game Boy'],
  ['game boy jogos', 'Game Boy'],
  ['gameboy color jogos', 'GBC'],
  ['game boy color jogos', 'GBC'],
  ['gameboy advance jogos', 'GBA'],
  ['game boy advance jogos', 'GBA'],
  ['gba jogos', 'GBA'],
  ['ds jogos', 'DS'],
  ['nintendo ds jogos', 'DS'],
  ['3ds jogos', '3DS'],
  ['nintendo 3ds jogos', '3DS']
]);

export const CEX_GAME_CATEGORY_ALLOWLIST = Object.freeze([...GAME_CATEGORY_PLATFORM.keys()]);

const PERIPHERAL_SIGNAL = /\b(?:controller|controlador|comando|gamepad|joy-?con|joystick|horipad|fight\s*stick|arcade\s*stick|steering\s*wheel|volante|charger|carregador|charging\s*(?:dock|station|cable)|power\s*supply|adaptador|adapter|cable|cabo|headset|auscultadores|microphone|microfone|camera|c[aâ]mara|sensor|memory\s*card|cart[aã]o\s+de\s+mem[oó]ria|accessor(?:y|ies)|acess[oó]rios?|stand|suporte|dock)\b/i;
const HARDWARE_SIGNAL = /\b(?:console|consola|handheld|hardware)\b/i;
const GAME_MEDIA_SIGNAL = /\b(?:game\b(?!\s*(?:boy|cube)\b)|jogo|jeu|disc|disco|dvd|cartridge|cartucho)\b/i;
// CeX rarity games may name a bundled (or missing) cable/microphone in the
// edition itself. Those are not accessory listings if they carry game grading
// (manual/box or Perfeito) and have no other accessory-product identity.
const GAME_BUNDLE_ACCESSORY_SIGNAL = /\b(?:no cable|sem cabo|link cable outerbox|c microphone|c microfone)\b/i;
const GAME_GRADING_SIGNAL = /\b(?:manual caixa|perfeito)\b/i;
const ACCESSORY_PRODUCT_SIGNAL = /\b(?:controller|controlador|comando|gamepad|joy con|joystick|steering wheel|volante|headset|auscultadores|camera|camara|sensor|memory card|cartao de memoria|charger|carregador|adapter|adaptador|dock|stand|suporte)\b|^(?:official )?(?:link cable|cable|microphone|microfone)\b/i;

export function platformForCexGameCategory(category) {
  return GAME_CATEGORY_PLATFORM.get(normalizeTitle(category)) ?? null;
}

export function isAllowedCexGameCategory(category) {
  return platformForCexGameCategory(category) !== null;
}

/**
 * Conservative pre-PriceCharting guard for CeX scout rows.
 *
 * Live CeX rows are accepted only from an explicit game-category allowlist, so
 * controller/accessory/console categories cannot enter the scout merely because a
 * platform name appears in the category. The title guard remains as defence in
 * depth for peripherals accidentally catalogued inside an allowed game category.
 */
export function isCexScoutGameCandidate(item = {}) {
  const category = item.categoryName ?? item.categoryFriendlyName ?? null;
  if (category && !isAllowedCexGameCategory(category)) return false;

  const title = normalizeTitle(item.boxName ?? item.title ?? '');
  if (!title) return false;
  if (HARDWARE_SIGNAL.test(title) && !GAME_MEDIA_SIGNAL.test(title)) return false;
  if (!PERIPHERAL_SIGNAL.test(title)) return true;
  if (GAME_MEDIA_SIGNAL.test(title)) return true;
  // Preserve genuine boxed game variants describing an optional accessory.
  return Boolean(category && isAllowedCexGameCategory(category))
    && GAME_BUNDLE_ACCESSORY_SIGNAL.test(title)
    && GAME_GRADING_SIGNAL.test(title)
    && !ACCESSORY_PRODUCT_SIGNAL.test(title);
}
