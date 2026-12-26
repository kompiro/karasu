/**
 * A drill-down's callers stack down the left of the frame, and each caller's
 * edge is drawn level with it. The frame has to reach every one of those
 * levels, or the lower edges end in empty space below it (#4141).
 */
import { describe, expect, it } from "vitest";
import { Parser } from "../parser/parser.js";
import type { KrsFile } from "../types/ast.js";
import { extractView } from "../view/view-extract.js";
import { physicalTargetsOf } from "../spec/infra-index.js";
import { loadExampleCorpus } from "./fixtures/example-corpus.js";
import { layout } from "./layout.js";
import type { LayoutResult } from "./layout-types.js";

function laidOut(krs: KrsFile, path: string[]): LayoutResult {
  const slice = extractView(krs.systems, path, krs.domains, [], undefined, physicalTargetsOf(krs));
  return layout(slice, { ownerIndex: krs.ownerIndex });
}

/** The ends of the callers' edges that miss the left side of the main frame. */
function endsOffTheFrame(r: LayoutResult, callers: ReadonlySet<string>): string[] {
  const frame = r.containers.find((c) => !c.ghost && c.ghostBand === undefined);
  if (!frame) return [];
  return r.edges.flatMap((e) => {
    if (!e.ghost || !(callers.has(e.from) || callers.has(e.to))) return [];
    const end = callers.has(e.from) ? e.toPoint : e.fromPoint;
    const onSide = end.x === frame.x && end.y > frame.y && end.y < frame.y + frame.height;
    return onSide ? [] : [`${e.from} -> ${e.to} at (${end.x}, ${end.y})`];
  });
}

describe("callers stacked beside a drill-down's frame (#4141)", () => {
  it("grows the frame to the last caller when they stack taller than it", () => {
    const callers = ["U1", "U2", "U3", "U4"];
    const krs = Parser.parse(`
      system S {
        ${callers.map((u) => `user ${u} {}`).join("\n")}
        service Order { domain D {} }
        ${callers.map((u) => `${u} -> Order`).join("\n")}
      }
    `).value;
    const r = laidOut(krs, ["S", "Order"]);
    expect(endsOffTheFrame(r, new Set(callers))).toEqual([]);
    const frame = r.containers.find((c) => c.id === "Order")!;
    const system = r.containers.find((c) => c.id === "S")!;
    expect(frame.y + frame.height).toBeLessThan(system.y + system.height);
  });

  it("leaves a frame alone that already reaches every caller", () => {
    const model = (call: string) =>
      Parser.parse(`
        system S {
          user U {}
          service Order { domain D {} domain E {} domain F {} }
          ${call}
        }
      `).value;
    const frameOf = (r: LayoutResult) => r.containers.find((c) => c.id === "Order")!;
    const called = laidOut(model("U -> Order"), ["S", "Order"]);
    const alone = laidOut(model(""), ["S", "Order"]);
    expect(frameOf(called).height).toBe(frameOf(alone).height);
    expect(endsOffTheFrame(called, new Set(["U"]))).toEqual([]);
  });

  it("ends every caller's edge on the frame, in every example, and grows only a frame that misses one", async () => {
    const off: string[] = [];
    const grown: string[] = [];
    let checked = 0;
    for (const { name, krsFile } of await loadExampleCorpus()) {
      for (const system of krsFile.systems) {
        for (const service of system.children) {
          if (service.kind !== "service") continue;
          const slice = extractView(
            krsFile.systems,
            [system.id, service.id],
            krsFile.domains,
            [],
            undefined,
            physicalTargetsOf(krsFile),
          );
          if (slice.ghostUsers.length === 0) continue;
          const r = layout(slice, { ownerIndex: krsFile.ownerIndex });
          const callers = new Set(slice.ghostUsers.map((u) => u.key));
          checked += callers.size;
          off.push(...endsOffTheFrame(r, callers).map((e) => `${name} ${service.id}: ${e}`));
          // The same page without its callers: the frame as its cards make it.
          const bare = layout(
            { ...slice, ghostUsers: [], ghostUserEdges: [] },
            { ownerIndex: krsFile.ownerIndex },
          );
          const frameOf = (l: LayoutResult) =>
            l.containers.find((c) => !c.ghost && c.ghostBand === undefined)!;
          const reach = frameOf(bare).y + frameOf(bare).height - 8;
          const levels = slice.ghostUsers.map((u) => {
            const n = r.nodes.get(u.key)!;
            return n.y + n.height / 2;
          });
          const misses = levels.some((y) => y > reach);
          if (!misses && frameOf(r).height !== frameOf(bare).height) {
            grown.push(`${name} ${service.id}`);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(40);
    expect(off).toEqual([]);
    expect(grown).toEqual([]);
  }, 60_000);
});
