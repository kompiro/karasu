// Arguments and results as JSON lines (#4257), without losing what JSON drops:
// Map, Set, `undefined` inside an array, -0 and non-finite numbers.

const TAG = "$";
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export function encode(value: unknown): Json {
  if (value === undefined) return { [TAG]: "undefined" };
  if (value === null || typeof value === "boolean" || typeof value === "string")
    return value;
  if (typeof value === "number") {
    if (Object.is(value, -0)) return { [TAG]: "number", v: "-0" };
    return Number.isFinite(value)
      ? value
      : { [TAG]: "number", v: String(value) };
  }
  if (Array.isArray(value)) return value.map(encode);
  if (value instanceof Map) {
    return {
      [TAG]: "Map",
      v: [...value].map(([k, v]) => [encode(k), encode(v)]),
    };
  }
  if (value instanceof Set) return { [TAG]: "Set", v: [...value].map(encode) };
  if (typeof value === "object") {
    const out: { [key: string]: Json } = {};
    for (const [k, v] of Object.entries(value))
      if (v !== undefined) out[k] = encode(v);
    return out;
  }
  throw new TypeError(`cannot record a ${typeof value}`);
}

export function decode(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(decode);
  const node = value as { [key: string]: unknown };
  switch (node[TAG]) {
    case undefined:
      return Object.fromEntries(
        Object.entries(node).map(([k, v]) => [k, decode(v)]),
      );
    case "undefined":
      return undefined;
    case "number":
      return Number(node.v);
    case "Map":
      return new Map(
        (node.v as [unknown, unknown][]).map(([k, v]) => [
          decode(k),
          decode(v),
        ]),
      );
    case "Set":
      return new Set((node.v as unknown[]).map(decode));
    default:
      throw new TypeError(`unknown tag ${String(node[TAG])}`);
  }
}
