import { describe, expect, it } from "vitest";
import { compileSystemDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../index.js";
import { injectDiffStyle } from "./diff-style.js";

/** Split `a, b:where(:not(c, d))` at its top-level commas only. */
function splitSelectors(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === "(") depth++;
    else if (list[i] === ")") depth--;
    else if (list[i] === "," && depth === 0) {
      out.push(list.slice(from, i).trim());
      from = i + 1;
    }
  }
  out.push(list.slice(from).trim());
  return out;
}

/** `selector → declarations` for every rule of the injected stylesheet. */
function rulesOf(svg: string): Array<{ selector: string; body: string }> {
  const css = svg.match(/<style>\/\* karasu-diff-style \*\/([\s\S]*?)<\/style>/)?.[1] ?? "";
  const rules: Array<{ selector: string; body: string }> = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    for (const selector of splitSelectors(m[1])) rules.push({ selector, body: m[2] });
  }
  return rules;
}

/**
 * Specificity as `[ids, classes/attributes/pseudo-classes, types]`, enough for
 * these rules: `:where(…)` counts nothing, and an element name counts one.
 */
function specificity(selector: string): [number, number, number] {
  let rest = selector;
  while (rest.includes(":where(")) rest = rest.replace(/:where\((?:[^()]|\([^()]*\))*\)/, "");
  const ids = (rest.match(/#[\w-]+/g) ?? []).length;
  const classes = (rest.match(/\[[^\]]*\]|\.[\w-]+|:[\w-]+/g) ?? []).length;
  const types = (rest.match(/(?:^|[\s>+~])[a-z][\w-]*/g) ?? []).length;
  return [ids, classes, types];
}

const STROKE = { added: "#22c55e", removed: "#ef4444", changed: "#f59e0b" } as const;
const EXCLUDED = {
  line: ":where(:not(.krs-edge__hitline, [data-facet-casing]))",
  polyline: ":where(:not(.krs-edge__hitline, [data-facet-casing]))",
  path: ":where(:not([data-facet-casing], [data-pictogram]))",
  circle: ":where(:not([data-pictogram]))",
  rect: ":where(:not([data-facet-ring], .krs-edge__label-hit))",
} as const;

describe("diff stylesheet leaves hit targets and facet marks alone (#4173)", () => {
  const rules = rulesOf(injectDiffStyle("<svg></svg>"));
  const stateRules = (shape: string) =>
    rules.filter((r) => new RegExp(`^\\[data-diff-state="\\w+"\\] ${shape}\\b`).test(r.selector));

  it.each(Object.entries(EXCLUDED))(
    "keeps the hit line, the label's click target, casings and rings out of every %s rule",
    (shape, exclusion) => {
      // The hit line and the label's click target are transparent; a casing or
      // a ring carries its facet's colour, by an inline style the app's
      // `!important` copy outranks, or by an attribute any rule outranks.
      const shapes = stateRules(shape);
      expect(shapes).toHaveLength(3);
      for (const { selector } of shapes)
        expect(selector).toMatch(new RegExp(`${shape}${exclusion.replace(/[()[\].]/g, "\\$&")}$`));
    },
  );

  it("leaves the picture in a card's medallion out, and strokes the medallion (#4376)", async () => {
    const fs = new InMemoryFileSystemProvider();
    const stores =
      "  database Db {}\n  queue Jobs {}\n  storage Files {}\n  user Buyer {}\n  service Api {}\n";
    await fs.writeFile("/b/index.krs", "system Shop {\n  service Api {}\n}\n");
    await fs.writeFile("/a/index.krs", `system Shop {\n${stores}}\n`);
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/b/index.krs",
      afterEntryPath: "/a/index.krs",
      fs,
    });
    for (const id of ["Db", "Jobs", "Files", "Buyer"]) {
      const card = svg.split(`data-node-id="${id}"`)[1].split("data-node-id=")[0];
      // The card's frame and the ring come first, then the picture.
      const [frame, ring, ...rest] = [
        ...card.matchAll(/<(?:rect|circle|path|ellipse)\b[^>]*>/g),
      ].map((m) => m[0]);
      expect([frame, ring].join(), `card ${id}`).not.toContain("data-pictogram");
      expect(rest.length, `card ${id}`).toBeGreaterThan(0);
      for (const tag of rest) expect(tag, `card ${id}`).toContain("data-pictogram");
    }
  });

  it.each(Object.entries(STROKE))(
    "strokes a straight and a routed %s edge in its colour",
    (state, colour) => {
      for (const shape of ["line", "polyline"] as const) {
        const rule = rules.find(
          (r) => r.selector === `[data-diff-state="${state}"] ${shape}${EXCLUDED[shape]}`,
        );
        expect(rule?.body, `${state} ${shape}`).toContain(`stroke: ${colour}`);
      }
    },
  );

  it("adds no specificity with the exclusions, so a badge's ring still outranks a card's rect rule", () => {
    // A badge sits inside its card's group: on a changed card that gained an
    // annotation, the badge's `added` rule must beat the card's `changed` one.
    for (const state of Object.keys(STROKE)) {
      const card = rules.find(
        (r) => r.selector === `[data-diff-state="${state}"] rect${EXCLUDED.rect}`,
      );
      const badge = rules.find(
        (r) => r.selector === `[data-node-badge][data-diff-state="${state}"] rect`,
      );
      expect(specificity(card!.selector)).toEqual([0, 1, 1]);
      expect(specificity(badge!.selector)).toEqual([0, 2, 1]);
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
