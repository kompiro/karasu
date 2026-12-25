// How two results of a rendering unit are compared (#4257):
// numbers within a tolerance, everything else exactly, in the encoded form.

/** Coordinates before the SVG: half of what two rounded decimals may be apart, plus float noise. */
const TOLERANCE = 0.01 + 1e-6;

type Tagged = { $: string; v?: unknown };
const isTagged = (value: unknown): value is Tagged =>
  typeof value === "object" && value !== null && "$" in value;

/** A finite number, also when it is written as the tagged -0. */
function finite(value: unknown): number | undefined {
  if (typeof value === "number") return value;
  if (isTagged(value) && value.$ === "number" && value.v === "-0") return 0;
  return undefined;
}

/** The first places two encoded values differ, as `path: expected -> actual`. */
export function differences(
  expected: unknown,
  actual: unknown,
  limit = 5,
  tolerance = TOLERANCE,
): string[] {
  const out: string[] = [];
  const show = (v: unknown) =>
    v === undefined ? "(absent)" : (JSON.stringify(v) ?? "").slice(0, 120);
  const walk = (a: unknown, b: unknown, path: string): void => {
    if (out.length >= limit) return;
    const [x, y] = [finite(a), finite(b)];
    if (x !== undefined && y !== undefined) {
      if (Math.abs(x - y) > tolerance) out.push(`${path || "."}: ${x} -> ${y}`);
      return;
    }
    const both =
      typeof a === "object" &&
      typeof b === "object" &&
      a !== null &&
      b !== null;
    if (!both || Array.isArray(a) !== Array.isArray(b)) {
      if (a !== b) out.push(`${path || "."}: ${show(a)} -> ${show(b)}`);
      return;
    }
    const [m, n] = [a as Record<string, unknown>, b as Record<string, unknown>];
    for (const key of new Set([...Object.keys(m), ...Object.keys(n)])) {
      walk(
        m[key],
        n[key],
        Array.isArray(a) ? `${path}[${key}]` : `${path}.${key}`,
      );
    }
  };
  walk(expected, actual, "");
  return out;
}
