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

const SEGA_PLATFORMS = ['Mega Drive', 'Master System', 'Mega-CD', 'Saturn', 'Dreamcast'];

export const platformsTarget = {
  id: 'platforms',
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
