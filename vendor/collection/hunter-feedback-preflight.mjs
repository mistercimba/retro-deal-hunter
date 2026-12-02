import { createHash } from "node:crypto";
import { normalizeFeedbackState } from "./hunter-feedback-state.mjs";

export const MAX_FEEDBACK_BYTES = 1024 * 1024;
const DOMAINS = ["listings", "sellers", "wantedTargets", "reviews"];
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const unavailable = reason => ({ status: "unavailable", reason });
const hash = text => createHash("sha256").update(text).digest("hex");

function rejectDuplicateKeys(text) {
  const stack = [];
  // JSON.parse has already validated syntax; tokenize strings as whole units.
  for (const [token] of text.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g)) {
    const current = stack.at(-1);
    if (token === "{") stack.push({ keys: new Set(), expectingKey: true });
    else if (token === "[") stack.push(null);
    else if (token === "}" || token === "]") stack.pop();
    else if (token === "," && current) current.expectingKey = true;
    else if (token.startsWith('"') && current?.expectingKey) {
      const key = JSON.parse(token);
      if (current.keys.has(key)) throw new TypeError("duplicate");
      current.keys.add(key);
      current.expectingKey = false;
    }
  }
}

function canonical(value, depth = 0, budget = { remaining: 100000 }) {
  if (depth > 32 || --budget.remaining < 0) throw new RangeError("limit");
  if (typeof value === "number" && (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))) throw new TypeError("number");
  if (Array.isArray(value)) return value.map(item => canonical(item, depth + 1, budget));
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key], depth + 1, budget)]));
  return value;
}

/** Inspection only: never returns, normalizes, writes or activates the source payload. */
export function inspectFeedbackMigration(text) {
  if (typeof text !== "string") return unavailable("invalid-json");
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > MAX_FEEDBACK_BYTES) return unavailable("too-large");
  let input;
  try { input = JSON.parse(text); } catch { return unavailable("invalid-json"); }
  if (!object(input)) return unavailable("invalid-state");
  if (input.version !== 1) return unavailable("unsupported-version");
  // Core domains must be explicit. Only reviews may be absent in older v1 state.
  if (!object(input.listings) || !object(input.sellers) || !Array.isArray(input.wantedTargets)
    || (Object.hasOwn(input, "reviews") && !object(input.reviews))) return unavailable("invalid-state");
  let semanticSha256;
  try {
    rejectDuplicateKeys(text);
    // Bound nesting before the legacy validator touches arbitrary record fields.
    semanticSha256 = hash(JSON.stringify(canonical(input)));
    // Validate with the current operational rules, but retain every original field.
    normalizeFeedbackState(input);
  } catch (error) {
    return unavailable(error instanceof RangeError ? "limits" : "invalid-state");
  }
  const counts = Object.fromEntries(DOMAINS.map(key => [key,
    Array.isArray(input[key]) ? input[key].length : Object.keys(input[key] ?? {}).length]));
  const statuses = Object.values(input.listings).reduce((result, record) => {
    result[record.status] = (result[record.status] ?? 0) + 1;
    return result;
  }, {});
  return {
    status: "available", version: 1, bytes,
    byteSha256: hash(text), semanticSha256, counts, statuses,
    reviewsWithLastPresented: Object.values(input.reviews ?? {}).filter(record => Object.hasOwn(record, "lastPresented")).length,
    // Unknown field names/values can themselves be private; report only the count.
    additionalTopLevelFields: Object.keys(input).filter(key => key !== "version" && !DOMAINS.includes(key)).length,
    mode: "inspection-only",
  };
}

/** Exact JSON values must survive; object key ordering/whitespace may differ. */
export function compareFeedbackMigration(sourceText, candidateText) {
  const source = inspectFeedbackMigration(sourceText);
  const candidate = inspectFeedbackMigration(candidateText);
  if (source.status !== "available" || candidate.status !== "available") {
    return { status: "unavailable", reason: "invalid-comparison", source, candidate };
  }
  const equivalent = source.semanticSha256 === candidate.semanticSha256;
  return { status: "available", equivalent, reason: equivalent ? "preserved" : "content-differs", source, candidate };
}


export function parseBoundedFeedbackJson(text) {
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > MAX_FEEDBACK_BYTES) throw new TypeError("invalid");
  const value = JSON.parse(text);
  rejectDuplicateKeys(text);
  canonical(value);
  return value;
}
