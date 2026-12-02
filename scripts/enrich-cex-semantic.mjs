import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  sanitizeOlxReviewPayload,
  sanitizeVintedReviewPayload
} from './semantic-review-input.mjs';
import { writeGeneration } from './atomic-write.mjs';
import { readCompletedReview } from './completed-review.mjs';
import { writeDealShortlist } from './deal-shortlist.mjs';
import { projectHuntTargetsFile } from './hunt-target-projection.mjs';
import { seedMarketplaceCexCacheFromReviewFiles } from './cex-local-cache-seed.mjs';

const DATA_DIR = path.resolve('data');
const INPUTS = [
  {
    path: process.env.VINTED_REVIEW_PATH || path.join(DATA_DIR, 'new-review.json'), sanitize: sanitizeVintedReviewPayload, label: 'Vinted',
    manifestPath: process.env.VINTED_REVIEW_MANIFEST_PATH || path.join(DATA_DIR, 'enrich-new-generation.json')
  },
  {
    path: process.env.OLX_REVIEW_PATH || path.join(DATA_DIR, 'olx-new-review.json'), sanitize: sanitizeOlxReviewPayload, label: 'OLX',
    manifestPath: process.env.OLX_REVIEW_MANIFEST_PATH || path.join(DATA_DIR, 'olx-review-generation.json')
  }
];

const temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'cex-semantic-'));
try {
  for (const input of INPUTS) {
    // Validate the selected review + manifest pair before transforming it. The
    // transformed copy is a distinct completed generation and must not borrow
    // the selected generation's manifest.
    const completed = await readCompletedReview(input.manifestPath, input.path);
    const sanitized = input.sanitize(completed);
    const temporaryPath = path.join(temporaryDirectory, path.basename(input.path));
    const temporaryManifestPath = path.join(temporaryDirectory, `${input.label.toLowerCase()}-review-generation.json`);
    await writeGeneration({
      manifestPath: temporaryManifestPath,
      json: [{ path: temporaryPath, payload: sanitized.payload }]
    });
    if (input.label === 'Vinted') {
      process.env.VINTED_REVIEW_PATH = temporaryPath;
      process.env.VINTED_REVIEW_MANIFEST_PATH = temporaryManifestPath;
    } else {
      process.env.OLX_REVIEW_PATH = temporaryPath;
      process.env.OLX_REVIEW_MANIFEST_PATH = temporaryManifestPath;
    }
    if (sanitized.meta.semanticFilteredCount || sanitized.meta.semanticSanitizedCount || sanitized.meta.valuationFilteredCount) {
      console.log(
        `${input.label} CeX input guard: ${sanitized.meta.semanticSanitizedCount} semantic sanitized, ` +
        `${sanitized.meta.semanticFilteredCount} wanted-only filtered, ` +
        `${sanitized.meta.valuationFilteredCount ?? 0} unsafe valuation filtered.`
      );
    }
  }

  await seedMarketplaceCexCacheFromReviewFiles({
    vintedReviewPath: process.env.VINTED_REVIEW_PATH,
    olxReviewPath: process.env.OLX_REVIEW_PATH
  });
  await import('./enrich-cex.mjs');
  await writeDealShortlist();
  // Projection is deliberately last: valuation, Deal Score, shortlist selection
  // and notification decisions are already complete before PLAN metadata exists.
  await projectHuntTargetsFile(path.join(DATA_DIR, 'deal-shortlist.json'));
} finally {
  await fs.rm(temporaryDirectory, { recursive: true, force: true });
}
