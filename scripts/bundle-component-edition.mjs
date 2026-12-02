import { cexEditionFlags, normalizeCexVariantText } from './cex-variant-signals.mjs';

function editionIdentity(value) {
  const keys = Object.entries(cexEditionFlags(value)).filter(([, active]) => active).map(([key]) => key);
  if (keys.length) return keys.join('|');
  return /^(?:standard|normal)(?: edition)?$/.test(normalizeCexVariantText(value)) ? 'standard' : null;
}

/** Unknown observations cannot erase identity; incompatible explicit identities
 * remain sticky evidence until a caller explicitly resolves the conflict. */
export function mergeComponentEditionEvidence(existing, incoming) {
  const labels = [...new Set([
    ...(existing.editionObservations ?? [existing.edition]),
    ...(incoming.editionObservations ?? [incoming.edition])
  ].filter((value) => editionIdentity(value)).map((value) => String(value).trim()))].sort();
  const identities = new Set(labels.map(editionIdentity));
  if (existing.editionConflict || incoming.editionConflict || identities.size > 1) {
    existing.edition = labels.join(' / ');
    existing.editionObservations = labels;
    existing.editionConflict = true;
  } else if (!editionIdentity(existing.edition) && labels.length) {
    existing.edition = labels[0];
  } else if (existing.edition == null && incoming.edition != null) {
    existing.edition = incoming.edition;
  }
  return existing;
}

export function componentHasEditionConflict(component) {
  if (component.editionConflict) return true;
  // Titles may already carry an explicit edition independently of metadata.
  const inTitle = Object.values(cexEditionFlags(component.title)).some(Boolean)
    ? component.title : null;
  return mergeComponentEditionEvidence({ ...component }, { edition: inTitle }).editionConflict === true;
}
