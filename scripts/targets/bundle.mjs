// Bundle / lot target (#19). Vinted triage rule moved verbatim from triage.mjs.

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
  vintedReportSections: []
};
