// Magic: The Gathering bulk target (#19). The Magic searches were switched off in #18;
// this module is retired in the last step of #19.
// Vinted triage rule moved verbatim from triage.mjs.

const MAGIC_PATTERN = /\b(magic(?:\s*:\s*the gathering|\s+the gathering)?|mtg)\b/;
const MAGIC_STRONG_BULK_PATTERN = /\b(lot|lote|bulk|caixa|box|binder|pasta|centenas|hundreds|milhares|thousands)\b/;
const MAGIC_COLLECTION_PATTERN = /\b(collection|colecao|coleccion|conjunto)\b/;
const MAGIC_CARDS_PLURAL_PATTERN = /\b(cartas|cards|cartes)\b/;

export function isMagicBulk(text) {
  if (!MAGIC_PATTERN.test(text)) return false;
  if (MAGIC_STRONG_BULK_PATTERN.test(text)) return true;
  return MAGIC_COLLECTION_PATTERN.test(text) && MAGIC_CARDS_PLURAL_PATTERN.test(text);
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
