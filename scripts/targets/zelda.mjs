// Zelda target (#19): every Zelda-specific rule lives here.
// Vinted triage rules are moved verbatim from triage.mjs; `order` keeps the original cascade.
// OLX rules are moved verbatim from search-olx.mjs, olx-discovery-evidence.mjs and olx-quality-filter.mjs.
// Vinted review-queue, platform-correction and Fresh rules are moved verbatim from
// vinted-review-queue.mjs, vinted-platform-evidence.mjs and fresh-listings.mjs.

const isZelda = (ctx) => ctx.title.includes('zelda');
const PLATFORM_SPECIFIC_ZELDA_SEARCHES = ['Zelda NES', 'Zelda GameCube', 'Zelda Game Boy', 'Zelda GBC', 'Zelda GBA'];

export const zeldaTarget = {
  id: 'zelda',
  vintedTriageRules: [
    {
      id: 'zelda-explicit-platform',
      order: 10,
      apply(ctx) {
        const { explicit, explicitSource } = ctx;
        if (!(isZelda(ctx) && explicit && ctx.isNintendo(explicit.platform))) return null;
        const platform = explicit.platform;
        ctx.reasons.push(`${platform} is explicit in ${explicitSource}`);
        if (ctx.matched('Zelda NES') && platform !== 'NES') ctx.reasons.push(`Explicit ${platform} ${explicitSource} evidence overrides Zelda NES search inference`);
        if (ctx.matched('Zelda GameCube') && platform !== 'GameCube') ctx.reasons.push(`Explicit ${platform} ${explicitSource} evidence overrides Zelda GameCube search inference`);
        return {
          category: `zelda-${explicit.category}`,
          label: `Zelda ${explicit.label}`,
          platform,
          score: platform === 'NES' ? 170 : platform === 'GameCube' ? 125 : 122,
          confidence: 'high'
        };
      }
    },
    {
      id: 'zelda-unconfirmed',
      order: 20,
      apply(ctx) {
        const hasPlatformSpecificZeldaSearch = PLATFORM_SPECIFIC_ZELDA_SEARCHES.some((name) => ctx.matched(name));
        if (!(isZelda(ctx) && !ctx.explicit && hasPlatformSpecificZeldaSearch)) return null;
        ctx.reasons.push('Platform-specific Zelda search is discovery provenance only');
        ctx.warnings.push('Platform not explicit in marketplace metadata/title; confirm in item details');
        return { category: 'zelda-unconfirmed', label: 'Zelda platform unconfirmed', platform: null, score: 122, confidence: 'medium' };
      }
    },
    {
      id: 'zelda-nes-search',
      order: 30,
      apply(ctx) {
        if (!(isZelda(ctx) && ctx.matched('Zelda NES'))) return null;
        const wrong = /\b(switch|wii|3ds|gba|gbc|game\s*boy|gameboy|game\s*cube|gamecube)\b/.test(ctx.title);
        if (!(ctx.platform === 'NES' || !wrong)) return null;
        ctx.reasons.push('Matched Zelda NES search');
        if (ctx.explicit?.platform === 'NES') ctx.reasons.push('NES is explicit in title');
        else ctx.warnings.push('NES inferred from Zelda NES search; confirm in details');
        return { category: 'zelda-nes', label: 'Zelda NES', platform: 'NES', score: 170 };
      }
    },
    {
      id: 'zelda-gamecube-search',
      order: 50,
      apply(ctx) {
        if (!(isZelda(ctx) && ctx.matched('Zelda GameCube'))) return null;
        const wrong = /\b(wii|3ds|gba|gbc|game\s*boy|gameboy|\bnes\b|\bsnes\b|\bn64\b|playstation|\bps[1-5]\b|xbox)\b/.test(ctx.title) && ctx.explicit?.platform !== 'GameCube';
        if (!(ctx.platform === 'GameCube' || !wrong)) return null;
        ctx.reasons.push('Matched Zelda GameCube search');
        if (ctx.explicit?.platform === 'GameCube') ctx.reasons.push('GameCube is explicit in title');
        else ctx.warnings.push('GameCube inferred from search; confirm in details');
        return { category: 'zelda-gamecube', label: 'Zelda GameCube', platform: 'GameCube', score: 125 };
      }
    },
    {
      id: 'zelda-game-boy-search',
      order: 60,
      apply(ctx) {
        if (!(isZelda(ctx) && (ctx.matched('Zelda Game Boy') || ctx.matched('Zelda GBA') || ctx.matched('Zelda GBC')))) return null;
        const handheld = ['GBA', 'GBC', 'Game Boy'].includes(ctx.explicit?.platform) ? ctx.explicit : ctx.matchedPlatform();
        if (!(handheld && ['GBA', 'GBC', 'Game Boy'].includes(handheld.platform))) return null;
        const platform = handheld.platform;
        ctx.reasons.push('Matched Zelda Game Boy search family');
        if (ctx.explicit) ctx.reasons.push(`${platform} is explicit in ${ctx.explicitSource}`);
        else ctx.warnings.push('Game Boy family platform inferred from search; confirm exact system');
        return { category: `zelda-${handheld.category}`, label: `Zelda ${handheld.label}`, platform, score: 122 };
      }
    }
  ],
  // OLX text identity (text is normalized: lowercase, no accents).
  olxTextTargets: [
    { order: 10, target: 'Zelda NES', matches: (text) => /\bzelda\b/.test(text) && /(\bnes\b|nintendo entertainment system)/.test(text) },
    { order: 900, target: 'Zelda', matches: (text) => /\bzelda\b/.test(text) }
  ],
  olxNonHardwareIdentities: ['Zelda', 'Zelda NES'],
  olxIdentityPriority: [['Zelda NES', 150], ['Zelda', 100]],
  olxPriorityFloors: [
    (ctx) => (/\bzelda\b/i.test(ctx.title || '') && ctx.identifiedTarget !== 'Zelda NES' ? 100 : 0)
  ],
  olxScoreBonuses: [
    (ctx) => (ctx.platform === 'Zelda NES' ? 220 : 0)
  ],
  olxQualityRejectRules: [
    {
      order: 10,
      apply(ctx) {
        if (ctx.item?.platform === 'Zelda NES' && !/\bzelda\b/.test(ctx.title)) {
          return 'False Zelda NES match: Zelda appears only in description/boilerplate';
        }
        return null;
      }
    }
  ],
  // Vinted review queue (title is normalized).
  vintedPreDetailRejectRules: [
    {
      order: 10,
      apply: (ctx) => (ctx.candidate?.triage?.category?.startsWith('zelda-') && /\b(no|not|non|pas|sans|sin|sem)\s+zelda\b/.test(ctx.title)
        ? 'Title explicitly negates Zelda'
        : null)
    }
  ],
  vintedReviewBaseRules: [
    { order: 10, apply: (ctx) => (ctx.category === 'zelda-nes' ? 1000 : null) },
    { order: 20, apply: (ctx) => (ctx.category.startsWith('zelda-') ? 900 : null) }
  ],
  // When title evidence corrects the platform, a Zelda listing on a Nintendo system stays Zelda.
  vintedPlatformCorrections: [
    {
      order: 10,
      apply: (ctx) => (ctx.category.startsWith('zelda-') && ctx.isNintendo(ctx.def.platform)
        ? { category: `zelda-${ctx.def.category}`, label: `Zelda ${ctx.def.label}` }
        : null)
    }
  ],
  freshPlatformAliases: [['zelda nes', 'NES']],
  // OLX search groups and photo-review budget (moved from search-olx.mjs and olx-visual-budget-policy.mjs).
  olxDetailGroupWeights: [['Zelda NES', 4], ['Zelda', 2]],
  olxVisualBudgetBonuses: [
    (ctx) => (/\bzelda\b/i.test(ctx.text) && /\bnes\b|nintendo entertainment system/i.test(ctx.text) ? 160 : 0),
    (ctx) => (ctx.labels.has('Zelda NES') ? 130 : 0)
  ],
  vintedReportSections: [
    {
      order: 10,
      title: 'Priority Zelda targets',
      empty: 'No priority Zelda candidates found.',
      matches: (item) => item.triage.category?.startsWith('zelda-'),
      excludeFromBundles: true,
      excludeFromGeneral: true
    }
  ]
};
