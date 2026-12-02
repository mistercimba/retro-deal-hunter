import { CEX_MATCHER_POLICY_VERSION } from './cex-match.mjs';
import { BUNDLE_PARSER_POLICY_VERSION } from './bundle-parser.mjs';
import { MARKETPLACE_PC_MATCHER_VERSION } from './marketplace-pricecharting-cache.mjs';
import { PRICECHARTING_LOCAL_MATCHER_VERSION } from './pricecharting-local-catalog.mjs';
import { MARKETPLACE_VALUATION_POLICY_VERSION } from './marketplace-valuation.mjs';
import { DEAL_SCORE_POLICY_VERSION } from './deal-score.mjs';

export const VALUATION_REPORT_POLICY_COMPONENTS = Object.freeze({
  cexMatcher: CEX_MATCHER_POLICY_VERSION,
  bundleParser: BUNDLE_PARSER_POLICY_VERSION,
  pricechartingMatcher: MARKETPLACE_PC_MATCHER_VERSION,
  pricechartingLocalMatcher: PRICECHARTING_LOCAL_MATCHER_VERSION,
  valuation: MARKETPLACE_VALUATION_POLICY_VERSION,
  dealScore: DEAL_SCORE_POLICY_VERSION
});

// This deliberately changes whenever any policy component changes, making persisted
// valuations and classifications auditable as one indivisible derived report.
export const VALUATION_REPORT_POLICY_VERSION = Object.entries(VALUATION_REPORT_POLICY_COMPONENTS)
  .map(([name, version]) => `${name}:${version}`)
  .join('|');

export function isCurrentValuationReport(payload) {
  return payload?.meta?.valuationReportPolicyVersion === VALUATION_REPORT_POLICY_VERSION;
}
