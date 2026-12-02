import { safeVisualComponentsForBundle } from './olx-listing-evidence.mjs';
import { correctVintedTriagePlatform, vintedPlatformDef } from './vinted-platform-evidence.mjs';

const VISUAL_RISK_TYPES = new Set(['repro-risk', 'fake-risk', 'counterfeit-risk', 'packaging-only']);

function rowId(row) {
  return String(row?.candidate?.id ?? row?.detail?.id ?? '').trim();
}

function candidateVisualBoost(candidate) {
  const triage = candidate?.triage ?? {};
  const category = String(triage.category ?? '');
  const platform = String(triage.platform ?? '');
  let boost = 0;

  if (category === 'zelda-nes') boost = 100_000;
  else if (category.startsWith('zelda-')) boost = 90_000;
  else if (platform === 'GameCube') boost = 60_000;
  else if (platform === 'PS1' || platform === 'PS2') boost = 50_000;

  if (triage.isBundle) boost += 30_000;
  if (triage.isConsoleLead) boost += 15_000;
  return boost;
}

function prepareCandidate(candidate) {
  const boost = candidateVisualBoost(candidate);
  if (boost <= 0) return candidate;
  const triage = candidate?.triage ?? {};
  const warnings = Array.isArray(triage.warnings)
    ? triage.warnings
    : (triage.warnings ? [String(triage.warnings)] : []);
  return {
    ...candidate,
    triage: {
      ...triage,
      score: (Number(triage.score) || 0) + boost,
      warnings: [...new Set([...warnings, 'Inspect collector-priority thumbnail'])]
    }
  };
}

function freshCandidateEligible(candidate) {
  return Boolean(candidate?.id && candidate?.photoUrl && candidateVisualBoost(candidate) > 0);
}

function completedVisualDiscovery(row) {
  const evidence = row?.listingEvidence;
  if (evidence?.visualEvidenceStatus !== 'completed') return false;
  if (safeVisualComponentsForBundle(evidence).length > 0) return true;
  return (Array.isArray(evidence?.visualEvidence) ? evidence.visualEvidence : []).some((finding) =>
    Number(finding?.confidence) >= 0.85 && VISUAL_RISK_TYPES.has(String(finding?.type ?? '')));
}

function projectVisualRow(original, visual) {
  const next = { ...original };
  for (const key of ['listingEvidence', 'visualBundleParse', 'skipAutomatedValuation', 'visualEvidenceCacheHit', 'visualPlatformCorrection']) {
    if (Object.prototype.hasOwnProperty.call(visual, key)) next[key] = visual[key];
  }

  const correction = visual?.visualPlatformCorrection;
  const def = correction?.platform ? vintedPlatformDef(correction.platform) : null;
  if (def && original?.candidate?.triage) {
    next.candidate = {
      ...original.candidate,
      triage: correctVintedTriagePlatform(original.candidate.triage, def, { source: 'visual' })
    };
  }
  return next;
}

export function buildVintedVisualInput(reviewItems = [], freshCandidates = []) {
  const rows = [];
  const seen = new Set();
  let detailBackedInputCount = 0;
  let freshCandidateInputCount = 0;

  for (const row of Array.isArray(reviewItems) ? reviewItems : []) {
    const id = rowId(row);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    rows.push({
      ...row,
      candidate: prepareCandidate(row?.candidate ?? {})
    });
    detailBackedInputCount += 1;
  }

  for (const candidate of Array.isArray(freshCandidates) ? freshCandidates : []) {
    const id = String(candidate?.id ?? '').trim();
    if (!id || seen.has(id) || !freshCandidateEligible(candidate)) continue;
    seen.add(id);
    rows.push({
      candidate: prepareCandidate(candidate),
      visualOriginalCandidate: candidate,
      visualInputSource: 'fresh-thumbnail'
    });
    freshCandidateInputCount += 1;
  }

  return {
    rows,
    detailBackedInputCount,
    freshCandidateInputCount,
    visualInputCount: rows.length
  };
}

export function projectVintedVisualRowsToReview(visualRows = [], reviewItems = []) {
  const rows = Array.isArray(visualRows) ? visualRows : [];
  const originals = Array.isArray(reviewItems) ? reviewItems : [];
  const visualById = new Map();
  for (const row of rows) {
    const id = rowId(row);
    if (id) visualById.set(id, row);
  }

  const projected = originals.map((original) => {
    const id = rowId(original);
    const visual = id ? visualById.get(id) : null;
    return visual ? projectVisualRow(original, visual) : original;
  });

  const seen = new Set(projected.map(rowId).filter(Boolean));
  for (const visual of rows) {
    const id = rowId(visual);
    if (!id || seen.has(id) || visual?.visualInputSource !== 'fresh-thumbnail' || !completedVisualDiscovery(visual)) continue;
    const originalCandidate = visual?.visualOriginalCandidate ?? visual?.candidate;
    projected.push(projectVisualRow({ candidate: originalCandidate }, visual));
    seen.add(id);
  }

  return projected;
}

export { candidateVisualBoost };
