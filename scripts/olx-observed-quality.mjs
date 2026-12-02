import { normalizeOlxText } from './olx-quality-filter.mjs';

export const OLX_OBSERVED_QUALITY_VERSION = 6;

function titleText(item) {
  return normalizeOlxText(item?.title);
}

function descriptionText(item) {
  return normalizeOlxText(item?.description);
}

function explicitGameSignal(text) {
  return /\b(?:jogo|jogos|game|games|jeu|jeux)\b/.test(text);
}

function boxLedGamePackaging(item) {
  const title = titleText(item);
  if (!/^(?:uma?\s+)?caixa\s+(?:(?:do|de)\s+)?jogo\b/.test(title)) return false;

  const combined = `${title} ${descriptionText(item)}`;
  // Do not suppress a seller who explicitly says the actual game is included.
  return !/\b(?:jogo\s+(?:original\s+)?incluid[oa]|inclui\s+(?:o\s+)?jogo|com\s+(?:o\s+)?jogo|\+\s*jogo)\b/.test(combined);
}

function pokedexMerchandise(item) {
  const title = titleText(item);
  if (!/\bpokedex\b/.test(title)) return false;
  // A title explicitly presented as a game should be left to the normal game classifier.
  return !explicitGameSignal(title);
}

function accessoryLedNoise(item) {
  const title = titleText(item);
  const description = descriptionText(item);
  const combined = `${title} ${description}`;

  // Preserve bundles where the title explicitly says actual games/cards are included.
  const includesGameMedia = /\b(?:com|with|inclui|includes?|contem|e)\s+(?:\d+\s*)?(?:jogos?|games?)\b|\+\s*(?:\d+\s*)?(?:jogos?|games?)\b/.test(title);
  const includesCards = /\b(?:inclui|includes?|com|with)\b.{0,32}\b\d+\s*(?:cartas|cards)\b|\b\d+\s*(?:cartas|cards)\s+incluid[oa]s?\b/.test(combined);
  if (includesGameMedia || includesCards) return false;

  // Keep these patterns deliberately title-led and specific. A complete/broken console
  // that merely says "para peças" later in the title must remain reviewable.
  const accessoryLed = /^(?:volante\b|barra(?:\s+de)?\s+sensor\b|sensor\s+bar\b|sensor\s+motion(?:\s*plus)?\b|comandos?\b|controllers?\b|caderneta\b|binder\b|caixa\s+para\s+(?:deck|baralho|cartas)\b|deck\s*box\b|deckbox\b|suporte\s+(?:de\s+)?(?:jogos?|cartuchos?|consolas?|comandos?|controllers?)\b|pecas\s+para\s+(?:nintendo|playstation|ps[12]|xbox|wii|3ds|2ds|ds|switch|gamecube|game\s*boy|gba|gbc|nes|snes|n64|sega)\b|revistas?\s+(?:playstation|ps[12]|nintendo|sega|xbox|gaming|jogos?)\b|base\s+(?:nintendo\s+)?(?:3ds|2ds|ds|switch|wii(?:\s*u)?|gamecube|game\s*boy|gba|gbc|nes|snes|n64|ps[12]|playstation|xbox)\b)/.test(title);
  const wiiFitPlatformOnly = /^wii\s+fit\s+plataforma\b|^plataforma\s+wii\s+fit\b/.test(title)
    && !/\b(?:jogo|game|disco|disc)\b/.test(description);
  return accessoryLed || wiiFitPlatformOnly;
}

function standalonePeripheralNoise(item) {
  const title = titleText(item);
  if (accessoryLedNoise(item)) return true;

  const explicitGameForSale = /\bjogo\b/.test(title) || /\bgame\b(?!\s+adapter\b)/.test(title);

  const audioPeripheral = /\b(?:auriculares?|headphones?|headsets?|fones?)\b/.test(title)
    && !explicitGameForSale;
  const videoConverter = /\b(?:conversor|converter)\b/.test(title)
    && /\b(?:hdmi|scart|vga|av)\b/.test(title)
    && !explicitGameForSale;
  const adapter = /\b(?:adaptador|adapter)\b/.test(title)
    && !explicitGameForSale;
  return audioPeripheral || videoConverter || adapter;
}

function unsupportedSinglePlatformTitle(item) {
  const title = titleText(item);
  const unsupportedAtStart = /^(?:sony\s+)?(?:ps\s*vita|playstation\s+vita|ps[345]|playstation\s*[345]|xbox(?:\s*(?:360|one|series\s*[xs]))?|pc)\b/.test(title);
  if (!unsupportedAtStart) return false;

  const supportedAlsoExplicit = /\b(?:ps[12]|playstation\s*[12]|psx|nes|snes|n64|nintendo\s*64|game\s*cube|gamecube|game\s*boy|gameboy|gba|gbc|nintendo\s*ds|\bds\b|3ds|wii(?:\s*u)?|nintendo\s*switch|mega\s*drive|master\s*system|sega\s*saturn|dreamcast)\b/.test(title);
  if (supportedAlsoExplicit) return false;

  // Keep genuinely mixed/lot-style titles for the normal description-aware filter.
  return !/\b(?:lote|lot|pack|bundle|conjunto|outros|extras|varios|varias)\b/.test(title);
}

function cloneCatalogueHardware(item) {
  const title = titleText(item);
  if (/\b(?:everdrive|ez[ -]?flash|raspberry\s*pi|retropie|batocera|recalbox|r4(?:i|\s+(?:card|cartao))|(?:card|cartao)\s+r4)\b/.test(title)
      || /\br4\b.{0,32}\b(?:nintendo\s+)?(?:ds|3ds)\b/.test(title)) return true;
  const hasConsole = /\b(?:consola|console)\b/.test(title);
  const hugeGameCount = /\b\d{3,}\s*(?:jogos|games|jeux)\b/.test(title);
  const retroContext = /\bretro\b/.test(title);
  return hasConsole && hugeGameCount && retroContext;
}

function pluralConsoleLot(item) {
  const title = titleText(item);
  return /^(?:(?:lote|lot|pack|bundle|conjunto)\s+(?:de\s+)?)?consolas\b/.test(title);
}

function specificSingleGameTitle(item) {
  const title = titleText(item);
  const prefix = /^(?:(?:ps[12]|playstation\s*[12])\s*[-:]\s*|(?:jogo|game|jeu)\s+)/;
  if (!prefix.test(title)) return false;
  if (/\b(?:lote|lot|pack|bundle|conjunto|varios|varias|jogos|games|consola|console)\b|[+&]/.test(title)) return false;
  return title.replace(prefix, '').length >= 3;
}

function countPricePoints(text) {
  const matches = String(text ?? '').match(/(?:\b\d+(?:[.,]\d{1,2})?\s*(?:€|euros?\b)|€\s*\d+(?:[.,]\d{1,2})?\b)/g);
  return matches?.length ?? 0;
}

function genericUnitPricedCatalogue(item) {
  const title = titleText(item);
  const description = descriptionText(item);
  const genericPluralTitle = /^(?:vendo\s+)?jogos\b/.test(title)
    || /\bjogos\b.*\b(?:preco\s+unitario|a\s+vulso|desde)\b/.test(title);
  if (!genericPluralTitle) return false;

  const explicitUnitPricing = /\b(?:preco\s+unitario|precos?\s+unitarios?|cada|a\s+vulso|desde)\b/.test(`${title} ${description}`);
  return explicitUnitPricing || countPricePoints(description) >= 2;
}

export function observedOlxRejectReason(item) {
  if (unsupportedSinglePlatformTitle(item)) return 'Unsupported platform is explicit in the listing title';
  if (cloneCatalogueHardware(item)) return 'Clone/emulation hardware with a preloaded game catalogue';
  if (boxLedGamePackaging(item)) return 'Packaging-only box listing, not the actual game';
  if (pokedexMerchandise(item)) return 'Pokédex merchandise/device, not a game or console target';
  if (standalonePeripheralNoise(item)) return 'Standalone peripheral/storage accessory, not a game or console target';
  return null;
}

export function observedOlxNeedsReviewRefresh(original, refined) {
  if (!original || !refined) return false;
  if ((original.dealType ?? null) !== (refined.dealType ?? null)) return true;
  if (Boolean(original.skipAutomatedValuation) !== Boolean(refined.skipAutomatedValuation)) return true;
  return false;
}

export function observedOlxVersionNeedsReviewRefresh(seenEntry, original, refined) {
  // Legacy seen-state predates observedQualityVersion. Treat the first observed
  // version as a state migration, not as a reason to reopen the existing queue.
  if (seenEntry?.observedQualityVersion == null) return false;
  if (seenEntry.observedQualityVersion === OLX_OBSERVED_QUALITY_VERSION) return false;
  return observedOlxNeedsReviewRefresh(original, refined);
}

export function refineObservedOlxItem(item) {
  const reason = observedOlxRejectReason(item);
  if (reason) {
    const rejectReasons = [...new Set([...(item?.rejectReasons ?? []), reason])];
    return {
      ...item,
      verdict: `REJECT: ${rejectReasons.join('; ')}`,
      rejectReasons,
      observedQualityVersion: OLX_OBSERVED_QUALITY_VERSION
    };
  }

  let refined = { ...item };

  if (refined.dealType === 'Single' && pluralConsoleLot(refined)) {
    refined = { ...refined, dealType: 'Bundle' };
  } else if (refined.dealType === 'Bundle' && specificSingleGameTitle(refined)) {
    refined = { ...refined, dealType: 'Single' };
  }

  if (genericUnitPricedCatalogue(refined)) {
    refined = {
      ...refined,
      skipAutomatedValuation: true,
      valuationSkipReason: 'Generic multi-game catalogue with unit pricing; no single listing-wide valuation target is safe'
    };
  }

  return { ...refined, observedQualityVersion: OLX_OBSERVED_QUALITY_VERSION };
}
