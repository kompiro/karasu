// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { compile } from "@karasu-tools/core";
import { translate } from "@karasu-tools/i18n";
import {
  buildFocusCanvas,
  canFocus,
  edgesOf,
  readFocusSource,
  type FocusDrawing,
} from "./build.js";
import type { Point } from "./lane-path.js";
import type { Box, Focus } from "./focus-types.js";

// The dense canvas slice A was measured on: 10 domains, 41 labelled edges,
// 27 pairs, 14 of them with edges in both directions.
const dense = readFileSync(
  resolve(__dirname, "../../../../core/src/renderer/fixtures/dense-domain-canvas.krs"),
  "utf8",
);
const denseSvg = compile(dense, { viewPath: ["Umami", "UmamiApp"] }).svg;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.5 &&
  b.x < a.x + a.width - 0.5 &&
  a.y < b.y + b.height - 0.5 &&
  b.y < a.y + a.height - 0.5;
const inside = (p: Point, b: Box, pad: number) =>
  p.x > b.x + pad && p.x < b.x + b.width - pad && p.y > b.y + pad && p.y < b.y + b.height - pad;

/**
 * What the focus canvas exists to avoid, counted the way the slice A fence
 * counts the main canvas (TPL-2048): label on a card, label on a label, a line
 * through a label (its own included), a line through the inside of a card.
 * Lines end on a card's border, so "inside" starts 2px in.
 */
function collisions(d: FocusDrawing): string[] {
  const found: string[] = [];
  const labels = d.lanes.flatMap((l) => (l.label ? [{ lane: l, box: l.label }] : []));
  labels.forEach(({ lane, box }, i) => {
    for (const c of d.cards) {
      if (overlaps(box, c.box)) found.push(`label ${lane.from}->${lane.to} on card ${c.id}`);
    }
    for (const other of labels.slice(i + 1)) {
      if (overlaps(box, other.box)) {
        found.push(`label ${lane.from}->${lane.to} on label ${other.lane.from}->${other.lane.to}`);
      }
    }
  });
  d.drills.forEach(({ id, box }, i) => {
    for (const c of d.cards) {
      if (c.id !== id && overlaps(box, c.box)) found.push(`button of ${id} on card ${c.id}`);
    }
    for (const l of labels) {
      if (overlaps(box, l.box)) found.push(`button of ${id} on label ${l.lane.from}->${l.lane.to}`);
    }
    for (const other of d.drills.slice(i + 1)) {
      if (overlaps(box, other.box)) found.push(`button of ${id} on button of ${other.id}`);
    }
    for (const lane of d.lanes) {
      if (lane.points.some((p) => inside(p, box, 0))) {
        found.push(`line ${lane.from}->${lane.to} through button of ${id}`);
      }
    }
    if (box.x < 0 || box.y < 0 || box.x + box.width > d.width || box.y + box.height > d.height) {
      found.push(`button of ${id} outside the canvas`);
    }
  });
  d.infos.forEach(({ edge, box }, i) => {
    for (const c of d.cards) {
      if (overlaps(box, c.box)) found.push(`ⓘ of edge ${edge} on card ${c.id}`);
    }
    for (const l of labels) {
      // Its press area may reach the text it stands in front of, and not another's.
      const glyph = { x: box.x + 4, y: box.y + 4, width: 16, height: 16 };
      if (overlaps(glyph, l.box))
        found.push(`ⓘ of edge ${edge} on label ${l.lane.from}->${l.lane.to}`);
    }
    for (const other of [...d.infos.slice(i + 1), ...d.drills]) {
      if (overlaps(box, other.box)) found.push(`ⓘ of edge ${edge} on another button`);
    }
    for (const lane of d.lanes) {
      if (lane.points.some((p) => inside(p, box, 0))) {
        found.push(`line ${lane.from}->${lane.to} through ⓘ of edge ${edge}`);
      }
    }
  });
  for (const lane of d.lanes) {
    for (const { lane: owner, box } of labels) {
      if (lane.points.some((p) => inside(p, box, 0))) {
        found.push(`line ${lane.from}->${lane.to} through label ${owner.from}->${owner.to}`);
      }
    }
    for (const c of d.cards) {
      if (lane.points.some((p) => inside(p, c.box, 2))) {
        found.push(`line ${lane.from}->${lane.to} through card ${c.id}`);
      }
    }
  }
  return found;
}

describe("readFocusSource", () => {
  const source = readFocusSource(denseSvg);

  it("reads every card and every edge of the canvas", () => {
    expect(source.cards.size).toBe(10);
    expect(source.edges).toHaveLength(41);
    expect(source.background).not.toBeNull();
  });

  it("keeps the authored label in full, whatever the canvas drew", () => {
    // The canvas truncates or leaves off most of these (slice A); the focus
    // canvas reads `data-edge-label`, not the drawn text.
    const long = source.edges.filter((e) => Array.from(e.label).length > 48);
    expect(long.length).toBeGreaterThan(10);
    for (const e of long)
      expect(denseSvg).toContain(`data-edge-label="${e.label.replaceAll("&", "&amp;")}`);
  });

  it("copies a card without what makes it a node of the main canvas", () => {
    const card = source.cards.get("Identity")!;
    expect(card.name).toBe("Identity & access");
    // A copy that kept these would answer the pane's drill-down and highlight
    // queries as if it were the card itself.
    expect(card.markup).not.toMatch(/data-[a-z-]+=/);
    expect(card.box.width).toBeGreaterThan(0);
  });

  it("reads a paired half's synthetic label without its direction arrow (#3027)", () => {
    // A synthetic label (the `W` marker here) has no `data-edge-label`, so the
    // drawn text is read; the arrow before it follows the main canvas's line.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg">
<g data-edge-from="Api" data-edge-to="Store" class="krs-edge">
<line x1="0" y1="0" x2="10" y2="0" stroke="#94A3B8"/>
<text fill="#94A3B8"><tspan class="krs-edge__cue">→ </tspan>W</text></g></svg>`;
    expect(readFocusSource(svg).edges.map((e) => e.label)).toEqual(["W"]);
  });

  it("reads the text and the breakdown of an aggregated edge, and its authored label in full (#3058)", () => {
    const edge = (attributes: string) => `<svg xmlns="http://www.w3.org/2000/svg">
<g data-edge-from="Api" data-edge-to="Store" ${attributes} class="krs-edge">
<line x1="0" y1="0" x2="10" y2="0" stroke="#D97706"/>
<g data-domain-edges="[]"><rect width="120" height="18"/><text fill="#D97706"><tspan class="krs-edge__cue">→ </tspan>2 domain edges</text></g></g></svg>`;
    const [plain] = readFocusSource(edge("")).edges;
    expect(plain.label).toBe("2 domain edges");
    expect(plain.details).toEqual({ domainEdges: [] });
    const [both] = readFocusSource(edge('data-edge-label="reserves stock"')).edges;
    expect(both.label).toBe("reserves stock");
    expect(both.details?.edge?.label).toBe("reserves stock");
  });

  it("has details for an edge whose only link is a document, and none for a refused scheme (#4479)", () => {
    const edge = (link: object) => `<svg xmlns="http://www.w3.org/2000/svg">
<g data-edge-from="Api" data-edge-to="Store" data-edge-links="${JSON.stringify([link]).replaceAll('"', "&quot;")}" class="krs-edge">
<line x1="0" y1="0" x2="10" y2="0" stroke="#94A3B8"/></g></svg>`;
    const detailsOf = (link: object) => readFocusSource(edge(link)).edges[0].details;
    for (const status of ["found", "missing", undefined]) {
      const document = { path: "/projects/p/notes/a.md", status };
      expect(detailsOf({ url: "./notes/a.md", document })?.edge?.links).toHaveLength(1);
    }
    expect(detailsOf({ url: "javascript:alert(1)" })).toBeNull();
  });

  it("returns an empty source for markup that is not a diagram", () => {
    expect(readFocusSource("").cards.size).toBe(0);
    expect(readFocusSource("<div>no diagram</div>").edges).toEqual([]);
  });
});

describe("buildFocusCanvas on the dense canvas", () => {
  const source = readFocusSource(denseSvg);
  const ids = [...source.cards.keys()];
  const pairs = [
    ...new Map(source.edges.map((e) => [[e.from, e.to].sort().join("|"), e] as const)).values(),
  ];

  it("gives the labels of a side no more room than the longest of them needs (#3181)", () => {
    for (const id of ids) {
      const d = buildFocusCanvas(source, { kind: "node", id });
      const centre = d.cards.at(-1)!.box;
      for (const side of [
        d.lanes.filter((l) => l.to === id && l.label!.x < centre.x),
        d.lanes.filter((l) => l.from === id && l.label!.x > centre.x),
      ]) {
        if (side.length === 0) continue;
        const widest = Math.max(...side.map((l) => l.label!.width));
        const left = Math.min(...side.map((l) => l.label!.x));
        const neighbours = d.cards.slice(0, -1).map((c) => c.box);
        // The labels, 18 px from the card beside them, and the 84 px the lanes fan out in.
        const zone =
          left < centre.x
            ? centre.x -
              Math.max(...neighbours.filter((b) => b.x < centre.x).map((b) => b.x + b.width))
            : Math.min(...neighbours.filter((b) => b.x > centre.x).map((b) => b.x)) -
              (centre.x + centre.width);
        expect(zone).toBeCloseTo(Math.ceil(widest) + 18 + 84, 3);
      }
    }
  });

  it("draws every node with nothing colliding", () => {
    for (const id of ids) {
      const d = buildFocusCanvas(source, { kind: "node", id });
      expect({ id, collisions: collisions(d) }).toEqual({ id, collisions: [] });
      const { incoming, outgoing } = edgesOf(source, id);
      // One lane per edge, one card per neighbour plus the node itself.
      expect(d.lanes).toHaveLength(incoming.length + outgoing.length);
      const neighbours = new Set([...incoming.map((e) => e.from), ...outgoing.map((e) => e.to)]);
      // A neighbour that is both a dependent and a dependency appears on both sides.
      const sides =
        new Set(incoming.map((e) => e.from)).size + new Set(outgoing.map((e) => e.to)).size;
      expect(d.cards).toHaveLength(sides + 1);
      expect(neighbours.size).toBeLessThanOrEqual(sides);
    }
  });

  it("draws every pair with nothing colliding, both directions on lanes of their own", () => {
    expect(pairs).toHaveLength(27);
    let mutual = 0;
    for (const e of pairs) {
      const d = buildFocusCanvas(source, { kind: "edge", from: e.from, to: e.to });
      expect({ pair: `${e.from}->${e.to}`, collisions: collisions(d) }).toEqual({
        pair: `${e.from}->${e.to}`,
        collisions: [],
      });
      const between = source.edges.filter(
        (x) => (x.from === e.from && x.to === e.to) || (x.from === e.to && x.to === e.from),
      );
      expect(d.lanes).toHaveLength(between.length);
      if (between.length > 1) mutual++;
      expect(d.cards.map((c) => c.id)).toEqual([e.from, e.to]);
    }
    expect(mutual).toBe(14);
  });

  it("puts the clicked direction on the first lane", () => {
    const back = source.edges.find((e) =>
      source.edges.some((x) => x.from === e.to && x.to === e.from),
    )!;
    const d = buildFocusCanvas(source, { kind: "edge", from: back.to, to: back.from });
    expect([d.lanes[0].from, d.lanes[0].to]).toEqual([back.to, back.from]);
  });

  it("draws every label in full, however short the canvas budget is", () => {
    const tight = readFocusSource(
      compile(dense, {
        viewPath: ["Umami", "UmamiApp"],
        styleSource: "edge { label-max-chars: 8; }",
      }).svg,
    );
    const d = buildFocusCanvas(tight, { kind: "node", id: "Identity" });
    const { incoming, outgoing } = edgesOf(tight, "Identity");
    const authored = [...incoming, ...outgoing].map((e) => e.label);
    expect(d.lanes.map((l) => l.lines.join(" "))).toEqual(
      authored.map((l) => l.split(/\s+/).join(" ")),
    );
  });

  it("separates dependents from dependencies", () => {
    const d = buildFocusCanvas(source, { kind: "node", id: "Identity" });
    const centre = d.cards.find((c) => c.id === "Identity")!.box;
    // Into the node: the lane starts left of it. Out of it: on its right side.
    const into = d.lanes.filter((l) => l.to === "Identity").map((l) => l.points[0].x);
    const outOf = d.lanes.filter((l) => l.from === "Identity").map((l) => l.points[0].x);
    expect(into.every((x) => x < centre.x)).toBe(true);
    expect(outOf.every((x) => Math.abs(x - (centre.x + centre.width)) < 1e-6)).toBe(true);
    expect(into).toHaveLength(edgesOf(source, "Identity").incoming.length);
    expect(outOf).toHaveLength(edgesOf(source, "Identity").outgoing.length);
    expect([d.incoming, d.outgoing]).toEqual([into.length, outOf.length]);
  });

  it("is the same drawing every time", () => {
    const focus = { kind: "node", id: "TrackedEntities" } as const;
    expect(buildFocusCanvas(source, focus).svg).toBe(buildFocusCanvas(source, focus).svg);
  });

  it("keeps arrowhead ids apart under different prefixes", () => {
    const d = buildFocusCanvas(source, { kind: "node", id: "Identity" }, { idPrefix: "x-" });
    expect(d.svg).toContain('id="x-arrow-0"');
    expect(d.svg).not.toContain('id="focus-canvas-arrow-0"');
  });
});

// The button that opens the level inside a card (#3059).
describe("the drill-down button", () => {
  const drillLabel = translate("en", "focusCanvas.drillDown");
  const boxOf = (d: FocusDrawing, id: string) => ({
    card: d.cards.find((c) => c.id === id)!.box,
    button: d.drills.find((b) => b.id === id)?.box,
  });

  it.each(["en", "ja"] as const)("collides with nothing on the dense canvas (%s)", (locale) => {
    const label = translate(locale, "focusCanvas.drillDown");
    // The fixture's domains have no children; here each has one.
    const nested = dense.replace(/^( *domain (\w+) \{)$/gm, "$1\n      usecase In$2 {}");
    const source = readFocusSource(compile(nested, { viewPath: ["Umami", "UmamiApp"] }).svg);
    // `McpTools` is the ghost of a domain of another service.
    const own = [...source.cards.keys()].filter((id) => id !== "McpTools");
    expect(own).toHaveLength(9);
    const focuses: Focus[] = [
      ...[...source.cards.keys()].map((id) => ({ kind: "node", id }) as const),
      ...source.edges.map(({ from, to }) => ({ kind: "edge", from, to }) as const),
    ];
    for (const focus of focuses) {
      const d = buildFocusCanvas(source, focus, { drillLabel: label });
      expect(d.drills.map((b) => b.id)).toEqual(
        d.cards.map((c) => c.id).filter((id) => own.includes(id)),
      );
      expect({ focus, collisions: collisions(d) }).toEqual({ focus, collisions: [] });
    }
  });

  // `Ledger` is in both boundaries, and `Wallet` stands between it and the frame
  // of `pci`: that one is a tab on its lower border.
  const tabbed = readFocusSource(
    compile(
      `system Payments {
  service Checkout { domain A {} }
  service Ledger { domain B {} }
  service Wallet { domain C {} }
  service CardVault { domain D {} }
  Checkout -> Ledger "record"
  Ledger -> Wallet "debit"
  Ledger -> CardVault "tokenize"
}
boundary payments { label "Payments" contains Checkout contains Ledger contains Wallet }
boundary pci { label "PCI scope" contains Ledger contains CardVault }`,
      { groupBy: "boundary" },
    ).svg,
  );

  it("goes below a boundary tab, and gives the row and the canvas its height", () => {
    expect([...tabbed.cards.values()].filter((c) => c.drill?.tabbed).map((c) => c.id)).toEqual([
      "Ledger",
    ]);
    // The tabbed card in the middle, among the neighbours, and at either end of a pair.
    const focuses: Focus[] = [
      { kind: "node", id: "Ledger" },
      { kind: "node", id: "Checkout" },
      { kind: "edge", from: "Checkout", to: "Ledger" },
      { kind: "edge", from: "Ledger", to: "Wallet" },
    ];
    for (const focus of focuses) {
      const d = buildFocusCanvas(tabbed, focus, { drillLabel });
      const { card, button } = boxOf(d, "Ledger");
      expect(button!.y).toBe(card.y + card.height);
      expect(collisions(d)).toEqual([]);
      // The canvas keeps its margin below the button.
      expect(d.height - (button!.y + button!.height)).toBeGreaterThanOrEqual(28);
    }
    // Another card in the row below it.
    const [toLedger] = tabbed.edges.filter((e) => e.from === "Checkout");
    const below = { ...tabbed, edges: [toLedger, { ...toLedger, to: "Wallet" }] };
    const stacked = buildFocusCanvas(below, { kind: "node", id: "Checkout" }, { drillLabel });
    expect(stacked.cards.map((c) => c.id)).toEqual(["Ledger", "Wallet", "Checkout"]);
    const wallet = boxOf(stacked, "Wallet").card;
    const { button: above } = boxOf(stacked, "Ledger");
    expect(wallet.y - (above!.y + above!.height)).toBeGreaterThanOrEqual(18);
    expect(collisions(stacked)).toEqual([]);
    // Where that card is the tallest thing on the canvas, the canvas grows by the button.
    const lone = {
      ...tabbed,
      edges: tabbed.edges.filter((e) => e.from === "Checkout"),
    };
    for (const focus of focuses) {
      const source = focus.kind === "node" ? lone : tabbed;
      const plain = buildFocusCanvas(source, focus);
      const d = buildFocusCanvas(source, focus, { drillLabel });
      expect({ focus, grows: d.height - plain.height }).toEqual({ focus, grows: 20 });
    }
  });

  it("stands across the lower border of a card without a tab, one with a `◇ planned` badge too", () => {
    const source = readFocusSource(
      compile(`system S {
  service Api { domain A {} }
  service Next @planned { domain B {} }
  Api -> Next "calls"
}`).svg,
    );
    expect(source.cards.get("Next")!.markup).toContain("◇");
    const d = buildFocusCanvas(source, { kind: "node", id: "Api" }, { drillLabel });
    for (const id of ["Api", "Next"]) {
      const { card, button } = boxOf(d, id);
      expect(button!.y + button!.height / 2).toBe(card.y + card.height);
      expect(button!.x + button!.width / 2).toBe(card.x + card.width / 2);
    }
  });

  it("is on no card without its label", () => {
    const d = buildFocusCanvas(tabbed, { kind: "node", id: "Ledger" });
    expect(d.drills).toEqual([]);
    expect(d.svg).not.toContain("data-focus-drill");
  });
});

// #3180: a lane that opens the edge focus took a press only on its 1.5px stroke
// and on the glyphs of its label; between two words, or two lines, of a label
// the press fell through to the background.
describe("the ⓘ of a line with details (#3058)", () => {
  const info = { has: () => false, name: (subject: string) => `Details of ${subject}` };
  // Every other edge has a description, and every third has no label.
  let n = 0;
  const detailed = denseSvg.replace(/<g data-edge-from="[^>]*>/g, (g) => {
    n += 1;
    const plain = n % 3 === 0 ? g.replace(/ data-edge-label="[^"]*"/, ' data-edge-label=""') : g;
    return n % 2 === 0 ? plain.replace("<g ", '<g data-edge-description="Why." ') : plain;
  });
  const source = readFocusSource(detailed);
  const detailsAt = (id: string) =>
    source.edges.filter((e) => e.details && (e.from === id || e.to === id)).length;

  it("is on the lines with details only, and collides with nothing on any canvas", () => {
    expect(source.edges.filter((e) => e.details)).toHaveLength(20);
    expect(source.edges.filter((e) => e.details && !e.label).length).toBeGreaterThan(3);
    for (const id of source.cards.keys()) {
      const d = buildFocusCanvas(source, { kind: "node", id }, { info });
      expect({ id, found: collisions(d) }).toEqual({ id, found: [] });
      expect({ id, infos: d.infos.length }).toEqual({ id, infos: detailsAt(id) });
    }
    for (const { from, to } of source.edges) {
      const d = buildFocusCanvas(source, { kind: "edge", from, to }, { info });
      expect({ from, to, found: collisions(d) }).toEqual({ from, to, found: [] });
    }
  });

  it("wraps the labels as without it, and leaves the lines without details where they were", () => {
    const focus: Focus = { kind: "node", id: "Identity" };
    const lines = (d: FocusDrawing) => d.lanes.map((l) => l.lines);
    expect(lines(buildFocusCanvas(source, focus, { info }))).toEqual(
      lines(buildFocusCanvas(source, focus)),
    );
    const plain = readFocusSource(denseSvg);
    expect(buildFocusCanvas(plain, focus, { info }).svg).toBe(buildFocusCanvas(plain, focus).svg);
  });

  it("takes a press on 24 × 24, as a button beside the line's own", () => {
    const d = buildFocusCanvas(source, { kind: "node", id: "Identity" }, { info });
    expect(d.infos.every(({ box }) => box.width === 24 && box.height === 24)).toBe(true);
    const doc = new DOMParser().parseFromString(d.svg, "image/svg+xml");
    const buttons = [...doc.querySelectorAll("[data-focus-edge]")];
    expect(buttons).toHaveLength(d.infos.length);
    for (const b of buttons) {
      expect(b.parentElement!.closest('[role="button"]')).toBeNull();
      // Tab reaches it right after its line.
      const lane = b.previousElementSibling!;
      expect(b.getAttribute("aria-label")).toBe(`Details of ${lane.getAttribute("aria-label")}`);
    }
  });
});

describe("lane hit areas (#3180)", () => {
  const source = readFocusSource(denseSvg);
  const parse = (svg: string) => new DOMParser().parseFromString(svg, "image/svg+xml");
  const busiest = [...source.cards.keys()].sort(
    (a, b) =>
      edgesOf(source, b).incoming.length +
      edgesOf(source, b).outgoing.length -
      (edgesOf(source, a).incoming.length + edgesOf(source, a).outgoing.length),
  )[0];

  it("gives every lane that acts a band along its line and an area over its whole label", () => {
    const d = buildFocusCanvas(source, { kind: "node", id: busiest });
    const doc = parse(d.svg);
    const lanes = [...doc.querySelectorAll(".focus-canvas__lane")];
    expect(lanes.length).toBe(d.lanes.length);
    const bands = lanes.map((g) => g.querySelector("path.focus-canvas__lane-hit"));
    expect(bands.map((b) => b?.getAttribute("stroke-width"))).toEqual(lanes.map(() => "12"));
    // Drawn first, so it sits behind the visible line and label.
    expect(lanes.map((g) => g.firstElementChild)).toEqual(bands);

    const areas = lanes.map((g) => g.querySelector("rect.focus-canvas__lane-hit"));
    // A label-less lane has nothing to cover.
    expect(areas.map((a) => a !== null)).toEqual(d.lanes.map((l) => l.label !== null));
    const covers = d.lanes.flatMap((lane, i) => {
      const area = areas[i];
      if (!lane.label || !area) return [];
      const x = Number(area.getAttribute("x"));
      const y = Number(area.getAttribute("y"));
      const right = x + Number(area.getAttribute("width"));
      const bottom = y + Number(area.getAttribute("height"));
      const { label } = lane;
      return [
        x <= label.x &&
          y <= label.y &&
          right >= label.x + label.width &&
          bottom >= label.y + label.height,
      ];
    });
    expect(covers.length).toBeGreaterThan(0);
    expect(covers.every(Boolean)).toBe(true);
  });

  it("keeps the hit areas invisible", () => {
    const doc = parse(buildFocusCanvas(source, { kind: "node", id: busiest }).svg);
    for (const el of doc.querySelectorAll(".focus-canvas__lane-hit")) {
      expect(el.getAttribute(el.tagName === "rect" ? "fill" : "stroke")).toBe("transparent");
    }
  });

  it("adds none on the edge focus, where a lane does not act", () => {
    const e = source.edges[0];
    const doc = parse(buildFocusCanvas(source, { kind: "edge", from: e.from, to: e.to }).svg);
    expect(doc.querySelectorAll(".focus-canvas__lane-hit")).toHaveLength(0);
  });
});

describe("cards that are not boxes (#3031)", () => {
  // A store is a <rect> with a medallion above it, a hexagon a <polygon>, an
  // icon whatever it draws. An edge to one must still be drawn.
  const example = readFileSync(
    resolve(__dirname, "../../../../../examples/en/feature-samples/boundary-clusters.krs"),
    "utf8",
  );
  const source = readFocusSource(compile(example).svg);

  it("reads a database card and draws the edge to it", () => {
    const db = source.cards.get("OrderDB")!;
    expect(db).toBeDefined();
    expect(db.markup).toMatch(/^<g[^>]*>\s*<rect[^>]*>\s*<circle/);
    expect(db.box.width).toBeGreaterThan(0);
    expect(db.box.height).toBeGreaterThan(0);
    const d = buildFocusCanvas(source, { kind: "node", id: "Checkout" });
    expect(d.lanes.map((l) => l.to)).toContain("OrderDB");
    expect(collisions(d)).toEqual([]);
  });

  it("reads every card of every builtin shape, so no edge is dropped", () => {
    const shapes = `system S {
  service Api { label "Api" }
  database Main { label "Main" }
  queue Jobs { label "Jobs" }
  Api -> Main "reads and writes"
  Api -> Jobs "enqueues"
}`;
    const svg = compile(shapes).svg;
    const s2 = readFocusSource(svg);
    const ids = [...svg.matchAll(/<g data-node-id="([^"]*)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).toEqual(["Api", "Main", "Jobs"]);
    for (const id of ids) expect(s2.cards.has(id)).toBe(true);
    const d = buildFocusCanvas(s2, { kind: "node", id: "Api" });
    expect(d.lanes.map((l) => l.to).sort()).toEqual(["Jobs", "Main"]);
    expect(collisions(d)).toEqual([]);
  });

  it.each([
    ["database", "Hub"],
    ["user", "Hub"],
  ])(
    "ends every lane of a busy %s on its drawn border, below the medallion (#4376)",
    (kind, id) => {
      const many = Array.from({ length: 10 }, (_, i) => `S${i}`);
      const edges = many.flatMap((s) =>
        kind === "user" ? [`${id} -> ${s} "uses"`] : [`${s} -> ${id} "reads"`],
      );
      const { svg } = compile(`system S {
  ${kind} ${id} { label "Hub" }
  ${many.map((s) => `service ${s}`).join("\n  ")}
  ${edges.join("\n  ")}
}`);
      const s2 = readFocusSource(svg);
      const r = Number(/<circle[^>]* r="([\d.]+)"/.exec(s2.cards.get(id)!.markup)![1]);
      const onHub = (d: FocusDrawing) => {
        const box = d.cards.find((c) => c.id === id)!.box;
        return d.lanes.map((l) => l.points[l.to === id ? l.points.length - 1 : 0].y - box.y);
      };
      const node = onHub(buildFocusCanvas(s2, { kind: "node", id }));
      expect(node).toHaveLength(10);
      const [from, to] = kind === "user" ? [id, "S0"] : ["S0", id];
      const edge = onHub(buildFocusCanvas(s2, { kind: "edge", from, to }));
      expect(edge).toHaveLength(1);
      for (const y of [...node, ...edge]) expect(y).toBeGreaterThan(r);
    },
  );

  it("applies a translate on the card's own group", () => {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg">` +
      `<g data-node-id="A" transform="translate(100 50)"><rect x="0" y="0" width="40" height="20"/></g></svg>`;
    expect(readFocusSource(svg).cards.get("A")!.box).toEqual({
      x: 100,
      y: 50,
      width: 40,
      height: 20,
    });
  });

  it("measures a card from its path and ellipse when it has no rect", () => {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg">` +
      `<g data-node-id="Db"><path d="M10 25 L10 75 A50 15 0 0 0 110 75 L110 25 A50 15 0 0 1 10 25"/>` +
      `<ellipse cx="60" cy="25" rx="50" ry="15"/><text x="60" y="50">Db</text></g></svg>`;
    expect(readFocusSource(svg).cards.get("Db")!.box).toEqual({
      x: 10,
      y: 10,
      width: 100,
      height: 80,
    });
  });
});

describe("canFocus", () => {
  const source = readFocusSource(denseSvg);
  const edge = source.edges[0];

  it("needs both cards and the edge itself", () => {
    expect(canFocus(source, { kind: "edge", from: edge.from, to: edge.to })).toBe(true);
    expect(canFocus(source, { kind: "edge", from: edge.from, to: "Nowhere" })).toBe(false);
    expect(canFocus(source, { kind: "node", id: "Identity" })).toBe(true);
    expect(canFocus(source, { kind: "node", id: "Nowhere" })).toBe(false);
  });

  it("does not focus a self-loop", () => {
    expect(canFocus(source, { kind: "edge", from: edge.from, to: edge.from })).toBe(false);
  });
});

describe("a domain of an expanded service with an id that is taken (#4383)", () => {
  const sourceWith = (domain: string) =>
    readFocusSource(
      compile(
        `system Shop {
  user Buyer {}
  service Pay {}
  service Order { domain Other {} domain ${domain} { ${domain} -> Other "inside" } }
  Buyer -> Order "buys"
  Buyer -> Pay "pays"
}`,
        { expandedContainers: new Set(["Order"]) },
      ).svg,
    );
  const outOf = (source: ReturnType<typeof sourceWith>, id: string) =>
    edgesOf(source, id).outgoing.map((e) => e.label);

  it.each(["Free", "Buyer"])("shows the user its own relations beside a domain %s", (domain) => {
    const source = sourceWith(domain);
    expect(outOf(source, "Buyer")).toEqual(["pays"]);
    expect(outOf(source, domain === "Free" ? "Free" : "Order/Buyer")).toEqual(["inside"]);
  });

  it("leaves the edges on the frame out of the relations of a domain with its id", () => {
    const source = sourceWith("Order");
    expect(edgesOf(source, "Order/Order").incoming).toEqual([]);
    expect(outOf(source, "Order/Order")).toEqual(["inside"]);
    expect(canFocus(source, { kind: "edge", from: "Buyer", to: "Order" })).toBe(false);
  });
});

describe("a domain with the id of its service (#4345)", () => {
  const svgWith = (domain: string) =>
    compile(
      `system Shop {
  user Buyer {}
  Buyer -> Order "asks"
  service Order { domain ${domain} { ${domain} -> Pay "settles" } domain Pay {} Order -> Web.Front "tells" }
}
system Web { service Front { Front -> Shop.Order "calls" } }`,
      { viewPath: ["Shop", "Order"] },
    ).svg;

  it.each(["Item", "Order"])("leaves the service's own edges out of the relations of %s", (id) => {
    const source = readFocusSource(svgWith(id));
    const { incoming, outgoing } = edgesOf(source, id);
    expect(incoming).toEqual([]);
    expect(outgoing.map((e) => e.label)).toEqual(["settles"]);
    expect(canFocus(source, { kind: "edge", from: "Web.Front", to: id })).toBe(false);
  });
});
