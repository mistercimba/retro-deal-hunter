import { open } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { MAX_FEEDBACK_BYTES, inspectFeedbackMigration, compareFeedbackMigration } from "../vendor/collection/hunter-feedback-preflight.mjs";
export { MAX_FEEDBACK_BYTES, inspectFeedbackMigration, compareFeedbackMigration };
const unavailable = reason => ({ status: "unavailable", reason });

async function readBounded(filePath) {
  let file;
  try {
    file = await open(filePath, "r");
    const bytes = Buffer.alloc(MAX_FEEDBACK_BYTES + 1);
    let length = 0;
    while (length < bytes.length) {
      const next = await file.read(bytes, length, bytes.length - length, null);
      if (!next.bytesRead) break;
      length += next.bytesRead;
    }
    if (length > MAX_FEEDBACK_BYTES) return { error: unavailable("too-large") };
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)) };
  } catch { return { error: unavailable("read-failed") }; }
  finally { await file?.close().catch(() => {}); }
}

export async function runFeedbackPreflight(args) {
  if (args.length < 1 || args.length > 2) return unavailable("usage");
  const source = await readBounded(args[0]);
  if (source.error) return source.error;
  if (args.length === 1) return inspectFeedbackMigration(source.text);
  const candidate = await readBounded(args[1]);
  if (candidate.error) return candidate.error;
  return compareFeedbackMigration(source.text, candidate.text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await runFeedbackPreflight(process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exitCode = result.status === "available" && result.equivalent !== false ? 0 : 1;
}
