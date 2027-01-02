// Listings that never reach Discord, in the digest or in the instant alerts (#26, #36):
// Japanese releases and packaging-only listings (box or manual without the game).
// Also listings whose title says the game is a reproduction (#48).
// Few imports on purpose: the alert workflows check out only a few files.
import { isReproduction } from './listing-text-signals.mjs';

const normalize = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const JAPANESE = /\b(?:jap|japan|japanese|japonais|japonaise|japones|japonesa|japanisch|giapponese|jpn|jp|ntsc\s?j)\b/;
const MANUAL_WORD = /\b(?:handleiding|anleitung|notice|manual|manuale|manuel|manuais|booklet|livret|instructions?)\b/;
const GAME_INCLUDED = /\b(?:com|with|avec|met|mit|con|completo|completa|complete|complet|cib|jogo|jogos|jeu|jeux|game|games|spel|spiel|juego|gioco|scatola)\b|\+/;
const PACKAGING_ONLY = [
  /\b(?:so|apenas|seulement|uniquement|solo|nur|only|alleen)\s+(?:a\s+|la\s+|le\s+|de\s+)?(?:caixas?|manual|manuais|box|boxes|boites?|notice|cajas?|anleitung|handleiding|doos|hoes)\b/,
  /\b(?:caixas?|box|boites?|boitiers?|cajas?|doos)\s+(?:sem|sans|without|sin|ohne|zonder)\s+(?:o\s+|le\s+)?(?:jogo|jeu|game|juego|spiel|spel|cartucho|cartouche)\b/,
  /\b(?:boites?|boitiers?)\s+(?:noires?|grises?|vides?)\b|\bcaixas?\s+vazias?\b|\bempty\s+(?:box|boxes|case|cases)\b|\b(?:box|case)\s+only\b|\blege\s+doos\b/,
];

// «Libretto castlevania», «Inserto originale Gran Turismo 2»: the title opens with the part for sale.
const STARTS_WITH_PART = /^(?:(?:solo|only|just|apenas|so|seulement|nur) )?(?:librett[oi]|insert[oi]?|inserts|jaquettes?|copertin[ae]|folhetos?|booklet|livret|notice)\b/;
const WITH_GAME = /\b(?:com|with|avec|con|e|et|and|y|plus)\s+(?:o |a |le |il |el |the )?(?:jogo|jeu|game|gioco|juego|cartucho|cartouche|cartuccia|cartridge|disco|cd|disque)\b|\b(?:completo|complet|complete)\b/;

export function isJapanese(title) { return JAPANESE.test(normalize(title)); }

export function isPackagingOnly(title) {
  const t = normalize(title);
  if (PACKAGING_ONLY.some((re) => re.test(t))) return true;
  if (STARTS_WITH_PART.test(t) && !WITH_GAME.test(t) && !String(title).includes('+')) return true;
  return MANUAL_WORD.test(t) && !GAME_INCLUDED.test(String(title ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
}

export const isCutListing = (title) => isJapanese(title) || isPackagingOnly(title) || isReproduction(title);
