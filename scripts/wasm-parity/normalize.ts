// The form both sides are compared in (#4257). What is kept: every value, the
// order of arrays, Map / Set entries and records keyed by the input's own names,
// -0 and non-finite numbers. What is dropped: properties whose value is
// `undefined`, the key order of objects with a fixed set of fields, and shared
// references.

export type Normal = null | boolean | number | string | Normal[] | { [key: string]: Normal };

/** A key no AST field uses, so a Map never looks like a plain object. */
const TAG = "$";

/**
 * Fields holding a record keyed by names from the input. Core reads their order
 * (`style/serialize.ts`, `style/value-validator.ts`, the formatter), so it is
 * compared. `properties` is one only in a style rule; a node's is a fixed shape.
 */
const RECORDS = new Set(["declarationLocs", "declarationTrivia", "valueNodes", "annotationParams"]);

/** A container of another type is left to `normalize`, which keeps its type. */
const isPlain = (value: unknown): value is object =>
  typeof value === "object" &&
  value !== null &&
  !(Array.isArray(value) || value instanceof Map || value instanceof Set);

const isRecord = (owner: object, key: string) =>
  RECORDS.has(key) || (key === "properties" && "declarationLocs" in owner);

function record(value: object, inner: (v: unknown) => Normal): Normal {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return { [TAG]: "Record", v: entries.map(([k, v]) => [k, inner(v)]) };
}

export function normalize(value: unknown): Normal {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    if (Object.is(value, -0)) return { [TAG]: "number", v: "-0" };
    return Number.isFinite(value) ? value : { [TAG]: "number", v: String(value) };
  }
  if (Array.isArray(value))
    return value.map((v) => (v === undefined ? { [TAG]: "undefined" } : normalize(v)));
  if (value instanceof Map) {
    return { [TAG]: "Map", v: [...value].map(([k, v]) => [normalize(k), normalize(v)]) };
  }
  if (value instanceof Set) return { [TAG]: "Set", v: [...value].map(normalize) };
  if (typeof value === "object") {
    // No prototype, so that a `__proto__` property is kept like any other.
    const out = Object.create(null) as { [key: string]: Normal };
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v === undefined) continue;
      if (isPlain(v) && isRecord(value, key)) {
        // `annotationParams` holds one record of parameters per annotation.
        const inner =
          key === "annotationParams"
            ? (p: unknown) => (isPlain(p) ? record(p, normalize) : normalize(p))
            : normalize;
        out[key] = record(v, inner);
      } else out[key] = normalize(v);
    }
    return out;
  }
  throw new TypeError(`cannot compare a ${typeof value}`);
}

/**
 * The first places two normalized values differ, as `path: expected -> actual`.
 * Array indexes are written as `[]` by {@link fieldOf} when differences are counted.
 */
export function differences(expected: Normal, actual: Normal, limit = 5): string[] {
  const out: string[] = [];
  const show = (v: Normal | undefined) =>
    v === undefined ? "(absent)" : JSON.stringify(v).slice(0, 120);
  const walk = (a: Normal | undefined, b: Normal | undefined, path: string): void => {
    if (out.length >= limit) return;
    const both = typeof a === "object" && typeof b === "object" && a !== null && b !== null;
    if (!both || Array.isArray(a) !== Array.isArray(b)) {
      if (a !== b) out.push(`${path || "."}: ${show(a)} -> ${show(b)}`);
      return;
    }
    const x = a as { [key: string]: Normal };
    const y = b as { [key: string]: Normal };
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
      walk(x[key], y[key], Array.isArray(a) ? `${path}[${key}]` : `${path}.${key}`);
    }
  };
  walk(expected, actual, "");
  return out;
}

/** The field a difference is in, without its indexes: what progress is counted by. */
export function fieldOf(difference: string): string {
  return difference.slice(0, difference.indexOf(": ")).replace(/\[\d+\]/g, "[]");
}
