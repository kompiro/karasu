// An SVG as the value that is compared (#4257): its elements in document order,
// with the numbers of a coordinate attribute as numbers.

/** Attributes that hold coordinates and lengths. The numbers in others (`data-*`, colours) are text. */
const GEOMETRY = new Set(
  "d points transform viewBox x y x1 y1 x2 y2 cx cy r rx ry dx dy width height".split(
    " ",
  ),
);
/** A scale moves what it holds by a multiple, so its error counts that much more. */
const SCALE_WEIGHT = 100;
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

type Value = string | (string | number)[];
/**
 * `{ rect: { x: [12], fill: "#fff" }, order: "x fill" }`, `{ "/rect": {}, order: "" }`,
 * or `{ text: "…" }` between tags.
 */
export type SvgPart = Record<string, Record<string, Value> | string>;

function valueOf(name: string, text: string): Value {
  if (!GEOMETRY.has(name)) return text;
  const out: (string | number)[] = [];
  let end = 0;
  for (const match of text.matchAll(NUMBER)) {
    if (match.index > end) out.push(text.slice(end, match.index));
    const factor = /scale\([^)]*$/.test(text.slice(0, match.index));
    out.push(Number(match[0]) * (factor ? SCALE_WEIGHT : 1));
    end = match.index + match[0].length;
  }
  if (end < text.length) out.push(text.slice(end));
  return out;
}

export function svgParts(svg: string): SvgPart[] {
  const parts: SvgPart[] = [];
  let end = 0;
  // An attribute value holds no `<`, but an icon's own markup may leave a `>` in one.
  for (const match of svg.matchAll(
    /<(\/?[^\s/>]+)((?:\s+[^\s=/>]+(?:="[^"]*")?)*)\s*(\/?)>/g,
  )) {
    if (match.index > end) parts.push({ text: svg.slice(end, match.index) });
    end = match.index + match[0].length;
    const [, tag = "", attributes = "", closed = ""] = match;
    const own: Record<string, Value> = {};
    for (const [, name = "", value = ""] of attributes.matchAll(
      /([^\s=]+)(?:="([^"]*)")?/g,
    )) {
      // A repeated attribute stays visible.
      own[name in own ? `${name} again` : name] = valueOf(name, value);
    }
    parts.push({ [`${tag}${closed}`]: own, order: Object.keys(own).join(" ") });
  }
  if (end < svg.length) parts.push({ text: svg.slice(end) });
  return parts;
}
