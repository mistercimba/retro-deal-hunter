// Per-console targets (#19): which Vinted searches imply which console, and the
// generic single-game / platform-bundle rule. Moved verbatim from triage.mjs.

export const PLATFORM_DEFS = [
  { platform: 'GameCube', category: 'gamecube', label: 'GameCube', searches: ['GameCube', 'Zelda GameCube', 'Console GameCube'], patterns: [/\bgame\s*cube\b/, /\bgamecube\b/] },
  { platform: 'PS1', category: 'ps1', label: 'PS1', searches: ['PS1'], patterns: [/\bps1\b/, /\bplaystation\s*(?:1|one)\b/, /\bpsx\b/] },
  { platform: 'PS2', category: 'ps2', label: 'PS2', searches: ['PS2', 'Console PS2'], patterns: [/\bps2\b/, /\bplaystation\s*2\b/] },
  { platform: 'NES', category: 'nes', label: 'NES', searches: ['NES', 'Zelda NES'], patterns: [/\bnes\b/, /nintendo entertainment system/] },
  { platform: 'SNES', category: 'snes', label: 'SNES', searches: ['SNES'], patterns: [/\bsnes\b/, /super nintendo/] },
  { platform: 'N64', category: 'n64', label: 'N64', searches: ['N64'], patterns: [/\bn64\b/, /nintendo\s*64/] },
  { platform: 'GBA SP', category: 'gba-sp', label: 'GBA SP', searches: ['GBA SP', 'GBA', 'Game Boy'], patterns: [/game\s*boy\s*advance\s*sp/, /gameboy\s*advance\s*sp/, /\bgba\s*sp\b/] },
  { platform: 'GBA', category: 'gba', label: 'GBA', searches: ['GBA', 'Game Boy', 'Zelda Game Boy', 'Zelda GBA'], patterns: [/\bgba\b/, /game\s*boy\s*advance/, /gameboy\s*advance/] },
  { platform: 'GBC', category: 'gbc', label: 'GBC', searches: ['Game Boy', 'Zelda Game Boy', 'Zelda GBC'], patterns: [/\bgbc\b/, /game\s*boy\s*colou?r/, /gameboy\s*colou?r/] },
  { platform: 'Game Boy', category: 'gameboy', label: 'Game Boy', searches: ['Game Boy', 'Zelda Game Boy'], patterns: [/\bgame\s*boy\b/, /\bgameboy\b/] },
  { platform: 'Wii U', category: 'wii-u', label: 'Wii U', searches: ['Wii U', 'Wii'], patterns: [/\bwii\s*u\b/] },
  { platform: '3DS', category: '3ds', label: '3DS', searches: ['3DS', 'DS'], patterns: [/\b3ds\b/] },
  { platform: 'DS', category: 'ds', label: 'DS', searches: ['DS'], patterns: [/\bnintendo\s*ds\b/, /\bnds\b/] },
  { platform: 'Wii', category: 'wii', label: 'Wii', searches: ['Wii'], patterns: [/\bnintendo\s*wii\b/, /\bwii\b/] },
  { platform: 'Switch', category: 'switch', label: 'Switch', searches: ['Switch'], patterns: [/\bnintendo\s*switch\b/, /\bswitch\b/] },
  { platform: 'Mega Drive', category: 'mega-drive', label: 'Mega Drive', searches: ['Sega Mega Drive'], patterns: [/\bmega\s*drive\b/, /\bgenesis\b/] },
  { platform: 'Master System', category: 'master-system', label: 'Master System', searches: ['Sega Master System'], patterns: [/\bmaster\s*system\b/] },
  { platform: 'Mega-CD', category: 'mega-cd', label: 'Mega-CD', searches: [], patterns: [/\bmega[\s-]*cd\b/, /\bsega\s*cd\b/] },
  { platform: 'Saturn', category: 'saturn', label: 'Saturn', searches: [], patterns: [/\bsega\s*saturn\b/] },
  { platform: 'Dreamcast', category: 'dreamcast', label: 'Dreamcast', searches: [], patterns: [/\bdreamcast\b/] }
];

export const SEGA_PLATFORMS = ['Mega Drive', 'Master System', 'Mega-CD', 'Saturn', 'Dreamcast'];

// OLX text identity, moved verbatim from olx-discovery-evidence.mjs (text is normalized).
// The order is significant: GBA SP before GBA, Wii U before Wii, NES last among Nintendo.
const OLX_PLATFORM_TEXT_TARGETS = [
  { order: 100, target: 'GBA SP', matches: (text) => /game\s*boy\s*advance\s*sp|gameboy\s*advance\s*sp|\bgba\s*sp\b/.test(text) },
  { order: 110, target: 'GameCube', matches: (text) => /game\s*cube|gamecube|\bngc\b/.test(text) },
  { order: 120, target: 'PS1', matches: (text) => /playstation\s*(?:1|one)|\bps1\b|\bpsx\b/.test(text) },
  { order: 130, target: 'PS2', matches: (text) => /playstation\s*2|\bps2\b/.test(text) },
  { order: 140, target: 'SNES', matches: (text) => /\bsnes\b|super nintendo/.test(text) },
  { order: 150, target: 'N64', matches: (text) => /nintendo\s*64|\bn64\b/.test(text) },
  { order: 160, target: 'GBA', matches: (text) => /game\s*boy\s*advance|gameboy\s*advance|\bgba\b/.test(text) },
  { order: 170, target: 'GBC', matches: (text) => /game\s*boy\s*colou?r|gameboy\s*colou?r|\bgbc\b/.test(text) },
  { order: 180, target: 'Game Boy', matches: (text) => /game\s*boy|gameboy/.test(text) },
  { order: 190, target: 'Wii U', matches: (text) => /wii\s*u/.test(text) },
  { order: 200, target: '3DS', matches: (text) => /\b3ds\b/.test(text) },
  { order: 210, target: 'DS', matches: (text) => /\b(?:nintendo\s*)?ds\b/.test(text) },
  { order: 220, target: 'Wii', matches: (text) => /\bwii\b/.test(text) },
  { order: 230, target: 'Switch', matches: (text) => /nintendo\s*switch|\bswitch\b/.test(text) },
  { order: 240, target: 'NES', matches: (text) => /\bnes\b|nintendo entertainment system/.test(text) },
  { order: 250, target: 'Mega Drive', matches: (text) => /\bmega\s*drive\b|\bgenesis\b/.test(text) },
  { order: 260, target: 'Master System', matches: (text) => /\bmaster\s*system\b/.test(text) },
  { order: 270, target: 'Mega-CD', matches: (text) => /\bmega[\s-]*cd\b|\bsega\s*cd\b/.test(text) },
  { order: 280, target: 'Saturn', matches: (text) => /\bsega\s*saturn\b/.test(text) },
  { order: 290, target: 'Dreamcast', matches: (text) => /\bdreamcast\b/.test(text) }
];

const OLX_PLATFORM_PRIORITY = [
  ['GameCube', 80], ['PS1', 70], ['PS2', 70],
  ['Mega Drive', 70], ['Master System', 70], ['Mega-CD', 70], ['Saturn', 70], ['Dreamcast', 70],
  ['NES', 60], ['SNES', 60], ['N64', 60], ['Game Boy', 55], ['GBC', 55], ['GBA', 55],
  ['GBA SP', 55], ['DS', 50], ['3DS', 50], ['Wii', 45], ['Wii U', 45], ['Switch', 40]
];

// Vinted review-queue base priority per console, moved verbatim from vinted-review-queue.mjs.
const VINTED_NINTENDO_REVIEW_PLATFORMS = ['NES', 'SNES', 'N64', 'Game Boy', 'GBC', 'GBA', 'GBA SP', 'DS', '3DS', 'Wii', 'Wii U', 'Switch'];
const VINTED_REVIEW_BASE_RULES = [
  { order: 30, apply: (ctx) => (ctx.platform === 'GameCube' ? 800 : null) },
  { order: 40, apply: (ctx) => (ctx.platform === 'PS1' || ctx.platform === 'PS2' ? 700 : null) },
  { order: 50, apply: (ctx) => (VINTED_NINTENDO_REVIEW_PLATFORMS.includes(ctx.platform) ? 600 : null) },
  { order: 70, apply: (ctx) => (SEGA_PLATFORMS.includes(ctx.platform) ? 350 : null) }
];

export const platformsTarget = {
  id: 'platforms',
  vintedReviewBaseRules: VINTED_REVIEW_BASE_RULES,
  // OLX detail fetches per round-robin turn for each console search group (moved from search-olx.mjs).
  olxDetailGroupWeights: [
    ['GameCube', 2], ['PS1', 2], ['PS2', 2], ['NES', 2], ['SNES', 2], ['N64', 2], ['Game Boy', 2],
    ['GBC', 2], ['GBA', 2], ['GBA SP', 2], ['DS', 2], ['3DS', 2], ['Wii', 2], ['Sega', 1]
  ],
  olxVisualBudgetBonuses: [
    (ctx) => (ctx.labels.has('GameCube') ? 60 : 0),
    (ctx) => (ctx.labels.has('PS1') || ctx.labels.has('PS2') ? 45 : 0)
  ],
  olxTextTargets: OLX_PLATFORM_TEXT_TARGETS,
  olxIdentityPriority: OLX_PLATFORM_PRIORITY,
  vintedTriageRules: [
    {
      // A bare console that is not a cheap lead and not a bundle is not a candidate.
      id: 'drop-standalone-console',
      order: 90,
      apply(ctx) {
        return ctx.consoleLike && !ctx.bundle ? { drop: true } : null;
      }
    },
    {
      id: 'explicit-platform-game',
      order: 100,
      apply(ctx) {
        const def = ctx.matchedPlatform();
        if (!(def && ctx.explicit?.platform === def.platform)) return null;
        const platform = def.platform;
        let score = SEGA_PLATFORMS.includes(platform) ? 58 : 70;
        let label = def.label;
        ctx.reasons.push(`${platform} is explicit in ${ctx.explicitSource}`);
        if (ctx.bundle) {
          score += 38;
          label = `${label} bundle`;
          ctx.reasons.push('Bundle/lot signal in title');
        }
        return { category: def.category, label, platform, score, confidence: 'high' };
      }
    }
  ],
  vintedReportSections: []
};
