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
