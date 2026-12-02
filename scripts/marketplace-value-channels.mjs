const finiteMoney = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
  ? Number(Number(value).toFixed(2))
  : null;

const spread = (reference, ask) => reference !== null && ask !== null
  ? Number((reference - ask).toFixed(2))
  : null;

/**
 * Report-only separation between market value and liquidation value.
 *
 * Market value preserves the existing conservative valuation reference used by
 * Deal Score. Liquidation value is CeX buyback telemetry only and must not be
 * consumed as a market reference or promotion signal without an explicit
 * future policy change.
 */
export function buildMarketplaceValueChannels(valuation = {}) {
  const askPrice = finiteMoney(valuation?.askPrice);
  const marketReferenceEur = finiteMoney(valuation?.conservativeReferenceEur);
  const targetCount = Math.max(0, Number(valuation?.coverage?.targetCount) || 0);
  const compatibleCount = Math.max(0, Number(valuation?.coverage?.cexExactCount) || 0);
  const fullCompatibleCoverage = targetCount > 0 && compatibleCount === targetCount;
  const allHighConfidence = fullCompatibleCoverage && Boolean(valuation?.coverage?.cexAllHighConfidence);

  // CeX totals may exist for only the matched subset. Never present those
  // partial sums as the liquidation value of the whole listing/bundle.
  const cashEur = fullCompatibleCoverage ? finiteMoney(valuation?.cex?.cashTotal) : null;
  const voucherEur = fullCompatibleCoverage ? finiteMoney(valuation?.cex?.voucherTotal) : null;
  const cashSpreadEur = spread(cashEur, askPrice);
  const voucherSpreadEur = spread(voucherEur, askPrice);

  const status = !fullCompatibleCoverage
    ? 'unavailable'
    : allHighConfidence
      ? 'full-high-confidence'
      : 'full-nonhigh-confidence';

  return {
    marketValue: {
      referenceEur: marketReferenceEur,
      source: valuation?.conservativeReferenceSource ?? null,
      askSpreadEur: spread(marketReferenceEur, askPrice),
      channel: 'market',
      dealScoreReference: true
    },
    liquidationValue: {
      source: 'CeX condition-compatible buyback',
      channel: 'liquidation',
      status,
      advisoryOnly: true,
      targetCount,
      compatibleCount,
      fullCompatibleCoverage,
      allHighConfidence,
      cashEur,
      voucherEur,
      cashSpreadEur,
      voucherSpreadEur,
      cashAboveAskObserved: cashSpreadEur !== null && cashSpreadEur > 0,
      voucherAboveAskObserved: voucherSpreadEur !== null && voucherSpreadEur > 0,
      cashArbitrageCandidate: allHighConfidence && cashSpreadEur !== null && cashSpreadEur > 0,
      voucherArbitrageCandidate: allHighConfidence && voucherSpreadEur !== null && voucherSpreadEur > 0
    }
  };
}
