import { describe, expect, it } from "vitest";
import { compileSystemDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../index.js";
import { injectDiffStyle } from "./diff-style.js";

/** `selector → declarations` for every rule of the injected stylesheet. */
function rulesOf(svg: string): Array<{ selector: string; body: string }> {
  const css = svg.match(/<style>\/\* karasu-diff-style \*\/([\s\S]*?)<\/style>/)?.[1] ?? "";
  const rules: Array<{ selector: string; body: string }> = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    for (const selector of m[1].split(",")) rules.push({ selector: selector.trim(), body: m[2] });
  }
  return rules;
}

const STROKE = { added: "#22c55e", removed: "#ef4444", changed: "#f59e0b" } as const;

describe("diff stylesheet and the edge's hit line (#4173)", () => {
  const rules = rulesOf(injectDiffStyle("<svg></svg>"));

  it("never paints the transparent hit line a line or a routed edge carries", () => {
    const edgeShapes = rules.filter((r) => /\b(line|polyline)\b/.test(r.selector));
    expect(edgeShapes.length).toBeGreaterThan(0);
    for (const { selector } of edgeShapes) {
      expect(selector).toMatch(
        /(line|polyline):not\(\.krs-edge__hitline\):not\(\[data-facet-casing\]\)$/,
      );
    }
  });

  it.each(Object.entries(STROKE))(
    "strokes a straight and a routed %s edge in its colour",
    (state, colour) => {
      for (const shape of ["line", "polyline"]) {
        const rule = rules.find(
          (r) =>
            r.selector ===
            `[data-diff-state="${state}"] ${shape}:not(.krs-edge__hitline):not([data-facet-casing])`,
        );
        expect(rule?.body, `${state} ${shape}`).toContain(`stroke: ${colour}`);
      }
    },
  );

  it("never repaints a facet casing, which carries the facet's colour", () => {
    // The casing's inline style outranks these rules here, but not the app's
    // `!important` copy; both copies leave it out.
    const shapes = rules.filter((r) => /\b(line|polyline|path)\b/.test(r.selector));
    expect(shapes.length).toBeGreaterThan(0);
    for (const { selector } of shapes) expect(selector).toContain(":not([data-facet-casing])");
  });

  it("leaves an edge label's click target and a node's facet ring out of every rect rule", () => {
    // A ring's colour is a presentation attribute, which any rule outranks; the
    // label's click target is transparent and must stay so.
    const rects = rules.filter((r) => /^\[data-diff-state="\w+"\] rect\b/.test(r.selector));
    expect(rects).toHaveLength(3);
    for (const { selector } of rects) {
      expect(selector).toBe(
        `${selector.split(" ")[0]} rect:not([data-facet-ring]):not(.krs-edge__label-hit)`,
      );
    }
  });

  it("names the class the renderer gives the hit line", async () => {
    const head = "system Shop {\n  service Api {}\n  service Web {}\n";
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/b/index.krs", `${head}}\n`);
    await fs.writeFile("/a/index.krs", `${head}  Api -> Web "asks"\n}\n`);
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/b/index.krs",
      afterEntryPath: "/a/index.krs",
      fs,
    });
    const added = svg.match(/<g[^>]*data-diff-state="added"[^>]*>[\s\S]*?<\/g>/)?.[0] ?? "";
    expect(added).toMatch(/<line\b[^>]*class="krs-edge__hitline"/);
  });
});
