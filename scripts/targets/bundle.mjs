// Bundle / lot target (#19). Vinted triage rule moved verbatim from triage.mjs;
// OLX rules moved verbatim from search-olx.mjs; Vinted queue and correction rules from
// vinted-review-queue.mjs and vinted-platform-evidence.mjs.

// OLX lot signal on lowercase listing text (title + description).
export function hasOlxBundleSignal(text) {
  return /\b(lote|lot|pack|bundle|cole[cç][aã]o|conjunto|v[aá]rios jogos|varios jogos|jogos inclu[ií]dos|games included|desocupar|\d+\s*(?:jogos|jeux|games))\b/i.test(text);
}

export const bundleTarget = {
  id: 'bundle',
  vintedTriageRules: [
    {
      id: 'bundle-search',
      order: 70,
      apply(ctx) {
        if (!((ctx.matched('Bundle Retro') || ctx.matched('Bundle PT')) && ctx.bundle)) return null;
        const platform = ctx.platform;
        ctx.reasons.push('Matched bundle/lot search');
        if (platform) ctx.reasons.push(`${platform} is explicit in ${ctx.explicitSource}`);
        else ctx.warnings.push('Platform not explicit in title; inspect item details/photos');
        return { category: 'bundle', label: platform ? `${platform} bundle` : 'Retro bundle', platform, score: 140, isBundle: true };
      }
    }
  ],
  olxDealTypeRules: [
    { order: 10, apply: (ctx) => (hasOlxBundleSignal(ctx.text) ? 'Bundle' : null) }
  ],
  olxPriorityFloors: [
    (ctx) => (ctx.dealType === 'Bundle' ? 120 : 0)
  ],
  olxScoreBonuses: [
    (ctx) => (hasOlxBundleSignal(ctx.text) ? 60 : 0)
  ],
  olxDetailGroupWeights: [['Bundle', 5]],
  olxVisualBudgetBonuses: [
    (ctx) => (ctx.labels.has('Bundle') ? 140 : 0)
  ],
  vintedReviewBonuses: [
    (ctx) => (ctx.triage.isBundle ? (ctx.triage.platform ? 120 : 20) : 0)
  ],
  vintedPlatformCorrections: [
    { order: 20, apply: (ctx) => (ctx.category === 'bundle' ? { category: 'bundle', label: `${ctx.def.label} bundle` } : null) }
  ],
  vintedReportSections: []
};
