import { describe, expect, it } from "vitest";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { layout } from "../renderer/layout.js";
import { extractView } from "../view/view-extract.js";
import { compileProject } from "./compile.js";
import { compileSystemDiff } from "./compile-diff.js";

/**
 * In the view of a service, a service of another system that calls it and is called
 * by it has a card on each side (#4347). Both cards had one key, so the right one
 * replaced the left one, and the frame on the left was empty.
 */

const PAY = `system Pay {
  service Gateway { label "Card gateway" Gateway -> Shop.Sales "result" }
  service Report { Report -> Shop.Sales "daily sales" }
}`;
const shop = (edges: string): string => `system Shop {
  service Sales { domain Order {} ${edges} }
}`;
const SRC = `${shop('Sales -> Pay.Gateway "charge"')}\n${PAY}`;
const viewPath = ["Shop", "Sales"];

function laidOut(src: string) {
  const { value, diagnostics } = Parser.parse(src);
  expect(diagnostics).toEqual([]);
  const { nodes, containers, edges } = layout(extractView(value.systems, viewPath), {
    ownerIndex: value.ownerIndex,
  });
  const main = containers.find((c) => !c.ghost)!;
  /** The ghost cards of `sides`, by the path of the node each stands for. */
  const cards = [...nodes.values()].filter((n) => n.sourcePath !== undefined);
  const on = (side: "left" | "right") =>
    cards.filter((n) => (side === "left" ? n.x < main.x : n.x > main.x + main.width));
  const paths = (side: "left" | "right") => on(side).map((n) => n.sourcePath!.join("."));
  return { nodes, containers, edges, main, cards, on, paths };
}

describe("a service that calls the viewed service and is called by it (#4347)", () => {
  it("has a card on each side, and no frame is empty", () => {
    const { containers, cards, paths } = laidOut(SRC);
    expect(paths("left")).toEqual(["Pay.Gateway", "Pay.Report"]);
    expect(paths("right")).toEqual(["Pay.Gateway"]);
    const ghostFrames = containers.filter((c) => c.ghost && c.id === "Pay");
    expect(ghostFrames).toHaveLength(2);
    for (const f of ghostFrames) {
      const held = cards.filter((n) => n.x >= f.x && n.x + n.width <= f.x + f.width);
      expect(held.length).toBeGreaterThan(0);
    }
  });

  it("ends each edge on the card of its side", () => {
    const { edges, main, on } = laidOut(SRC);
    const [caller] = on("left");
    const [callee] = on("right");
    const edge = (label: string) => edges.find((e) => e.label === label)!;
    expect(edge("result").from).toBe(caller.id);
    expect(edge("result").fromPoint.x).toBe(caller.x + caller.width);
    expect(edge("result").toPoint.x).toBe(main.x);
    expect(edge("charge").to).toBe(callee.id);
    expect(edge("charge").fromPoint.x).toBe(main.x + main.width);
    expect(edge("charge").toPoint.x).toBe(callee.x);
  });

  it("keeps the id of a service on one side only", () => {
    const { on } = laidOut(`${shop("")}\n${PAY}`);
    expect(on("left").map((n) => n.id)).toEqual(["Pay.Gateway", "Pay.Report"]);
  });

  it("styles both cards and both edges by the rules that name the service", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/index.krs", `@import "a.krs.style"\n${SRC}`);
    await fs.writeFile(
      "/p/a.krs.style",
      `#Gateway { background-color: #111111; }
edge[from=Pay.Gateway] { color: #222222; }
edge[to=Pay.Gateway] { color: #333333; }`,
    );
    const { svg } = await compileProject("/p/index.krs", fs, { viewPath });
    const cards = [
      ...svg.matchAll(/data-node-id="(?:__unassigned__\.)?Pay\.Gateway"[^]*?fill="([^"]*)"/g),
    ];
    expect(cards.map(([, fill]) => fill)).toEqual(["#111111", "#111111"]);
    expect(svg).toMatch(/data-edge-from="Pay\.Gateway"[^]*?stroke="#222222"/);
    expect(svg).toMatch(/data-edge-from="Sales"[^]*?stroke="#333333"/);
  });

  it("exports both cards, each joined to its own edge", () => {
    const page = buildDrawio(Parser.parse(SRC).value, { view: "system" })
      .split("<diagram ")
      .find((p) => p.startsWith('id="system_Shop_Sales"'))!;
    const cell = (value: string): string =>
      page.split("<mxCell ").find((c) => c.includes(`value="${value}"`))!;
    const attr = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];
    const caller = attr(cell("result"), "source");
    const callee = attr(cell("charge"), "target");
    expect(caller).not.toBe(callee);
    for (const id of [caller, callee]) {
      const card = new RegExp(`id="${id}" value="([^"]*)"`).exec(page);
      expect(card?.[1]).toContain("Card gateway");
    }
  });

  it("draws both cards in a compare, where the service calls it on the new side only", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/p/before.krs", `${shop("")}\n${PAY}`);
    await fs.writeFile("/p/after.krs", SRC);
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/p/before.krs",
      afterEntryPath: "/p/after.krs",
      fs,
      viewPath,
    });
    expect(svg.match(/>Card gateway</g)).toHaveLength(2);
    expect(svg.match(/>Report</g)).toHaveLength(1);
    const edges = [...svg.matchAll(/data-edge-from="([^"]*)" data-edge-to="([^"]*)"/g)];
    expect(edges.map(([, from, to]) => `${from} | ${to}`).sort()).toEqual([
      "Pay.Gateway | Sales",
      "Pay.Report | Sales",
      "Sales | __unassigned__.Pay.Gateway",
    ]);
  });
});
