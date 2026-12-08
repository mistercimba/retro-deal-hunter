// Cheap standalone console lead target (#19). Vinted triage rule moved verbatim from triage.mjs;
// OLX rules moved verbatim from search-olx.mjs (it computes ctx.cheapConsoleLead with these thresholds);
// Vinted queue and correction rules from vinted-review-queue.mjs and vinted-platform-evidence.mjs.
import { numericPrice } from './vinted-text.mjs';
import { SEGA_PLATFORMS } from './platforms.mjs';

export const CHEAP_CONSOLE_MAX = new Map([
  ['PS1', 45], ['PS2', 35], ['NES', 70], ['SNES', 80], ['N64', 70], ['GameCube', 65],
  ['Wii', 35], ['Wii U', 80], ['Game Boy', 65], ['GBC', 75], ['GBA', 75], ['GBA SP', 100],
  ['DS', 45], ['3DS', 90], ['Mega Drive', 55], ['Master System', 55], ['Mega-CD', 130],
  ['Saturn', 110], ['Dreamcast', 85]
]);

function cheapConsoleLead(ctx) {
  if (!ctx.consoleLike) return false;
  const threshold = CHEAP_CONSOLE_MAX.get(ctx.explicit.platform);
  return threshold != null && numericPrice(ctx.item) <= threshold;
}

export const consoleLeadTarget = {
  id: 'console-lead',
  vintedTriageRules: [
    {
      id: 'cheap-console-lead',
      order: 80,
      apply(ctx) {
        if (!cheapConsoleLead(ctx)) return null;
        const platform = ctx.explicit.platform;
        ctx.reasons.push(`Standalone ${platform} is below the lead threshold`);
        ctx.warnings.push('Console lead: ask whether the seller has games, accessories or old card collections');
        return {
          category: 'console-lead',
          label: `${platform} cheap console lead`,
          platform,
          score: platform.startsWith('Mega') || ['Master System', 'Saturn', 'Dreamcast'].includes(platform) ? 92 : 118,
          confidence: 'high'
        };
      }
    }
  ],
  olxDealTypeRules: [
    { order: 20, apply: (ctx) => (ctx.cheapConsoleLead ? 'Console lead' : null) }
  ],
  olxPriorityFloors: [
    (ctx) => (ctx.dealType === 'Console lead' ? 100 : 0)
  ],
  olxScoreBonuses: [
    (ctx) => (ctx.cheapConsoleLead ? (SEGA_PLATFORMS.includes(ctx.platform) ? 35 : 55) : 0)
  ],
  olxDetailGroupWeights: [['Console Lead', 4]],
  olxVisualBudgetBonuses: [
    (ctx) => (ctx.labels.has('Console Lead') ? 100 : 0)
  ],
  // A console lead without a hardware word in the title is most likely a game: push it down.
  vintedReviewBonuses: [
    (ctx) => (ctx.triage.isConsoleLead ? (ctx.hasHardwareSignal() ? 60 : -220) : 0)
  ],
  vintedPlatformCorrections: [
    {
      order: 30,
      apply: (ctx) => (ctx.category === 'console-lead'
        ? { category: 'console-lead', label: `${ctx.def.label} cheap console lead` }
        : null)
    }
  ],
  vintedReportSections: [
    {
      order: 30,
      title: 'Cheap console leads',
      empty: 'No cheap console leads found.',
      matches: (item) => item.triage.isConsoleLead,
      excludeFromBundles: false,
      excludeFromGeneral: false
    }
  ]
};
