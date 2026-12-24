// The form both sides are compared in (#4257, docs/design/rust-core-migration.md
// 「一致」の定義). What is kept: every value, Map / Set contents in insertion
// order, array order, -0 and non-finite numbers. What is dropped: properties
// whose value is `undefined`, object key order, and shared references.

export type Normal = null | boolean | number | string | Normal[] | { [key: string]: Normal };

/** A key no AST field uses, so a Map never looks like a plain object. */
const TAG = "$";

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
    const out: { [key: string]: Normal } = {};
    for (const key of Object.keys(value).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = normalize(v);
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
