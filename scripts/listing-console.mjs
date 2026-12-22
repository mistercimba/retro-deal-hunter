// Which consoles a listing text names, and which console a marketplace search asks for.
// Pure text rules: no network, no files.
import { normalize } from './targets/vinted-text.mjs';

const CONSOLES = [
  ['gba', /\bgba\b|\bgame ?boy ?advance\b/], ['gbc', /\bgbc\b|\bgame ?boy ?colou?r\b/], ['gb', /\bgb\b|\bgame ?boy\b(?! ?(?:advance|colou?r))/],
  ['3ds', /\b(?:new )?[23]ds\b/], ['ds', /\bn?ds\b/], ['wiiu', /\bwii ?u\b/], ['wii', /\bwii\b(?! ?u\b)/], ['switch', /\bswitch\b/],
  ['gc', /\bgame ?cube\b|\bngc\b/], ['n64', /\bn64\b|\bnintendo 64\b/], ['snes', /\bsnes\b|\bsuper nintendo\b|\bsuper nes\b/],
  ['nes', /(?<!super )\bnes\b|\bnintendo entertainment system\b/],
  ['ps2', /\bps ?2\b|\bplay ?station ?2\b/], ['ps3', /\bps ?3\b|\bplay ?station ?3\b/], ['ps4', /\bps ?4\b|\bplay ?station ?4\b/], ['ps5', /\bps ?5\b|\bplay ?station ?5\b/],
  ['ps1', /\bps ?1\b|\bpsx\b|\bps ?one\b|\bplay ?station\b(?! ?(?:[2-5]|portable|vita))/], ['psp', /\bpsp\b|\bplay ?station portable\b/], ['vita', /\bvita\b/],
  ['md', /\bmega ?drive\b|\bgenesis\b/], ['sms', /\bmaster ?system\b/], ['gg', /\bgame ?gear\b/], ['dc', /\bdreamcast\b/], ['saturn', /\bsaturn\b/],
  ['megacd', /\bmega ?cd\b|\bsega cd\b/], ['xbox', /\bxbox\b/], ['pc', /\bpc\b|\bcd ?rom\b/],
];

export function consolesIn(text) {
  const clean = normalize(text).replace(/[^a-z0-9]+/g, ' ');
  return new Set(CONSOLES.filter(([, pattern]) => pattern.test(clean)).map(([key]) => key));
}

/** The console words that belong to the game's own title («Wii Sports») prove nothing. */
export function consoleVerdict(target, text) {
  const own = consolesIn(target.title);
  const named = consolesIn(text);
  if (named.has(target.platform)) return 'confirmed';
  return [...named].some((key) => !own.has(key)) ? 'other' : 'unknown';
}

// A shop search for a console family also returns its neighbours («game boy» finds Game Boy Color games).
const SEARCH_FAMILY = Object.freeze({ gb: ['gbc', 'gba'], ds: ['3ds'], wii: ['wiiu'] });

/** The consoles that the searches which found a listing were looking for. */
export function searchedConsoles(searches) {
  const keys = new Set();
  for (const search of searches ?? []) {
    for (const key of consolesIn(search)) [key, ...(SEARCH_FAMILY[key] ?? [])].forEach((k) => keys.add(k));
  }
  return keys;
}
