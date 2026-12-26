import { describe, expect, it } from "vitest";
import { compile } from "../index.js";

/**
 * #4376: however many callers a card with a medallion has, and wherever they
 * stand, none of their edges runs behind the medallion. Read from the SVG that
 * is drawn (TPL-2385). The examples hold none of the crowded cases, which is
 * why `routing-corpus.test.ts` alone did not find them.
 */

const num = (tag: string, name: string): number =>
  Number(new RegExp(` ${name}="(-?[\\d.]+)"`).exec(tag)![1]);

/** `extra` stores beside the hub push it off centre, so the callers stand to one side. */
function model(hub: string, callers: number, extra: number, hubLast: boolean): string {
  const services = Array.from({ length: callers }, (_, i) => `service A${i}`);
  const others = Array.from(
    { length: extra },
    (_, i) => `database X${i} { label "Other store ${i}" }`,
  );
  return [
    "system S {",
    ...services,
    ...(hubLast ? [...others, hub] : [hub, ...others]),
    ...services.map((_, i) => `A${i} -> Hub`),
    ...others.map((_, i) => `A${i % callers} -> X${i}`),
    "}",
  ].join("\n");
}

/** The distance from the medallion's edge to each edge that ends on `Hub`; negative is behind it. */
function clearances(krs: string): number[] {
  const { svg } = compile(krs);
  const medallion = /<circle[^>]*>/.exec(svg.split('data-node-id="Hub"')[1])![0];
  const [cx, cy, r] = ["cx", "cy", "r"].map((n) => num(medallion, n));
  return [...svg.matchAll(/<g[^>]*data-edge-to="Hub"[^>]*>([\s\S]*?)<\/g>/g)].map(([, body]) => {
    const line = [...body.matchAll(/<(?:line|polyline|path)\b[^>]*>/g)]
      .map((m) => m[0])
      .find((t) => !t.includes("hitline"))!;
    // A routed edge is a polyline, or a path when it hops over another.
    const [ax, ay, bx, by] = line.startsWith("<line")
      ? ["x1", "y1", "x2", "y2"].map((n) => num(line, n))
      : / (?:points|d)="([^"]*)"/
          .exec(line)![1]
          .match(/-?[\d.]+/g)!
          .map(Number)
          .slice(-4);
    const [dx, dy] = [bx - ax, by - ay];
    const t = ((cx - ax) * dx + (cy - ay) * dy) / (dx * dx + dy * dy);
    const at = Math.min(1, Math.max(0, t));
    return Math.hypot(ax + at * dx - cx, ay + at * dy - cy) - r;
  });
}

describe("no caller's edge runs behind a store's medallion (#4376)", () => {
  it.each([
    ["no chip", 'database Hub { label "DB" description "x" }'],
    ["a chip", 'database Hub [index] { label "DB" description "x" }'],
    ["a wide chip", 'storage Hub [analytics] { label "DB" }'],
    [
      "a wide card",
      'queue Hub [cache] { label "Jobs" description "Work that is waiting for a worker" }',
    ],
  ])("%s", (_name, hub) => {
    const behind: string[] = [];
    let measured = 0;
    for (let callers = 1; callers <= 7; callers++) {
      for (let extra = 0; extra <= 3; extra++) {
        for (const hubLast of [false, true]) {
          for (const gap of clearances(model(hub, callers, extra, hubLast))) {
            measured++;
            if (gap < -0.5) behind.push(`${callers} callers, ${extra} beside: ${gap.toFixed(1)}`);
          }
        }
      }
    }
    expect(behind).toEqual([]);
    expect(measured).toBe(224);
  });
});
