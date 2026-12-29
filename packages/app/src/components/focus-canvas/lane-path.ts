// The line of a lane: what is drawn, and the same line as points for collision tests.

export interface Point {
  x: number;
  y: number;
}

type Segment =
  | { kind: "L"; to: Point }
  | { kind: "C"; c1: Point; c2: Point; to: Point }
  | { kind: "Q"; c: Point; to: Point };

/** A path: its `d`, and the line sampled for collision tests. */
function path(start: Point, segments: Segment[]): { d: string; points: Point[] } {
  const f = (n: number) => Math.round(n * 100) / 100;
  const p = (pt: Point) => `${f(pt.x)} ${f(pt.y)}`;
  let d = `M ${p(start)}`;
  const points: Point[] = [start];
  let at = start;
  for (const s of segments) {
    const steps = 12;
    if (s.kind === "L") {
      d += ` L ${p(s.to)}`;
      const length = Math.hypot(s.to.x - at.x, s.to.y - at.y);
      const n = Math.max(1, Math.ceil(length / 3));
      for (let i = 1; i <= n; i++) {
        points.push({ x: at.x + ((s.to.x - at.x) * i) / n, y: at.y + ((s.to.y - at.y) * i) / n });
      }
    } else if (s.kind === "C") {
      d += ` C ${p(s.c1)} ${p(s.c2)} ${p(s.to)}`;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        const k = (a: number, b: number, c: number, e: number) =>
          u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * e;
        points.push({ x: k(at.x, s.c1.x, s.c2.x, s.to.x), y: k(at.y, s.c1.y, s.c2.y, s.to.y) });
      }
    } else {
      d += ` Q ${p(s.c)} ${p(s.to)}`;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const u = 1 - t;
        const k = (a: number, b: number, e: number) => u * u * a + 2 * u * t * b + t * t * e;
        points.push({ x: k(at.x, s.c.x, s.to.x), y: k(at.y, s.c.y, s.to.y) });
      }
    }
    at = s.to;
  }
  return { d, points };
}

/** A lane that runs level from `x0` to `x1` at `y`, easing from and to card ports. */
export function levelLane(
  start: Point,
  enter: { x: number; ease: number },
  y: number,
  leave: { x: number; ease: number },
  end: Point,
): { d: string; points: Point[] } {
  const towards = Math.sign(end.x - start.x) || 1;
  const h0 = enter.x;
  const h1 = leave.x;
  return path(start, [
    {
      kind: "C",
      c1: { x: start.x + towards * enter.ease, y: start.y },
      c2: { x: h0 - towards * enter.ease, y },
      to: { x: h0, y },
    },
    { kind: "L", to: { x: h1, y } },
    {
      kind: "C",
      c1: { x: h1 + towards * leave.ease, y },
      c2: { x: end.x - towards * leave.ease, y: end.y },
      to: end,
    },
  ]);
}
