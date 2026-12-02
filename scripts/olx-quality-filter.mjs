import { olxRegionPreferenceRejectReason } from './olx-region-preference.mjs';

export const QUALITY_FILTER_VERSION = 5;

const GAME_MEDIA_SIGNAL = /\b(?:jogo|jogos|jeu|jeux|cartuchos?|cartridges?|discos?|discs?|cd|dvd)\b|\bgames?\b(?!\s+(?:boy|cube)\b)/;
const INCLUDED_MEDIA_SIGNAL = /\b\d+\s*(?:jogos?|games?|jeux?|cartuchos?|cartridges?|discos?|discs?)\b|(?:[+&,;/]|\b(?:com|with|inclui|includes?|contem)\b)\s*(?:\d+\s*)?(?:jogos?|games?|jeux?|cartuchos?|cartridges?|discos?|discs?)\b/;
const BUNDLE_TITLE_SIGNAL = /\b(lote|lot|pack|bundle|conjunto|varios jogos|varias jogos|plusieurs jeux|\d+\s*(?:jogos|games|jeux))\b/;
export const SUPPORTED_TITLE_PLATFORM = /\b(game\s*cube|gamecube|playstation\s*(?:1|2|one)|ps[12]|psx|nes|nintendo entertainment system|snes|super nintendo|nintendo\s*64|n64|game\s*boy(?:\s*(?:color|colour|advance(?:\s*sp)?))?|gameboy(?:\s*(?:color|colour|advance(?:\s*sp)?))?|gba(?:\s*sp)?|gbc|nintendo\s*ds|nds|\bds\b|3ds|wii(?:\s*u)?|nintendo\s*switch|\bswitch\b|mega\s*drive|genesis|master\s*system|mega[\s-]*cd|sega\s*cd|sega\s*saturn|dreamcast)\b/;
export const UNSUPPORTED_TITLE_PLATFORM = /\b(psp|ps\s*vita|playstation\s*vita|ps3|playstation\s*3|ps4|playstation\s*4|ps5|playstation\s*5|xbox(?:\s*(?:360|one|series\s*[xs]))?|(?:jogo|game)\s+(?:de\s+)?pc|pc\s+(?:game|gaming))\b/;
const DISC_DRIVE_SIGNAL = /\b(?:leitor(?:\s+de)?\s+discos?|disc\s+drive|optical\s+drive)\b/;
const ACCESSORY_SIGNAL = /\b(cabo|cable|comando|controlador(?:es)?|controller|joystick|adaptador|adapter|transformador|power\s*supply|memory\s*card|cartao\s+de\s+memoria|suporte|stand|expositor|display|acessorios?|accessories|volante|steering\s*wheel|carcacas?|shells?|housings?|baterias?|batter(?:y|ies)|estojos?|capas?|leitor(?:\s+de)?\s+discos?|disc\s+drive|optical\s+drive)\b/;
const MEDIA_ACCESSORY_CONTEXT = /\b(?:adaptador|adapter|suporte|stand|estojo|case|storage)\s+(?:(?:de|para|for)\s+)?(?:cartuchos?|cartridges?|discos?|discs?)\b/;
const GAME_PURPOSE_ACCESSORY_CONTEXT = /\b(?:cabo|cable|comando|controller|joystick|adaptador|adapter|transformador|power\s*supply|memory\s*card|cartao\s+de\s+memoria|suporte|stand|expositor|display|acessorios?|accessories|volante|steering\s*wheel)\b[^,;:+&/]{0,32}\b(?:para|for|compativel\s+com|compatible\s+with)\s+(?:o\s+|a\s+|os\s+|as\s+)?(?:jogos?|games?|jeux?)\b/;
const MAGIC_SIGNAL = /\b(magic(?:\s*:\s*the gathering|\s+the gathering)?|mtg)\b/;
const CARD_COLLECTION_SIGNAL = /\b(cartas|cards|cartes|lote|lot|bulk|colecao|collection|coleccion|binder|pasta|caixa|box)\b/;
const OFFER_TITLE_SIGNAL = /\b(?:jogos?|games?|jeux?|consolas?|consoles?|lote|lot|pack|bundle|colecao|collection|cartuchos?|cartridges?|discos?|discs?)\b/;

export function normalizeOlxText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Establish identity from listing-owned evidence. Search terms are deliberately
 * absent: discovery provenance may explain how an ad was found, never what it is.
 */
export function identifyOlxTarget(item, inferFromText) {
  const title = titleText(item);
  const category = normalizeOlxText(item?.category ?? item?.structuredCard?.category);
  const titleConflict = merchandiseOnlyTitle(title) || genericAccessoryTitle(item) || cloneHardwareTitle(title);
  const titleTarget = titleConflict ? null : inferFromText(title);
  if (titleTarget) return {
    identifiedTarget: titleTarget,
    identificationConfidence: 'high',
    identificationEvidence: 'title'
  };

  const categoryTarget = !titleConflict && OFFER_TITLE_SIGNAL.test(title) ? inferFromText(category) : null;
  if (categoryTarget) return {
    identifiedTarget: categoryTarget,
    identificationConfidence: 'medium',
    identificationEvidence: 'structured-card'
  };

  // Retain the weak observation for auditing, but never promote it to identity.
  const descriptionTarget = !titleConflict && OFFER_TITLE_SIGNAL.test(title)
    ? inferFromText(normalizeOlxText(item?.description))
    : null;
  return {
    identifiedTarget: null,
    identificationConfidence: descriptionTarget ? 'low' : 'none',
    identificationEvidence: descriptionTarget ? 'description-only' : null,
    ...(descriptionTarget && { unconfirmedTarget: descriptionTarget })
  };
}

export function needsOlxReview(seenEntry, triageVersion) {
  return !seenEntry
    || seenEntry.triageVersion !== triageVersion
    || seenEntry.qualityFilterVersion !== QUALITY_FILTER_VERSION;
}

function contentText(item) {
  return normalizeOlxText(`${item?.title ?? ''} ${item?.description ?? ''}`);
}

function titleText(item) {
  return normalizeOlxText(item?.title);
}

function hasMagicSearch(item) {
  return Array.isArray(item?.searchMatches) && item.searchMatches.some((match) => match?.label === 'Magic Bulk');
}

function isMagicText(text) {
  return MAGIC_SIGNAL.test(text);
}

function titleIdentifiesMagicCards(title) {
  if (/\b(?:mtg|magic\s*:\s*the gathering|magic\s+the gathering)\b/.test(title)) return true;
  if (!isMagicText(title)) return false;
  return !/\b(?:nba|basketball|basquetebol)\b/.test(title)
    && !/\borlando\s+magic\b/.test(title);
}

function titleLooksLikeCardLot(title) {
  return CARD_COLLECTION_SIGNAL.test(title);
}

function descriptionIdentifiesMagicCards(item) {
  const description = normalizeOlxText(item?.description);
  if (!description) return false;

  // Description-only matches must identify the TCG explicitly. Bare "Magic"
  // is too ambiguous here (for example NBA cards mentioning "Magic's Moment").
  const magic = '(?:magic(?:\\s*:\\s*the gathering|\\s+the gathering)|mtg)';
  const cards = '(?:cartas|cards|cartes|lote|lot|bulk|colecao|collection|coleccion|binder|pasta|caixa|box)';
  return new RegExp(`\\b${magic}\\b.{0,48}\\b${cards}\\b|\\b${cards}\\b.{0,48}\\b${magic}\\b`).test(description);
}

function isCapacityQuantity(text, matchIndex) {
  const before = text.slice(Math.max(0, matchIndex - 96), matchIndex).trimEnd();
  return /(?:\bcapacidade(?:\s+(?:maxima|aproximada))?(?:\s+(?:para|de))?|\bcapacity(?:\s+(?:maximum|max|approximate))?(?:\s+(?:for|of))?|\b(?:serve|ideal)\s+para\s+(?:guardar|armazenar)|\b(?:guardar|armazenar|store)|\bcabe[m]?|\bholds?|\bfits?|\b(?:para|for))(?:\s+(?:ate|up\s+to|aproximadamente|approximately|cerca\s+de|around|about))?\s*[:=\-]?\s*$/.test(before);
}

function explicitCardQuantity(text) {
  let max = 0;
  const patterns = [
    /\b(\d{1,5})\s*(?:cartas|cards|cartes)\b/g,
    /\b(?:cartas|cards|cartes)\s*[:x-]?\s*(\d{1,5})\b/g
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      if (isCapacityQuantity(text, match.index ?? 0)) continue;
      max = Math.max(max, Number(match[1]) || 0);
    }
  }
  return max;
}

function strongMagicBulkEvidence(item) {
  const text = contentText(item);
  if (explicitCardQuantity(text) >= 50) return true;
  if (/\b(?:bulk|centenas|hundreds|milhares|thousands)\b/.test(text)) return true;
  const collection = '(?:lote|lot|colecao|collection|coleccion)';
  const cards = '(?:cartas|cards|cartes)';
  return new RegExp(`\\b${collection}\\b.{0,48}\\b${cards}\\b|\\b${cards}\\b.{0,48}\\b${collection}\\b`).test(text);
}

function substantialMagicBulk(item) {
  const title = titleText(item);
  const text = contentText(item);
  if (explicitCardQuantity(text) >= 50) return true;
  if (/\b(bulk|binder|pasta|centenas|hundreds|milhares|thousands)\b/.test(text)) return true;
  if (/\b(caixa|box)\b.*\b(cartas|cards|cartes|magic|mtg)\b/.test(title)) return true;
  if (/\b(colecao|collection|coleccion)\b.*\b(cartas|cards|cartes|magic|mtg)\b/.test(title)) return true;
  if (/\b(colecao de cartas|collection de cartes|collection of cards|edicao completa)\b/.test(text)) return true;
  return false;
}

function cloneHardwareTitle(title) {
  return /\b(game\s*stick|gamestick|r36s|g5\s*game\s*box|magicx|anbernic|powkiddy|miyoo|everdrive|ez[ -]?flash|raspberry\s*pi|retropie|batocera|recalbox|r4(?:i|\s+(?:card|cartao))|(?:card|cartao)\s+r4)\b/.test(title)
    || /\br4\b.{0,32}\b(?:nintendo\s+)?(?:ds|3ds)\b/.test(title)
    || /\b(?:consola|console)\s+retro\b.*\b\d{3,}\s*(?:jogos|games|jeux)\b/.test(title)
    || /\bmini\s*arcade\b.*\b\d{3,}\s*(?:jogos|games|jeux)\b/.test(title)
    || /\bmini\s*nes\b.*\b\d{3,}\s*(?:jogos|games|jeux)\b/.test(title);
}

function magicAccessoryTitle(title) {
  return /\b(organizador|organizer|deck\s*box|deckbox|caixa\s+para\s+deck|binder|pasta|folder|sleeves?|capas?\s+de\s+protecao|protetor|protector|playmat|tapete|storage)\b/.test(title);
}

function titleOffersConsoleHardware(title) {
  const offer = /(?:^|(?:[+&/,;-]|\b(?:com|with|e|and|inclui|includes?|contem)\b)\s*)(?:uma?\s+)?(?:consola|console)\b/.exec(title);
  return Boolean(offer && !consoleMentionIsNegatedOrCompatibilityOnly(title, offer));
}

function modelLedConsoleWithAccessory(title, accessoryIndex) {
  const platform = SUPPORTED_TITLE_PLATFORM.exec(title);
  if (!platform || accessoryIndex <= platform.index + platform[0].length) return false;

  const prefix = title.slice(0, platform.index).trim();
  if (prefix && !/^(?:nintendo|sony|sega)$/.test(prefix)) return false;

  const between = title.slice(platform.index + platform[0].length, accessoryIndex);
  return /[+&/]|\b(?:com|with|inclui|includes?|contem|con)\b/.test(between);
}

function titleOffersModelLedConsole(title) {
  const platform = SUPPORTED_TITLE_PLATFORM.exec(title);
  if (!platform) return false;

  const prefix = title.slice(0, platform.index).trim();
  if (prefix && !/^(?:nintendo|sony|sega)$/.test(prefix)) return false;

  const tail = title.slice(platform.index + platform[0].length).trim();
  if (!tail) return true;
  if (/\b(?:apenas|so|somente|only)\s+(?:(?:a|o|the)\s+)?(?:caixa|box|manual)\b/.test(tail)) return false;
  if (/^(?:caixa|box|manual)\b/.test(tail)) return false;
  if (/\b(?:sem|without)\s+(?:jogo|game)\b/.test(tail)) return true;
  if (ACCESSORY_SIGNAL.test(tail)) return false;
  return true;
}

function titleHasGameMedia(title) {
  const withoutPlatformCd = title.replace(/\b(?:mega[\s-]*cd|sega\s*cd)\b/g, ' ');
  return GAME_MEDIA_SIGNAL.test(withoutPlatformCd);
}

function packagingOnlyText(text) {
  return /\b(?:apenas|so|somente)\s+(?:a\s+)?(?:caixa|box|manual)\b|\bonly\s+(?:the\s+)?(?:box|manual)\b|\b(?:jogo|game|disco|disc|cartucho|cartridge)\s+(?:nao\s+incluid[oa]|not\s+included)\b|\bsem\s+(?:jogo|game|disco|disc|cartucho|cartridge)\b/.test(text);
}

function descriptionSaysPackagingOnly(item) {
  const description = normalizeOlxText(item?.description);
  return Boolean(description) && packagingOnlyText(description);
}

function descriptionExplicitlyExcludesConsole(item) {
  const description = normalizeOlxText(item?.description);
  if (!description) return false;
  return /\b(?:consola|console)\s+(?:nao\s+(?:incluid[ao]s?|acompanha|inclui|vendid[ao]s?)|not\s+included)\b|\bsem\s+(?:a\s+)?(?:consola|console)\b/.test(description);
}

function descriptionSaysAllMediaExcluded(item) {
  const description = normalizeOlxText(item?.description);
  if (!description) return false;
  return /\b(?:nenhum[ao]?\s+(?:jogos?|games?|discos?|discs?|cartuchos?|cartridges?)\s+(?:incluid[oa]s?|included)|(?:jogos?|games?|discos?|discs?|cartuchos?|cartridges?)\s+(?:nao\s+incluid[oa]s?|not\s+included)\s+(?:em\s+)?nenhum[ao]?|sem\s+nenhum[ao]?\s+(?:jogos?|games?|discos?|discs?|cartuchos?|cartridges?)|no\s+(?:games?|discs?|cartridges?)\s+included|(?:game|disc|cartridge)\s+not\s+included\s+in\s+any)\b/.test(description);
}

function titleSaysPackagingOnly(item) {
  const title = titleText(item);
  return Boolean(title) && packagingOnlyText(title);
}

function titleIncludesMedia(item) {
  return INCLUDED_MEDIA_SIGNAL.test(titleText(item));
}

function serviceOrPackagingOnly(item) {
  const title = titleText(item);
  if (/\b(?:impressao|imprimir|reproducao)(?:\s+de)?\s+capas?\b/.test(title)) return true;
  if (/^(?:(?:lote|lot)\s+(?:de\s+)?)?(?:folhetos?|leaflets?|livretos?)\b/.test(title)) return true;

  const offersConsole = titleOffersConsoleHardware(title);
  const offersModelLedConsole = titleOffersModelLedConsole(title);
  const titlePackagingOnly = titleSaysPackagingOnly(item);
  const descriptionPackagingOnly = descriptionSaysPackagingOnly(item);
  const descriptionExcludesConsole = descriptionExplicitlyExcludesConsole(item);
  const allMediaExcluded = descriptionSaysAllMediaExcluded(item);
  if (descriptionPackagingOnly && descriptionExcludesConsole) return true;
  if (allMediaExcluded && !offersConsole && !offersModelLedConsole) return true;
  if (titlePackagingOnly && !offersConsole && !offersModelLedConsole) return true;
  if (descriptionPackagingOnly && !offersConsole && !offersModelLedConsole && !titleIncludesMedia(item)) return true;
  if (offersConsole || offersModelLedConsole || titleIncludesMedia(item)) return false;

  const boxesAndManuals = /^(?:(?:lote|lot|pack|conjunto)\s+(?:de\s+)?)?(?:\d+\s+)?(?:caixas?|boxes?)\b.*\b(?:manuais?|manuals?)\b/.test(title)
    || /\b(?:caixas?|boxes?)\s*[+&/]\s*(?:manuais?|manuals?)\b/.test(title);
  if (boxesAndManuals) return true;

  const manualLed = /^(?:um\s+)?(?:manuais?|manuals?)\b/.test(title);
  if (manualLed) {
    const explicitManualPackaging = /^(?:um\s+)?(?:manuais?|manuals?)\s+(?:de\s+)?(?:instrucoes?|instructions?|jogo|game)\b/.test(title);
    if (explicitManualPackaging) return true;
    return !descriptionConfirmsIncludedNamedGame(item);
  }

  const boxLed = /^(?:uma?\s+)?(?:caixas?|boxes?)\b/.test(title);
  return boxLed && descriptionSaysPackagingOnly(item);
}

function merchandiseOnlyTitle(title) {
  const explicitMerchandise = /\b(?:figuras?|figures?|figurines?|bonecos?)\b/.test(title);
  if (/\bamiibo\s+festival\b/.test(title) && !explicitMerchandise) return false;
  const physicalContext = /\b(?:\d+(?:[.,]\d+)?\s*(?:mm|cm)|\d+\s*x\s*\d+\s*(?:mm|cm)|replica|decorativo|decorative|parede|wall|cosplay|funko|pvc|vinyl|vinil|colecionavel|collectible)\b/.test(title);
  const physicalShield = /\b(?:escudo|shield)\b/.test(title) && physicalContext;
  const amiiboMerchandise = /^(?:nintendo\s+)?amiibos?\b/.test(title)
    || /\b(?:figuras?|figures?|figurines?|bonecos?)\s+amiibos?\b/.test(title)
    || /\b(?:colecao|collection|coleccion|lote|lot|pack|conjunto)\s+(?:de\s+)?amiibos?\b/.test(title);
  const merchandiseLead = /^(?:poster|figura|figure|figurine|peluche|plush|porta[- ]?chaves|keychain|caneca|mug|mealheiro|piggy\s*bank|t-shirt|camisola)\b/.test(title);
  const merchandiseWord = /\b(poster|figura|figure|figurine|peluche|plush|porta[- ]?chaves|keychain|caneca|mug|mealheiro|piggy\s*bank|t-shirt|camisola)\b/.test(title);
  const otherMerchandise = merchandiseLead || (merchandiseWord && physicalContext);
  return (physicalShield || amiiboMerchandise || otherMerchandise)
    && !titleHasGameMedia(title)
    && !titleOffersConsoleHardware(title);
}

function consoleMentionIsNegatedOrCompatibilityOnly(description, match) {
  const before = description.slice(Math.max(0, match.index - 40), match.index);
  if (/\b(?:nao|nem|not)\s+(?:inclui|includes?|contem|acompanha|tem|has)\s*(?:uma?\s+)?$/.test(before)) return true;
  const context = description.slice(match.index, match.index + match[0].length + 72);
  const negated = /\b(?:nao\s+(?:incluid[ao]s?|acompanha|inclui|vendid[ao]s?)|not\s+included|sem\s+(?:consola|console))\b/.test(context);
  if (negated) return true;

  const explicitlyOffered = /\b(?:vendo|inclui|includes?|tenho|contem|has)\b/.test(match[0]);
  return !explicitlyOffered
    && /\b(?:apenas\s+|only\s+)?(?:compativel|compatible)(?:\s+(?:com|with))?\b/.test(context);
}

function descriptionOffersConsole(item) {
  const description = normalizeOlxText(item?.description);
  if (!description) return false;

  const offer = /(?:^|[.!?]\s+)(?:(?:vendo|inclui|tenho|contem)\s+|(?:(?:o|a|the)\s+)?(?:pack|lote|bundle|conjunto)\s+(?:inclui|contem|has|includes)\s+)?(?:uma?\s+)?(?:consola|console)\b/.exec(description);
  if (offer && !consoleMentionIsNegatedOrCompatibilityOnly(description, offer)) {
    return true;
  }

  const platformAtStart = SUPPORTED_TITLE_PLATFORM.exec(description);
  if (!platformAtStart || platformAtStart.index !== 0) return false;
  const clauseEnd = description.search(/[;.!?]/);
  const platformClause = description.slice(0, clauseEnd === -1 ? description.length : clauseEnd);
  if (/\b(?:nao|not)\s+(?:incluid[ao]s?|included|acompanha|vendid[ao]s?)\b/.test(platformClause)) return false;
  return /\b(?:funciona|a funcionar|testad[oa]|bom estado|boa condicao|liga)\b/.test(platformClause);
}

function inclusionMatchIsNegated(description, matchIndex, matchText = '') {
  const before = description.slice(Math.max(0, matchIndex - 48), matchIndex);
  if (/\b(?:nao|nem|not)\s+(?:inclui|includes?|contem|acompanha|vendo|tenho)\b/.test(matchText)) return true;
  return /\b(?:nao|nem|not)\s+(?:inclui|includes?|contem|acompanha|vendo|tenho)\b[^.!?]{0,24}$/.test(before)
    || /\b(?:nao|nem|not)\s+$/.test(before);
}

function inclusionMatchIsVirtualMedia(description, matchIndex) {
  const clauseStart = Math.max(
    description.lastIndexOf('.', matchIndex),
    description.lastIndexOf(';', matchIndex),
    description.lastIndexOf('!', matchIndex),
    description.lastIndexOf('?', matchIndex)
  ) + 1;
  const followingBoundary = description.slice(matchIndex).search(/[.!?;]/);
  const clauseEnd = followingBoundary === -1 ? description.length : matchIndex + followingBoundary;
  const clause = description.slice(clauseStart, clauseEnd);
  return /\b(?:emuladores?|emulators?|downloads?|descarregaveis?|digitais?|digital|instalad[oa]s?|installed)\b/.test(clause);
}

function descriptionHasAssociatedSupportedMedia(description) {
  const media = '(?:jogo|jogos|game|games|jeu|jeux|cartuchos?|cartridges?|discos?|discs?|cd|dvd)';
  const platform = `(?:${SUPPORTED_TITLE_PLATFORM.source})`;
  const inclusion = '(?:inclui|includes?|contem|acompanha|vendo|tenho)';
  const count = '(?:\\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)';
  const inclusionPatterns = [
    new RegExp(`\\b${inclusion}\\b[^.!?]{0,64}\\b${media}\\b[^.!?]{0,40}${platform}`, 'g'),
    new RegExp(`\\b${inclusion}\\b[^.!?]{0,64}${platform}[^.!?]{0,40}\\b${media}\\b`, 'g')
  ];
  for (const pattern of inclusionPatterns) {
    for (const match of description.matchAll(pattern)) {
      if (!inclusionMatchIsNegated(description, match.index ?? 0, match[0])
          && !inclusionMatchIsVirtualMedia(description, match.index ?? 0)) return true;
    }
  }

  const otherPatterns = [
    new RegExp(`\\b${count}\\s+${media}\\b.{0,40}${platform}`, 'g'),
    new RegExp(`${platform}.{0,40}\\b${count}\\s+${media}\\b`, 'g'),
    new RegExp(`\\b${media}\\b\\s+${platform}\\s*:`, 'g')
  ];
  for (const pattern of otherPatterns) {
    for (const match of description.matchAll(pattern)) {
      if (!inclusionMatchIsNegated(description, match.index ?? 0, match[0])
          && !inclusionMatchIsVirtualMedia(description, match.index ?? 0)) return true;
    }
  }
  return false;
}

function descriptionHasAssociatedSupportedConsole(description) {
  const platform = `(?:${SUPPORTED_TITLE_PLATFORM.source})`;
  const patterns = [
    new RegExp(`\\b(?:consola|console)\\b[^.!?]{0,24}${platform}`, 'g'),
    new RegExp(`${platform}[^.!?]{0,24}\\b(?:consola|console)\\b`, 'g')
  ];

  for (const pattern of patterns) {
    for (const match of description.matchAll(pattern)) {
      if (UNSUPPORTED_TITLE_PLATFORM.test(match[0])) continue;
      const console = /\b(?:consola|console)\b/.exec(match[0]);
      if (!console) continue;
      const consoleMatch = { 0: console[0], index: (match.index ?? 0) + console.index };
      const clauseBeforeConsole = description.slice(
        Math.max(0, description.lastIndexOf('.', consoleMatch.index) + 1),
        consoleMatch.index
      );
      const accessoryTargetsConsole = new RegExp(
        `${ACCESSORY_SIGNAL.source}[^.!?;]{0,32}\\b(?:para|for|compativel\\s+com|compatible\\s+with)\\s*$`
      ).test(clauseBeforeConsole);
      if (accessoryTargetsConsole) continue;
      if (!consoleMentionIsNegatedOrCompatibilityOnly(description, consoleMatch)) return true;
    }
  }
  return false;
}

function descriptionConfirmsSupportedTarget(item) {
  const description = normalizeOlxText(item?.description);
  if (!description || !SUPPORTED_TITLE_PLATFORM.test(description)) return false;

  if (descriptionHasAssociatedSupportedMedia(description)) return true;
  return descriptionHasAssociatedSupportedConsole(description) || descriptionOffersConsole(item);
}

function namedGameTokens(item) {
  const title = titleText(item);
  const platform = SUPPORTED_TITLE_PLATFORM.exec(title);
  if (!platform) return [];

  const titleSegments = [
    title.slice(0, platform.index),
    title.slice(platform.index + platform[0].length)
  ];
  for (const segment of titleSegments) {
    const gameName = segment
      .replace(new RegExp(SUPPORTED_TITLE_PLATFORM.source, 'g'), ' ')
      .replace(new RegExp(UNSUPPORTED_TITLE_PLATFORM.source, 'g'), ' ')
      .replace(/\b(?:lote|lot|pack|bundle|conjunto|nintendo|sony|sega)\b/g, ' ')
      .replace(/[+&/,:;-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!gameName || ACCESSORY_SIGNAL.test(gameName)) continue;

    const tokens = gameName.split(' ').filter((token) => token.length >= 3 && !/^(?:com|the|and|para|for|de|do|da)$/.test(token)).slice(0, 2);
    if (tokens.length) return tokens;
  }
  return [];
}

function descriptionConfirmsNamedGame(item) {
  const description = normalizeOlxText(item?.description);
  if (!description) return false;

  const tokens = namedGameTokens(item);
  if (!tokens.length) return false;

  const descriptionWords = new Set(description.split(/[^a-z0-9]+/).filter(Boolean));
  return tokens.every((token) => descriptionWords.has(token));
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function descriptionOffersNamedGame(item) {
  const description = normalizeOlxText(item?.description);
  if (!description || descriptionSaysPackagingOnly(item)) return false;

  const tokens = namedGameTokens(item);
  if (!tokens.length) return false;

  const namePattern = tokens.map(escapeRegex).join('[^.!?]{0,24}');
  const offer = new RegExp(`\\b(?:inclui|includes?|contem|acompanha|vendo|selling|sell)\\b([^.!?]{0,64})\\b${namePattern}\\b`).exec(description);
  if (!offer) return false;
  return !/\b(?:compativel|compatible|apenas|so|somente|only)\b/.test(offer[0])
    && !ACCESSORY_SIGNAL.test(offer[0]);
}

function descriptionConfirmsIncludedNamedGame(item) {
  const description = normalizeOlxText(item?.description);
  return Boolean(description)
    && !descriptionSaysPackagingOnly(item)
    && GAME_MEDIA_SIGNAL.test(description)
    && descriptionConfirmsNamedGame(item);
}

function genericAccessoryTitle(item) {
  const title = titleText(item);
  const mediaIsAccessoryContext = MEDIA_ACCESSORY_CONTEXT.test(title)
    || DISC_DRIVE_SIGNAL.test(title)
    || GAME_PURPOSE_ACCESSORY_CONTEXT.test(title);
  if (titleHasGameMedia(title) && !mediaIsAccessoryContext) return false;

  const accessory = ACCESSORY_SIGNAL.exec(title);
  if (!accessory) return false;

  const consoleNoun = /\b(?:consola|console)\b/.exec(title);
  if (consoleNoun
      && consoleNoun.index < accessory.index
      && !consoleMentionIsNegatedOrCompatibilityOnly(title, consoleNoun)) return false;
  if (titleOffersConsoleHardware(title)
      || modelLedConsoleWithAccessory(title, accessory.index)
      || descriptionOffersConsole(item)
      || descriptionConfirmsIncludedNamedGame(item)
      || descriptionOffersNamedGame(item)) return false;

  return true;
}

function unsupportedPlatformOnly(item) {
  const title = titleText(item);
  return UNSUPPORTED_TITLE_PLATFORM.test(title)
    && !SUPPORTED_TITLE_PLATFORM.test(title)
    && !descriptionConfirmsSupportedTarget(item);
}

export function qualityRejectReason(item) {
  const title = titleText(item);
  const regionReason = olxRegionPreferenceRejectReason(item);
  if (regionReason) return regionReason;

  if (cloneHardwareTitle(title)) return 'Clone/emulation hardware is not a retro collectible target';
  if (/^(?:baterias?|batter(?:y|ies))\b/.test(title)) return 'Standalone battery, not a game/lot/console lead';
  if (unsupportedPlatformOnly(item)) return 'Unsupported platform is explicit in the listing title';
  if (serviceOrPackagingOnly(item)) return 'Packaging/service listing, not a game or console lot';
  if (merchandiseOnlyTitle(title)) return 'Merchandise/non-game listing';

  if (item?.platform === 'Zelda NES' && !/\bzelda\b/.test(title)) {
    return 'False Zelda NES match: Zelda appears only in description/boilerplate';
  }

  if (item?.platform === 'Magic Bulk') {
    const titleHasMagic = titleIdentifiesMagicCards(title);
    const cardLotWithMagicDetail = titleLooksLikeCardLot(title) && descriptionIdentifiesMagicCards(item);
    if (!titleHasMagic && !cardLotWithMagicDetail) {
      return hasMagicSearch(item)
        ? 'False Magic match: search hit is not a Magic card lot'
        : 'False Magic match from unrelated description text';
    }
    const strongBulk = strongMagicBulkEvidence(item);
    if (magicAccessoryTitle(title) && !strongBulk) return 'Magic accessory, not a card collection';
    if (!substantialMagicBulk(item)) return 'Magic lot is too small/unclear to count as bulk collection';
  }

  if (genericAccessoryTitle(item)) return 'Standalone accessory, not a game/lot/console lead';

  if (item?.dealType === 'Console lead'
      && /\bcarteirinhas?\b/.test(title)
      && /\bmanual\b/.test(title)
      && !titleHasGameMedia(title)) {
    return 'Manual/packaging listing misclassified as a console lead';
  }

  return null;
}

export function trueBundleSignal(item) {
  const text = contentText(item);
  if (/\b(lote|lot|pack|bundle|conjunto|varios jogos|varias jogos|plusieurs jeux)\b/.test(text)) return true;
  if (/\b\d+\s*(?:jogos|games|jeux)\b/.test(text)) return true;
  if (/\b(consola|console)\b/.test(text) && /\b(jogos|games|jeux)\b/.test(text)) return true;
  return false;
}

export function refineOlxItem(item) {
  const reason = qualityRejectReason(item);
  if (reason) {
    const rejectReasons = [...new Set([...(item?.rejectReasons ?? []), reason])];
    return {
      ...item,
      verdict: `REJECT: ${rejectReasons.join('; ')}`,
      rejectReasons,
      qualityFilterVersion: QUALITY_FILTER_VERSION
    };
  }

  if (item?.dealType === 'Bundle' && !trueBundleSignal(item)) {
    return {
      ...item,
      dealType: 'Single',
      dealScore: Math.max(0, Number(item?.dealScore ?? 0) - 60),
      qualityFilterVersion: QUALITY_FILTER_VERSION
    };
  }

  return { ...item, qualityFilterVersion: QUALITY_FILTER_VERSION };
}

export function isOlxQualityEligible(item) {
  return !Array.isArray(item?.rejectReasons) || item.rejectReasons.length === 0;
}

export function isOlxReviewEligible(item) {
  return isOlxQualityEligible(item) && item?.platform !== 'Unconfirmed';
}
