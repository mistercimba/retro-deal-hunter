const finitePositive = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

/**
 * Pure scheduling signal. This never changes request budgets; it only helps
 * scarce visual/deep slots prefer lots with more potentially useful contents
 * per euro when the bundle parser already has enough local evidence.
 */
export function bundleBudgetPriorityBonus(signals = {}) {
  const unit = finitePositive(signals?.bundleUnitPrice);
  const boxed = finitePositive(signals?.boxedUnitPrice);
  const density = finitePositive(signals?.identifiedValueDensity);
  let score = 0;

  if (unit !== null) {
    if (unit <= 5) score += 140;
    else if (unit <= 10) score += 90;
    else if (unit <= 20) score += 45;
  }

  if (boxed !== null) {
    if (boxed <= 15) score += 60;
    else if (boxed <= 25) score += 30;
  }

  if (density !== null) {
    if (density >= 0.15) score += 90;
    else if (density >= 0.08) score += 45;
  }

  return score;
}
