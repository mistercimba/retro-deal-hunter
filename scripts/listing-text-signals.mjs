// What a listing says about itself, read from its title and description (#48).
// Deterministic, no AI, no network, no imports: the alert workflows check out only a few files.
//
// authenticity: is it a reproduction?
//   'repro'     — the text says so (repro, "fabricados actualmente", cardmod, "jogo não original"…);
//   'uncertain' — the seller says it may be one;
//   'original'  — the seller says the game is original (a claim, never a proof);
//   'unstated'  — the text does not say.
// completeness: 'New', 'CIB', 'BoxedNoManual', 'Loose' or null when the text does not say.

const fold = (text) => String(text ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[’`´]/g, "'").replace(/&/g, ' + ').replace(/[ \t]+/g, ' ');

// Sellers often end with a pitch for their other listings, which says nothing about this one.
const OTHER_LISTINGS = /(?:\b(?:vejam?|ver|visitem?|visita|consultem?|mira|mirad|voir|regardez|see|check)\b[^.\n]{0,40}\b(?:outros? (?:anuncios?|artigos?)|otros (?:anuncios?|articulos?)|autres (?:annonces|articles)|other (?:listings?|items?)|perfil|profil|profile)\b|\b(?:tambem tenho|tenho (?:tambem|mais|outros)|tengo (?:mas|otros)|j'ai d'autres)\b)/;
const ownText = (title, description) => {
  const body = fold(description);
  const cut = body.search(OTHER_LISTINGS);
  return `${fold(title)}\n${cut >= 0 ? body.slice(0, cut) : body}`;
};

const PACKAGING = /\b(?:caixas?|capas?|cajas?|caratulas?|box|boxes|case|cases|cover|covers|boites?|boitiers?|jaquettes?|scatol[ae]|custodi[ae]|doos|doosje|hoes|estojos?|manua(?:l|is|le|li|les)|manuels?|notices?|livrets?|booklets?|inserts?|insercao|folhetos?|etiquetas?|autocolantes?|stickers?|labels?|etiquettes?|fourreaux?)\b/;
const ACCESSORY = /\b(?:comandos?|controllers?|controladores?|manettes?|mandos?|carregador(?:es)?|cargador(?:es)?|chargers?|chargeurs?|cabos?|cables?|carcacas?|carcasas?|coques?|shell|scocca|bateria|pilha|ecra|nunchuk|transformador|adaptador)\b/;
const GAME = /\b(?:jogos?|cartuchos?|cassetes?|jeux?|cartouches?|juegos?|games?|cartridges?|carts?|gioc(?:o|hi)|cartucc(?:ia|e)|spiele?|modul(?:e)?|spel|spellen|discos?|discs?|cds?|copias?)\b/;

const REPRO = /\b(?:repros?|reproduct(?:ion|ions)|reproduc(?:ao|oes|cion|ciones)|riproduzion[ei]|reproduktion(?:en)?|reproductie|replicas?|repliques?|bootlegs?|fakes?|counterfeits?|contrafac(?:ao|oes)|contrafeit[oa]s?|contrefacons?|falsificac(?:ao|oes|ion)|cart(?:e|ridge)?[ -]?mod(?:e|s)?|card[ -]?mods?|homebrew|fan[ -]?made)\b/g;
// "Reprodução de filmes", "reprodução contínua": playing media, not copying a game.
const PLAYBACK = /^\s*(?:de\s+)?(?:filmes?|videos?|musicas?|audio|dvds?|mp3|multimedia|continua|na tv|en tv)\b/;
const MADE_TODAY = /\b(?:(?:de )?fabricac(?:ao|ion) (?:actual|atual|recente|reciente|moderna|nova|nueva)|(?:fabricad|cread|feit|hech)[oa]s? (?:actualmente|atualmente|recentemente|recientemente|hoje em dia)|fabrication (?:actuelle|recente))\b/;
const PIRATED = /\b(?:(?:jogos?|cartuchos?|discos?|cds?|juegos?|copias?)\s+(?:copiad[oa]s?|piratas?|pirateados?|gravad[oa]s?)|copias? (?:em|en|de) (?:dvds?|cds?|jogos?|juegos?|seguranca))\b|\((?:copias?|piratas?)\)/;
// On Nintendo cartridges official compilations stop at 4 games; "7 in 1", "369 en 1" are bootlegs.
// Mega Drive ("Mega Games 6 in 1") and Switch ("30 in 1") have official ones.
const MULTICART_PLATFORM = /\b(?:game ?boy|gameboy\w*|gba|gbc|s?nes|super nintendo|famicom|nintendo ds|nds)\b/;
const OFFICIAL_MULTICART_PLATFORM = /\b(?:switch|mega ?drive)\b/;
const MULTICART = /\b(\d{1,4})\s?(?:jeux|games|jogos|juegos|giochi)?\s?(?:en|in|em)\s?(?:1|un|uno|one)\b/;
const NOT_ORIGINAL = /\b(?:nao|no|not|pas|non|niet|kein)\s+(?:(?:e|es|is|sao|son|are|sont|est|um|uma|un|une|an?)\s+){0,2}(?:original(?:e|es|en|s)?|originais|originaux|officiel(?:le)?s?|oficia(?:l|is|les)|genuin[oae]s?|genuine|autentic[oa]s?)\b/g;
const ORIGINAL = /\b(?:original(?:e|es|s)?|originais|originaux|orijinal|authenti(?:c|que|ques|k)|autentic[oaie]s?|genuin[oae]s?|genuine|echt)\b/g;

const NEGATION = /\b(?:nao|no|not|pas|non|sem|sin|sans|senza|without|never|nunca|jamais|nem|ni|aucune?|nenhuma?|ninguna?|kein[e]?|geen)\b(?:[\s/]+[\w']+){0,3}[\s/]*$/;
const DOUBT = /\b(?:possive(?:l|is)|posibles?|possibles?|podem? ser|pode ser|puede ser|may be|might be|nao sei|no se si|je ne sais pas|not sure|sem garantia de)\b/;

const clauseAt = (text, index, length) => {
  const before = text.slice(0, index);
  const start = Math.max(...['.', ',', ';', '!', '?', '\n', '(', ')', ':', '•', '|'].map((mark) => before.lastIndexOf(mark))) + 1;
  const rest = text.slice(index + length);
  const stop = rest.search(/[.,;!?\n():•|]/);
  return { before: text.slice(start, index), after: stop >= 0 ? rest.slice(0, stop) : rest, following: rest };
};

/** True when the clause is about the box, the manual or an accessory and not about the game. */
const aboutSomethingElse = ({ before, after }) => {
  const other = (part) => PACKAGING.test(part) || ACCESSORY.test(part);
  if (GAME.test(before)) return false;
  if (other(before)) return true;
  return other(after) && !GAME.test(after);
};

function matches(text, pattern) {
  return [...text.matchAll(pattern)].map((match) => ({ word: match[0], ...clauseAt(text, match.index, match[0].length) }));
}

export function listingAuthenticity(title, description = '') {
  const text = ownText(title, description);
  let uncertain = false;
  let packagingRepro = false;
  let evidence = null;

  for (const hit of matches(text, REPRO)) {
    if (PLAYBACK.test(hit.following) || NEGATION.test(hit.before)) continue;
    if (aboutSomethingElse(hit)) { packagingRepro = true; continue; }
    if (DOUBT.test(hit.before)) { uncertain = true; continue; }
    evidence ??= hit.word;
  }
  for (const hit of matches(text, NOT_ORIGINAL)) {
    if (aboutSomethingElse(hit)) { packagingRepro = true; continue; }
    // "Não original" alone may be about anything on the photo: only a named game counts.
    if (GAME.test(hit.before)) evidence ??= hit.word;
  }
  evidence ??= text.match(MADE_TODAY)?.[0] ?? text.match(PIRATED)?.[0] ?? null;
  const multicart = text.match(MULTICART);
  if (multicart && Number(multicart[1]) >= 5 && MULTICART_PLATFORM.test(text)
    && !OFFICIAL_MULTICART_PLATFORM.test(text)) evidence ??= multicart[0];

  if (evidence) return { status: 'repro', evidence, packagingRepro };
  if (uncertain) return { status: 'uncertain', evidence: null, packagingRepro };
  const claimed = matches(text, ORIGINAL).some((hit) => !NEGATION.test(hit.before) && !aboutSomethingElse(hit));
  return { status: claimed ? 'original' : 'unstated', evidence: null, packagingRepro };
}

export const isReproduction = (title, description = '') =>
  ['repro', 'uncertain'].includes(listingAuthenticity(title, description).status);

const SEALED = /\b(?:selad[oa]|lacrad[oa]|sealed|precintad[oa]|sigillat[oa]|scellee?|sous blister|por abrir|nunca abert[oa]|unopened)\b/g;
const BOX = '(?:caixas?|caixinha|estojos?|cajas?|estuches?|box|boxes|case|boites?|boitiers?|scatol[ae]|custodi[ae]|doos|doosje|ovp)';
const MANUAL = '(?:manua(?:l|ls|is|le|les|li)|manuels?|livro de instrucoes|instrucoes|instrucciones|notices?|livrets?|booklets?|librett[oi]|istruzioni|anleitung|handleiding|boekje)';
const ARTICLE = "(?:(?:a|o|os|la|le|el|su|sua|the|its|any|de|qualquer|nem|ni)\\s+)?";
const WITHOUT = '(?:sem|sin|sans|senza|ohne|zonder|without|no|falta(?:m)?|missing|manque|nao (?:tem|inclui|traz|vem com)|no (?:tiene|incluye))';
const NO_BOX = new RegExp(`\\b${WITHOUT}\\s+${ARTICLE}(?:${MANUAL}\\s+(?:nem|ni|e|y|et|o|ou|or|and)\\s+${ARTICLE})?${BOX}\\b|\\b${BOX}\\s+(?:nao|no|not|non)\\s+(?:esta\\s+)?(?:inclu\\w+|fornecid\\w+)`);
const NO_MANUAL = new RegExp(`\\b${WITHOUT}\\s+${ARTICLE}(?:${BOX}\\s+(?:nem|ni|e|y|et|o|ou|or|and)\\s+${ARTICLE})?${MANUAL}\\b`);
const HAS_BOX = new RegExp(`\\b${BOX}\\b(?!\\s*(?:de |d')?(?:\\w+ )?(?:protet|protec|protection|envio|envoi|musica|reemplazo|substituicao|generic|transparente|custom|cust[ou]miz|nao |no |non ))`);
const HAS_MANUAL = new RegExp(`\\b${MANUAL}\\b`);
const COMPLETE = /\b(?:complet[oa]?|complete|cib)\b/;
const ONLY_GAME = /\b(?:loose|en loose|(?:so|apenas|somente|solo|solamente|only|nur|alleen|uniquement|seulement|just)\s+(?:o\s+|a\s+|el\s+|la\s+|le\s+|the\s+)?(?:jogo|cartucho|cassete|disco|cd|juego|cartouche|jeu|cartridge|cart|disc|game|gioco|cartuccia|modul|spiel|cassette|spel)|(?:cartouche|jeu|cartucho|cartuccia|disque|cd)\s+(?:seule?|solto|suelto|sol[oa])|(?:cart|cartridge|disc|disk|game|card)\s+only|vendue? seule?)\b/;
// "Vendo cartucho do jogo…" with no box mentioned anywhere: only the cartridge is offered.
const NAMES_CARTRIDGE = /\b(?:cartucho|cartouche|cartuccia|cartridge)\b/;

/** Read only for a single game: in a lot, "com caixa" may be about one of the games. */
export function listingCompleteness(title, description = '') {
  const text = ownText(title, description);
  const titleText = fold(title);
  if (matches(text, SEALED).some((hit) => !NEGATION.test(hit.before))) return 'New';
  const noBox = NO_BOX.test(text);
  const noManual = NO_MANUAL.test(text);
  const box = !noBox && HAS_BOX.test(text);
  const manual = !noManual && HAS_MANUAL.test(text);
  if (noBox || ONLY_GAME.test(titleText) || (ONLY_GAME.test(text) && !box)) return 'Loose';
  // A home-made box is never worth the price of a complete game.
  if (listingAuthenticity(title, description).packagingRepro) return null;
  if (box && noManual) return 'BoxedNoManual';
  if (COMPLETE.test(titleText) && !noManual) return 'CIB';
  if (box && (manual || COMPLETE.test(text))) return 'CIB';
  if (COMPLETE.test(text) && manual) return 'CIB';
  if (!box && !manual && !COMPLETE.test(text) && NAMES_CARTRIDGE.test(text)) return 'Loose';
  return null;
}

const COMPLETENESS_LABEL = Object.freeze({
  New: 'Novo, selado',
  CIB: 'Completo',
  BoxedNoManual: 'Com caixa, sem manual',
  Loose: 'Só o jogo, sem caixa'
});

/** One line for the alert, e.g. "Só o jogo, sem caixa · diz ser original". */
export function listingTextLine({ completeness = null, authenticity = 'unstated', descriptionRead = false } = {}) {
  const state = COMPLETENESS_LABEL[completeness] ?? 'Não diz se está completo';
  const origin = authenticity === 'original' ? 'diz ser original' : '⚠️ não diz se é original';
  return `${state} · ${origin}${descriptionRead ? '' : ' (só li o título)'}`;
}
