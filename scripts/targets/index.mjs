// Target registry (#19). Each search target is defined in one module; the pipeline stages
// read this registry instead of naming targets themselves.
// Adding a target = one module here + its search configuration.
// Retiring a target = remove its import from TARGETS and delete its module.
import { zeldaTarget } from './zelda.mjs';
import { magicTarget } from './magic.mjs';
import { bundleTarget } from './bundle.mjs';
import { consoleLeadTarget } from './console-lead.mjs';
import { platformsTarget } from './platforms.mjs';

export const TARGETS = Object.freeze([zeldaTarget, magicTarget, bundleTarget, consoleLeadTarget, platformsTarget]);

function collect(key) {
  return TARGETS
    .flatMap((target) => (target[key] ?? []).map((entry) => ({ ...entry, targetId: target.id })))
    .sort((a, b) => a.order - b.order);
}

// Vinted triage cascade: the first rule that returns a result decides the listing.
export const VINTED_TRIAGE_RULES = Object.freeze(collect('vintedTriageRules'));

// Target-owned sections of data/candidates.md, in display order.
export const VINTED_REPORT_SECTIONS = Object.freeze(collect('vintedReportSections'));

// ---- OLX
const flat = (key) => TARGETS.flatMap((target) => target[key] ?? []);
const ordered = (key) => Object.freeze(
  TARGETS.flatMap((target) => (target[key] ?? []).map((entry) => ({ ...entry, targetId: target.id })))
    .sort((a, b) => a.order - b.order)
);

// Text identity cascade (normalized text): the first target whose pattern matches wins.
export const OLX_TEXT_TARGETS = ordered('olxTextTargets');

export function inferOlxTargetFromNormalizedText(text) {
  for (const rule of OLX_TEXT_TARGETS) if (rule.matches(text)) return rule.target;
  return null;
}

// Identities that are never console hardware (a Zelda game, a Magic lot).
export const OLX_NON_HARDWARE_IDENTITIES = Object.freeze(new Set(flat('olxNonHardwareIdentities')));

// Review-priority base per identified target, plus floors that targets impose.
export const OLX_IDENTITY_PRIORITY = Object.freeze(new Map(flat('olxIdentityPriority')));
export const OLX_PRIORITY_FLOORS = Object.freeze(flat('olxPriorityFloors'));

// Deal type: identity-owned types first, then the generic single-game guard (in search-olx),
// then target rules in order; the default is 'Single'.
export const OLX_IDENTITY_DEAL_TYPES = Object.freeze(flat('olxIdentityDealTypes'));
export const OLX_DEAL_TYPE_RULES = ordered('olxDealTypeRules');

// Target reasons added to shouldReject, and bonuses summed into the deal score.
export const OLX_REJECT_RULES = Object.freeze(flat('olxRejectRules'));
export const OLX_SCORE_BONUSES = Object.freeze(flat('olxScoreBonuses'));

// Quality-filter rules: the first that returns a reason rejects the listing.
export const OLX_QUALITY_REJECT_RULES = ordered('olxQualityRejectRules');

// Strategic discovery exceptions, by target.
export const OLX_STRATEGIC_DISCOVERY = Object.freeze(new Map(flat('olxStrategicDiscovery').map((rule) => [rule.target, rule])));

// ---- Vinted review queue, platform correction and Fresh
// Pre-detail rejects owned by targets run before the generic accessory/platform checks.
export const VINTED_PRE_DETAIL_REJECT_RULES = ordered('vintedPreDetailRejectRules');
// Review base priority: the first rule that answers decides (default 220 in vinted-review-queue).
export const VINTED_REVIEW_BASE_RULES = ordered('vintedReviewBaseRules');
// Bonuses added to the review priority.
export const VINTED_REVIEW_BONUSES = Object.freeze(flat('vintedReviewBonuses'));
// Category/label kept when title evidence corrects the platform; default is the platform's own.
export const VINTED_PLATFORM_CORRECTIONS = ordered('vintedPlatformCorrections');
// Extra Fresh platform aliases owned by targets (e.g. 'zelda nes' -> NES).
export const FRESH_PLATFORM_ALIASES = Object.freeze(flat('freshPlatformAliases'));

// ---- OLX search groups, photo budget and Fresh cards
// Detail fetches per round-robin turn for each search group label (1 when not declared).
export const OLX_DETAIL_GROUP_WEIGHTS = Object.freeze(new Map(flat('olxDetailGroupWeights')));
// Bonuses added to the OLX photo-review priority (ctx: lowercase text, search labels).
export const OLX_VISUAL_BUDGET_BONUSES = Object.freeze(flat('olxVisualBudgetBonuses'));
// Search labels that carry an identity of their own on OLX Fresh cards.
export const OLX_FRESH_SEARCH_IDENTITIES = Object.freeze(new Map(flat('olxFreshSearchIdentities').map((rule) => [rule.label, rule])));
