// Magic: The Gathering bulk target (#19). The Magic searches were switched off in #18;
// this module is retired in the last step of #19.
// Vinted triage rule moved verbatim from triage.mjs; OLX rules moved verbatim from
// olx-discovery-evidence.mjs, search-olx.mjs and olx-quality-filter.mjs.

const MAGIC_PATTERN = /\b(magic(?:\s*:\s*the gathering|\s+the gathering)?|mtg)\b/;
const MAGIC_STRONG_BULK_PATTERN = /\b(lot|lote|bulk|caixa|box|binder|pasta|centenas|hundreds|milhares|thousands)\b/;
const MAGIC_COLLECTION_PATTERN = /\b(collection|colecao|coleccion|conjunto)\b/;
const MAGIC_CARDS_PLURAL_PATTERN = /\b(cartas|cards|cartes)\b/;

export function isMagicBulk(text) {
  if (!MAGIC_PATTERN.test(text)) return false;
  if (MAGIC_STRONG_BULK_PATTERN.test(text)) return true;
  return MAGIC_COLLECTION_PATTERN.test(text) && MAGIC_CARDS_PLURAL_PATTERN.test(text);
}

// ---- OLX (patterns accept accents: OLX text is matched both raw and normalized)
const OLX_MAGIC_PATTERN = /\b(magic(?:\s*:\s*the gathering|\s+the gathering)?|mtg)\b/i;
const OLX_MAGIC_STRONG_BULK_PATTERN = /\b(lote|lot|bulk|caixa|box|binder|pasta|centenas|hundreds|milhares|thousands)\b/i;
const OLX_MAGIC_COLLECTION_PATTERN = /\b(cole[cç][aã]o|collection|colecci[oó]n)\b/i;
const OLX_MAGIC_CARDS_PLURAL_PATTERN = /\b(cartas|cards|cartes)\b/i;
const MAGIC_STORAGE_TITLE = /\b(?:deck\s*box|deckbox|caixa\s+(?:para\s+)?(?:baralho|deck)|caixa\W*(?:protetora|showcase)|sleeves?|capas?\s+(?:de\s+)?protecao|storage|guardar|espaco\s+para\s+(?:dados|cartas))\b/i;
const MAGIC_SUBSTANTIAL_BULK = /\b(?:bulk|centenas|hundreds|milhares|thousands)\b|\b(?:[5-9]\d|[1-9]\d{2,})\s*(?:cartas|cards|cartes)\b|\b(?:lote|lot|colecao|collection|coleccion)\b.{0,48}\b(?:cartas|cards|cartes|magic|mtg)\b|\b(?:cartas|cards|cartes)\b.{0,48}\b(?:lote|lot|colecao|collection|coleccion)\b/i;

export function isMagicBulkText(text) {
  if (!OLX_MAGIC_PATTERN.test(text)) return false;
  if (OLX_MAGIC_STRONG_BULK_PATTERN.test(text)) return true;
  return OLX_MAGIC_COLLECTION_PATTERN.test(text) && OLX_MAGIC_CARDS_PLURAL_PATTERN.test(text);
}

// Quality filter helpers (inputs are normalized OLX text).
const MAGIC_SIGNAL = /\b(magic(?:\s*:\s*the gathering|\s+the gathering)?|mtg)\b/;
const CARD_COLLECTION_SIGNAL = /\b(cartas|cards|cartes|lote|lot|bulk|colecao|collection|coleccion|binder|pasta|caixa|box)\b/;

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

function descriptionIdentifiesMagicCards(description) {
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

function strongMagicBulkEvidence(text) {
  if (explicitCardQuantity(text) >= 50) return true;
  if (/\b(?:bulk|centenas|hundreds|milhares|thousands)\b/.test(text)) return true;
  const collection = '(?:lote|lot|colecao|collection|coleccion)';
  const cards = '(?:cartas|cards|cartes)';
  return new RegExp(`\\b${collection}\\b.{0,48}\\b${cards}\\b|\\b${cards}\\b.{0,48}\\b${collection}\\b`).test(text);
}

function substantialMagicBulk(title, text) {
  if (explicitCardQuantity(text) >= 50) return true;
  if (/\b(bulk|binder|pasta|centenas|hundreds|milhares|thousands)\b/.test(text)) return true;
  if (/\b(caixa|box)\b.*\b(cartas|cards|cartes|magic|mtg)\b/.test(title)) return true;
  if (/\b(colecao|collection|coleccion)\b.*\b(cartas|cards|cartes|magic|mtg)\b/.test(title)) return true;
  if (/\b(colecao de cartas|collection de cartes|collection of cards|edicao completa)\b/.test(text)) return true;
  return false;
}

function magicAccessoryTitle(title) {
  return /\b(organizador|organizer|deck\s*box|deckbox|caixa\s+para\s+deck|binder|pasta|folder|sleeves?|capas?\s+de\s+protecao|protetor|protector|playmat|tapete|storage)\b/.test(title);
}

export const magicTarget = {
  id: 'magic',
  vintedTriageRules: [
    {
      id: 'magic-bulk',
      order: 40,
      apply(ctx) {
        if (!(isMagicBulk(ctx.title) && (ctx.matched('Magic Bulk') || ctx.matched('Magic Collection')))) return null;
        ctx.reasons.push('Magic listing has explicit lot/collection/bulk signal');
        return { category: 'magic-bulk', label: 'Magic bulk / collection', platform: 'Magic', score: 145, confidence: 'high', isBundle: true };
      }
    }
  ],
  olxTextTargets: [
    { order: 20, target: 'Magic Bulk', matches: isMagicBulkText }
  ],
  olxNonHardwareIdentities: ['Magic Bulk'],
  olxIdentityPriority: [['Magic Bulk', 125]],
  // Decides the deal type before any generic rule (even an explicit single-game title).
  olxIdentityDealTypes: [
    (ctx) => (ctx.platform === 'Magic Bulk' ? 'Magic bulk' : null)
  ],
  olxRejectRules: [
    (ctx) => (ctx.platform === 'Magic Bulk' && !isMagicBulkText(ctx.text) ? 'Magic listing is not clearly bulk/collection' : null)
  ],
  olxScoreBonuses: [
    (ctx) => (ctx.platform === 'Magic Bulk' ? 90 : 0)
  ],
  olxQualityRejectRules: [
    {
      order: 20,
      apply(ctx) {
        if (ctx.item?.platform !== 'Magic Bulk') return null;
        const { item, title, text, description } = ctx;
        const titleHasMagic = titleIdentifiesMagicCards(title);
        const cardLotWithMagicDetail = titleLooksLikeCardLot(title) && descriptionIdentifiesMagicCards(description);
        if (!titleHasMagic && !cardLotWithMagicDetail) {
          return hasMagicSearch(item)
            ? 'False Magic match: search hit is not a Magic card lot'
            : 'False Magic match from unrelated description text';
        }
        const strongBulk = strongMagicBulkEvidence(text);
        if (magicAccessoryTitle(title) && !strongBulk) return 'Magic accessory, not a card collection';
        if (!substantialMagicBulk(title, text)) return 'Magic lot is too small/unclear to count as bulk collection';
        return null;
      }
    }
  ],
  // Strategic discovery lane: a Magic lot needs no generic bundle word in the title,
  // but the title itself must show a substantial card lot that is not just storage.
  olxStrategicDiscovery: [
    {
      target: 'Magic Bulk',
      skipsBundleIntentCheck: true,
      titleQualifies: (title) => MAGIC_SUBSTANTIAL_BULK.test(title) && !MAGIC_STORAGE_TITLE.test(title)
    }
  ],
  olxDetailGroupWeights: [['Magic Bulk', 4]],
  // A hit from the Magic search is checked as a Magic lot by the Fresh quality filter, and a
  // title with no platform or lot word is still accepted as a Magic card (publish-fresh-listings).
  olxFreshSearchIdentities: [{ label: 'Magic Bulk', platform: 'Magic Bulk', acceptType: 'magic-title' }],
  vintedReviewBaseRules: [
    { order: 60, apply: (ctx) => (ctx.platform === 'Magic' || ctx.category === 'magic-bulk' ? 450 : null) }
  ],
  vintedPlatformCorrections: [
    {
      order: 40,
      apply: (ctx) => (ctx.category === 'magic-bulk'
        ? { category: 'magic-bulk', label: ctx.triage?.label ?? 'Magic bulk / collection' }
        : null)
    }
  ],
  vintedReportSections: [
    {
      order: 20,
      title: 'Magic bulk / collections',
      empty: 'No Magic bulk candidates found.',
      matches: (item) => item.triage.category === 'magic-bulk',
      excludeFromBundles: true,
      excludeFromGeneral: false
    }
  ]
};
