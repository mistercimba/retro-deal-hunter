import { componentExpectedProductKind, PRODUCT_KINDS } from './cex-match.mjs';

export const BUYER_PROFILE_POLICY_VERSION = 'games-only-v1';

const CONSOLE_SIGNAL = /\b(?:console|consola|system|sistema|handheld)\b/i;
const GAME_MEDIA_SIGNAL = /\b(?:jogos?|jeux?|discs?|discos?|cartuchos?|cartouches?|cartridges?)\b|\bgames?\b(?!\s*(?:boy|cube)\b)/i;
const EXPLICIT_SPECIAL_EDITION = /\b(?:limited|special|collector'?s?|collectors?|themed|theme|limitada?|especial|colecionador(?:a)?|coleccionista)\s+(?:edition|edicao|edi[cç][aã]o|version|versao|vers[aã]o)\b|\b(?:edition|edicao|edi[cç][aã]o|version|versao|vers[aã]o)\s+(?:limited|special|collector'?s?|collectors?|pokemon|pok[eé]mon|pikachu|zelda|mario|luigi|animal\s+crossing)\b/i;
const COLLECTIBLE_THEME = /\b(?:pikachu|pok[eé]mon)\b/i;
const OFFICIAL_COLOURWAY = /\b(?:official|oficial)\b.{0,28}\b(?:colour|color|cor|colourway)\b|\b(?:colour|color|cor|colourway)\b.{0,28}\b(?:official|oficial)\b/i;

function clean(value) {
  return String(value ?? '').trim();
}

function triageOf(input) {
  return input?.sourceTriage ?? input?.triage ?? input?.candidate?.triage ?? {};
}

function componentsOf(input) {
  const parsed = input?.bundleParse ?? input?.visualBundleParse ?? {};
  return Array.isArray(input?.components)
    ? input.components
    : Array.isArray(parsed?.components)
      ? parsed.components
      : [];
}

function lookupKind(lookup) {
  return lookup?.expectedProductKind
    ?? componentExpectedProductKind(lookup?.query, lookup?.platform);
}

function componentKind(component, fallbackPlatform) {
  return component?.expectedProductKind
    ?? componentExpectedProductKind(component?.query ?? component?.title ?? component?.label, component?.platform ?? fallbackPlatform);
}

export function buyerProfileListingKind(input = {}) {
  const triage = triageOf(input);
  const text = `${clean(input?.title ?? input?.candidate?.title)} ${clean(input?.description ?? input?.detail?.description)}`;
  const platform = input?.platform ?? triage?.platform ?? null;
  const components = componentsOf(input);
  const lookups = Array.isArray(input?.lookups) ? input.lookups : [];
  const componentKinds = components.map((component) => componentKind(component, platform));
  const lookupKinds = lookups.map(lookupKind);
  const hardware = Boolean(
    triage?.isConsoleLead
    || triage?.category === 'console-lead'
    || String(triage?.dealType ?? input?.dealType ?? '').toLowerCase() === 'console lead'
    || CONSOLE_SIGNAL.test(text)
    || componentKinds.includes(PRODUCT_KINDS.HARDWARE)
    || lookupKinds.includes(PRODUCT_KINDS.HARDWARE)
  );
  const games = Boolean(
    GAME_MEDIA_SIGNAL.test(text)
    || componentKinds.includes(PRODUCT_KINDS.GAME)
    || lookupKinds.includes(PRODUCT_KINDS.GAME)
  );

  if (hardware && games) return 'mixed-bundle';
  if (hardware) return 'console';
  if (games) return 'game';
  return 'other';
}

export function collectibleHardwareSignal(input = {}) {
  const kind = buyerProfileListingKind(input);
  if (!['console', 'mixed-bundle'].includes(kind)) return false;
  const text = `${clean(input?.title ?? input?.candidate?.title)} ${clean(input?.description ?? input?.detail?.description)}`;
  if (EXPLICIT_SPECIAL_EDITION.test(text) || OFFICIAL_COLOURWAY.test(text)) return true;
  // Pikachu/Pokémon hardware is sufficiently distinctive to retain even when a seller
  // omits the words "special edition". Other franchise names still require an explicit
  // edition/theme signal so a bundled game cannot masquerade as special hardware.
  return COLLECTIBLE_THEME.test(text) && CONSOLE_SIGNAL.test(text);
}

export function gameOnlyCexEvidence(listing = {}, valuation = {}) {
  const lookups = Array.isArray(listing?.lookups) ? listing.lookups : [];
  const gameLookups = lookups.filter((lookup) => lookupKind(lookup) === PRODUCT_KINDS.GAME);
  if (!gameLookups.length) return null;
  if (gameLookups.some((lookup) => lookup?.confidence !== 'high' || !lookup?.match)) return null;

  const mismatchQueries = new Set((valuation?.safety?.cexConditionMismatches ?? [])
    .map((entry) => clean(entry?.query).toLowerCase())
    .filter(Boolean));
  if (gameLookups.some((lookup) => mismatchQueries.has(clean(lookup?.query).toLowerCase()))) return null;

  const sum = (field) => {
    const values = gameLookups.map((lookup) => {
      const raw = lookup?.match?.[field];
      if (raw === null || raw === undefined || raw === '' || !Number.isFinite(Number(raw))) return null;
      return Number(raw) * Math.max(1, Number(lookup?.quantity) || 1);
    });
    return values.every((value) => Number.isFinite(value))
      ? Number(values.reduce((total, value) => total + value, 0).toFixed(2))
      : null;
  };

  const contexts = Array.isArray(valuation?.safety?.componentConditions)
    ? valuation.safety.componentConditions
    : [];
  const gameQueries = new Set(gameLookups.map((lookup) => clean(lookup?.query).toLowerCase()));
  const gameContexts = contexts.filter((context) => gameQueries.has(clean(context?.query).toLowerCase()));
  const conditionVerificationRequired = gameContexts.length
    ? gameContexts.some((context) => context?.mediaType === 'optical' && String(context?.condition ?? '').toLowerCase() === 'unknown')
    : valuation?.safety?.conditionVerificationRequired === true;
  const conditions = [...new Set(gameContexts.map((context) => clean(context?.condition)).filter(Boolean))];
  const mediaTypes = [...new Set(gameContexts.map((context) => clean(context?.mediaType)).filter(Boolean))];

  const sellTotal = sum('sellPrice');
  if (sellTotal === null) return null;
  return {
    lookups: gameLookups,
    targetCount: gameLookups.length,
    sellTotal,
    cashTotal: sum('cashPrice'),
    voucherTotal: sum('exchangePrice'),
    conditionVerificationRequired,
    inferredCondition: conditions.length === 1 ? conditions[0] : conditions.length > 1 ? 'Mixed' : (valuation?.inferredCondition ?? 'Unknown'),
    mediaType: mediaTypes.length === 1 ? mediaTypes[0] : null
  };
}

export function buyerProfileNotificationDecision(input = {}) {
  const source = clean(input?.source).toLowerCase();
  if (source && !['vinted', 'olx'].includes(source)) {
    return { allow: true, reason: 'non-marketplace-source', kind: buyerProfileListingKind(input), specialHardware: false };
  }
  const kind = buyerProfileListingKind(input);
  const specialHardware = collectibleHardwareSignal(input);
  if (!['console', 'mixed-bundle'].includes(kind)) return { allow: true, reason: 'games-or-non-hardware', kind, specialHardware };
  if (specialHardware) return { allow: true, reason: 'collectible-special-hardware', kind, specialHardware };
  const deepPolicy = input?.buyerProfile ?? input?.dealScore?.buyerProfile;
  if (deepPolicy?.allowAlert === true) return { allow: true, reason: deepPolicy.reason ?? 'deep-buyer-profile-override', kind, specialHardware };
  return { allow: false, reason: kind === 'console' ? 'ordinary-console-hardware' : 'mixed-console-bundle-unproven', kind, specialHardware };
}
