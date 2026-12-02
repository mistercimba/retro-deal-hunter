import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const createGenerationId = () => randomUUID();

export async function atomicWriteText(destination, text, options = {}) {
  const directory = path.dirname(destination);
  await fs.mkdir(directory, { recursive: true });
  const temporary = path.join(directory, `.${path.basename(destination)}.${process.pid}.${randomUUID()}.tmp`);
  let handle;
  try {
    handle = await fs.open(temporary, 'wx');
    await handle.writeFile(String(text), 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await options.beforeRename?.({ temporary, destination });
    await fs.rename(temporary, destination);
  } catch (error) {
    await handle?.close().catch(() => {});
    await fs.rm(temporary, { force: true }).catch(() => {});
    throw error;
  }
}

export function stampGeneration(payload, generationId) {
  if (!payload || Array.isArray(payload) || typeof payload !== 'object') throw new TypeError('Generation JSON payloads must be objects');
  return { ...payload, generationId };
}

export async function atomicWriteJson(destination, payload, options) {
  await atomicWriteText(destination, `${JSON.stringify(payload, null, 2)}\n`, options);
}

export async function writeGeneration({
  manifestPath,
  generationId = createGenerationId(),
  json = [],
  text = [],
  beforeManifest
}) {
  const stamped = json.map(({ path: file, payload, compact = false }) => ({
    path: file,
    payload: stampGeneration(payload, generationId),
    compact
  }));
  await Promise.all([
    ...stamped.map(({ path: file, payload, compact }) => compact
      ? atomicWriteText(file, `${JSON.stringify(payload)}\n`)
      : atomicWriteJson(file, payload)),
    ...text.map(({ path: file, contents }) => atomicWriteText(file, contents))
  ]);
  await beforeManifest?.({ manifestPath, generationId });
  const manifest = { version: 1, generationId, completedAt: new Date().toISOString(), files: [...stamped, ...text].map(({ path: file }) => path.basename(file)) };
  await atomicWriteJson(manifestPath, manifest);
  return manifest;
}

export function assertMatchingGeneration(manifest, payloads) {
  if (!manifest?.generationId) throw new Error('Generation manifest has no generationId');
  for (const [name, payload] of Object.entries(payloads)) {
    if (payload?.generationId !== manifest.generationId) {
      throw new Error(`Generation mismatch for ${name}: expected ${manifest.generationId}, received ${payload?.generationId ?? 'none'}`);
    }
  }
}

export async function readConsistentGeneration(manifestPath, files) {
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const payloads = Object.fromEntries(await Promise.all(Object.entries(files).map(async ([name, file]) => [
    name,
    JSON.parse(await fs.readFile(file, 'utf8'))
  ])));
  assertMatchingGeneration(manifest, payloads);
  return { manifest, payloads };
}
