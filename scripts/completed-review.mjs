import fs from 'node:fs/promises';
import { readConsistentGeneration } from './atomic-write.mjs';

async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

export async function readCompletedReview(manifestPath, reviewPath) {
  const [manifestExists, reviewExists] = await Promise.all([exists(manifestPath), exists(reviewPath)]);
  if (!manifestExists && !reviewExists) return { items: [] };
  if (!manifestExists) throw new Error(`Review component exists without generation manifest: ${reviewPath}`);
  if (!reviewExists) throw new Error(`Generation manifest exists without review component: ${manifestPath}`);
  const { payloads } = await readConsistentGeneration(manifestPath, { review: reviewPath });
  return payloads.review;
}
