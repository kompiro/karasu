import { el } from "./svg-builder.js";

/**
 * Spike (#4448): "1 of N" where a candidate line leaves its card. `oneOf` ends
 * in the number of candidates (`RecordShare@542/2`).
 */
export function oneOfMark(
  oneOf: string | undefined,
  points: readonly { x: number; y: number }[],
  color: string,
): string[] {
  if (oneOf === undefined) return [];
  const [from, next] = points;
  const length = Math.hypot(next.x - from.x, next.y - from.y) || 1;
  const along = Math.abs(next.x - from.x) > Math.abs(next.y - from.y) ? 26 : 16;
  const x = from.x + ((next.x - from.x) / length) * along;
  const y = from.y + ((next.y - from.y) / length) * along;
  const box = { x: x - 18, y: y - 8, width: 36, height: 16, rx: 8 };
  return [
    el(
      "g",
      { class: "krs-edge__one-of" },
      el("rect", { ...box, fill: "#ffffff", stroke: color, "stroke-width": 1.5 }),
      el(
        "text",
        { x, y: y + 3.5, "text-anchor": "middle", "font-size": "10px", fill: color },
        `1 of ${oneOf.split("/").at(-1)}`,
      ),
    ),
  ];
}
