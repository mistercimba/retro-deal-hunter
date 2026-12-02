export const CEX_VARIANT_SIGNALS_VERSION = 1;

export const CEX_PACKAGING_VARIANTS = Object.freeze({
  STANDARD: 'standard',
  BOXED: 'boxed',
  BOXED_NO_MANUAL: 'boxed-no-manual',
  LOOSE: 'loose',
  UNKNOWN: 'unknown'
});

export const CEX_CAMERA_VARIANTS = Object.freeze({
  UNSPECIFIED: 'unspecified',
  WITHOUT: 'without-camera',
  WITH: 'with-camera'
});

const BRANDED_EDITION_KEYS = Object.freeze([
  'platinum',
  'playersChoice',
  'nintendoSelects',
  'essentials',
  'greatestHits',
  'nesClassics',
  'dayOne'
]);

const PREMIUM_EDITION_KEYS = Object.freeze(['limited', 'collector', 'steel']);

export function normalizeCexVariantText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’‘`]/g, "'")
    .toLowerCase()
    .replace(/player'?s\s+choice/g, 'players choice')
    .replace(/steel\s*book/g, 'steelbook')
    .replace(/eye\s*toy/g, 'eyetoy')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cexEditionFlags(value) {
  const text = normalizeCexVariantText(value);
  return {
    limited: /\blimited\b/.test(text),
    collector: /\bcollector(?:s)?\b/.test(text),
    steel: /\bsteel(?:book| box)?\b/.test(text),
    platinum: /\bplatinum\b/.test(text),
    playersChoice: /\bplayers choice\b/.test(text),
    nintendoSelects: /\bnintendo selects\b/.test(text),
    essentials: /\bessentials\b/.test(text),
    greatestHits: /\bgreatest hits\b/.test(text),
    nesClassics: /\bnes classics\b/.test(text),
    dayOne: /\bday one\b/.test(text)
  };
}

function activeKeys(flags, keys) {
  return keys.filter((key) => Boolean(flags?.[key]));
}

export function cexEditionSignals(value, { enabled = true } = {}) {
  const flags = enabled ? cexEditionFlags(value) : Object.fromEntries([
    ...PREMIUM_EDITION_KEYS,
    ...BRANDED_EDITION_KEYS
  ].map((key) => [key, false]));
  const branded = activeKeys(flags, BRANDED_EDITION_KEYS);
  const premium = activeKeys(flags, PREMIUM_EDITION_KEYS);
  return {
    flags,
    branded,
    premium,
    isStandard: branded.length === 0 && premium.length === 0
  };
}

export function cexGameEditionCompatibility(query, candidate) {
  const wanted = cexEditionSignals(query);
  const result = cexEditionSignals(candidate);
  const missing = [];
  const unexpected = [];

  const wantedBranded = new Set(wanted.branded);
  const resultBranded = new Set(result.branded);
  for (const key of wanted.branded) if (!resultBranded.has(key)) missing.push(key);
  for (const key of result.branded) if (!wantedBranded.has(key)) unexpected.push(key);

  // Budget/reprint labels are identities, not value floors. A standard listing
  // must not silently inherit Platinum/Player's Choice/Nintendo Selects prices,
  // and a branded reprint must not inherit the standard edition either.
  if (missing.length || unexpected.length) {
    return { exact: false, baselineOnly: false, missing, unexpected, wanted, result };
  }

  const wantedSpecial = wanted.premium.length > 0;
  const resultSpecial = result.premium.length > 0;

  if (!wantedSpecial && resultSpecial) {
    return {
      exact: false,
      baselineOnly: false,
      missing: [],
      unexpected: [...result.premium],
      wanted,
      result
    };
  }

  if (!wantedSpecial) {
    return { exact: true, baselineOnly: false, missing: [], unexpected: [], wanted, result };
  }

  const collectorMissing = wanted.flags.collector && !result.flags.collector;
  const limitedMissing = wanted.flags.limited && !(result.flags.limited || result.flags.collector);
  // Preserve the existing semantics: Steelbook is mandatory only when it is the
  // sole premium signal. Collector/Limited wording is often inconsistent in CeX.
  const steelIsOnlyPremiumSignal = wanted.flags.steel && !wanted.flags.collector && !wanted.flags.limited;
  const steelMissing = steelIsOnlyPremiumSignal && !result.flags.steel;
  const mandatoryMismatch = collectorMissing || limitedMissing || steelMissing;

  if (collectorMissing) missing.push('collector');
  if (limitedMissing) missing.push('limited');
  if (steelMissing) missing.push('steel');

  if (mandatoryMismatch) {
    return {
      exact: false,
      baselineOnly: !resultSpecial && result.branded.length === 0,
      missing,
      unexpected: [],
      wanted,
      result
    };
  }

  return { exact: true, baselineOnly: false, missing: [], unexpected: [], wanted, result };
}

export function cexPackagingVariantFromName(value) {
  const text = normalizeCexVariantText(value);
  if (!text) return CEX_PACKAGING_VARIANTS.UNKNOWN;
  if (/\bsem manual caixa\b/.test(text)) return CEX_PACKAGING_VARIANTS.BOXED_NO_MANUAL;
  if (/\b(?:sem caixa|solo juego|disc only|disk only|so disco|apenas disco|cartridge only|cartucho only|so cartucho|apenas cartucho)\b/.test(text)) {
    return CEX_PACKAGING_VARIANTS.LOOSE;
  }
  if (/\b(?:caixa|box)\b$/.test(text)) return CEX_PACKAGING_VARIANTS.BOXED;
  return CEX_PACKAGING_VARIANTS.STANDARD;
}

export function cexAccessoryVariantSignals(value) {
  const text = normalizeCexVariantText(value);
  let camera = CEX_CAMERA_VARIANTS.UNSPECIFIED;
  if (/\b(?:sem|without|no) (?:camara|camera)\b/.test(text)) camera = CEX_CAMERA_VARIANTS.WITHOUT;
  else if (/\b(?:com|with) (?:camara|camera)\b/.test(text) || /\bcamera bundle\b/.test(text)) {
    camera = CEX_CAMERA_VARIANTS.WITH;
  }

  return {
    camera,
    withoutGame: /\b(?:sem jogo|without game|no game)\b/.test(text)
  };
}

export function cexCameraVariantCompatibility(query, candidate) {
  const wanted = cexAccessoryVariantSignals(query).camera;
  const result = cexAccessoryVariantSignals(candidate).camera;

  // A bundle explicitly containing a camera is a materially different product.
  // Generic/no-camera listings may use the conservative game-only/no-camera CeX
  // variant, but never the camera bundle without explicit evidence.
  if (wanted === CEX_CAMERA_VARIANTS.WITH) {
    return {
      exact: result === CEX_CAMERA_VARIANTS.WITH,
      wanted,
      result,
      reason: result === CEX_CAMERA_VARIANTS.WITH ? null : 'camera-bundle-required'
    };
  }

  if (result === CEX_CAMERA_VARIANTS.WITH) {
    return { exact: false, wanted, result, reason: 'unexpected-camera-bundle' };
  }

  return { exact: true, wanted, result, reason: null };
}

export function cexVariantSignals({
  boxName,
  productKind = null,
  hardwareModel = null
} = {}) {
  return {
    version: CEX_VARIANT_SIGNALS_VERSION,
    edition: cexEditionSignals(boxName, { enabled: productKind == null || productKind === 'game' }),
    packaging: cexPackagingVariantFromName(boxName),
    accessory: cexAccessoryVariantSignals(boxName),
    hardwareModel: hardwareModel ?? null
  };
}
