import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { DiagramType } from "@karasu-tools/core";
import { optimize } from "svgo";
import { render } from "./render.js";

/**
 * `karasu render` output survives an `svgo` optimization pass.
 *
 * svgo is the default last step of almost every SVG pipeline — committing a
 * diagram to a repo, embedding it in a docs site, shipping it in a README. If
 * karasu's output cannot take that pass without losing what makes it a karasu
 * diagram, the file is only usable unoptimized, and nobody finds out until a
 * downstream build quietly strips something.
 *
 * Two claims, and the second is the one that matters:
 *
 *  1. it optimizes — the pass completes and the output is smaller;
 *  2. it stays *ours* — every `data-node-id` / `data-edge-*` anchor survives,
 *     the output re-parses, and the deep-link ids the permalink contract is
 *     built on (`docs/spec/permalink.md`) are still there.
 *
 * svgo is a devDependency here only: this asserts compatibility with a
 * downstream tool, it does not put svgo in the shipped CLI.
 */

const REPO_ROOT = resolve(__dirname, "../../..");
const EC_SYSTEM_KRS = join(REPO_ROOT, "examples/ja/ec-platform/01-system.krs");
const ORG_KRS = join(REPO_ROOT, "examples/ja/org/system.krs");
const DEPLOY_KRS = join(REPO_ROOT, "examples/ja/ec-platform/06-deploy/deploy.krs");

/** Every `data-*` anchor value in the document, by attribute name. */
function anchors(svg: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [, name, value] of svg.matchAll(/(data-(?:node-id|edge-from|edge-to))="([^"]*)"/g)) {
    const bucket = out.get(name) ?? new Set<string>();
    bucket.add(value);
    out.set(name, bucket);
  }
  return out;
}

describe("karasu render output through the svgo pipeline", () => {
  let tmpDir: string;
  let exitSpy: ReturnType<typeof vi.spyOn>;
  let stdoutSpy: ReturnType<typeof vi.spyOn>;
  let stderrSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "karasu-svgo-"));
    exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);
    // `render` writes the SVG to stdout when no --output is given; the tests
    // below always use --output, so stdout is silenced only to keep the
    // reporter clean.
    stdoutSpy = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    // The deploy fixture legitimately reports unresolved `realizes` targets;
    // they are not this test's subject, so keep them out of the reporter.
    stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  afterEach(() => {
    stderrSpy.mockRestore();
    stdoutSpy.mockRestore();
    exitSpy.mockRestore();
    rmSync(tmpDir, { recursive: true, force: true });
  });

  async function renderToString(
    krsPath: string,
    options: { view?: DiagramType } = {},
  ): Promise<string> {
    const outPath = join(tmpDir, "out.svg");
    await render(krsPath, { ...options, output: outPath });
    return readFileSync(outPath, "utf8");
  }

  const VIEW_CASES: { view: DiagramType; krsPath: string }[] = [
    { view: "system", krsPath: EC_SYSTEM_KRS },
    { view: "org", krsPath: ORG_KRS },
    { view: "deploy", krsPath: DEPLOY_KRS },
  ];

  it.each(VIEW_CASES)(
    "$view view: svgo shrinks the output and it re-parses",
    async ({ view, krsPath }) => {
      const svg = await renderToString(krsPath, { view });

      const optimized = optimize(svg, { multipass: true }).data;

      expect(optimized.length).toBeLessThan(svg.length);
      expect(optimized).toMatch(/^<svg[\s>]/);

      // Re-running the pass proves the output is parseable svgo input, i.e. the
      // first pass did not emit something only it could read.
      expect(() => optimize(optimized, { multipass: true })).not.toThrow();
    },
  );

  it("keeps every node and edge anchor through the pass", async () => {
    const svg = await renderToString(EC_SYSTEM_KRS, { view: "system" });
    const optimized = optimize(svg, { multipass: true }).data;

    const before = anchors(svg);
    const after = anchors(optimized);

    // The fixture has to actually carry anchors, or this test proves nothing.
    expect(before.get("data-node-id")?.size ?? 0).toBeGreaterThan(0);
    expect(before.get("data-edge-from")?.size ?? 0).toBeGreaterThan(0);

    for (const [name, values] of before) {
      // Every anchor value present before the pass is present after it.
      expect({ [name]: Array.from(after.get(name) ?? []).sort() }).toEqual({
        [name]: Array.from(values).sort(),
      });
    }
  });

  it.each([
    ["system", EC_SYSTEM_KRS],
    // Its team levels also answer to the anchor written before (#4241).
    ["org", ORG_KRS],
  ])(
    "keeps the bundled all-views output navigable (ids and <style> intact): %s",
    async (_name, krsPath) => {
      // The bundled output is the fragile case: its tab switching is pure CSS
      // `:target` against element ids, so an id-mangling or style-dropping pass
      // would leave a file that renders but no longer navigates (AT-0041).
      const svg = await renderToString(krsPath);
      const optimized = optimize(svg, { multipass: true }).data;

      const ids = (input: string) =>
        new Set(Array.from(input.matchAll(/\sid="([^"]+)"/g), (m) => m[1]));
      const before = ids(svg);
      expect(before.size).toBeGreaterThan(0);

      const after = ids(optimized);
      // Compare as sets so a dropped id shows up in the diff by name.
      expect(
        Array.from(after)
          .filter((id) => before.has(id))
          .sort(),
      ).toEqual(Array.from(before).sort());

      // An older anchor opens its level only as a direct child of it. svgo may
      // move the group's `id` and `class` to the `<svg>` in it, which still is one.
      const older = (input: string) =>
        Array.from(
          input.matchAll(
            /<g id="([^"]+)" class="krs-view"><(?:g|svg)(?: xmlns="[^"]*")? id="([^"]+)" class="krs-anchor"/g,
          ),
          ([, level, anchor]) => `${anchor} in ${level}`,
        );
      expect(older(svg).length > 0).toBe(krsPath === ORG_KRS);
      expect(older(optimized)).toEqual(older(svg));

      // `:target` rules live in an embedded stylesheet — losing it silently
      // disables tab navigation.
      expect(svg).toContain("<style");
      expect(optimized).toContain("<style");
      expect(optimized).toContain(":target");
    },
  );

  // svgo deletes a plain `href` from an `<a>`, which left every link dead (#4286).
  it("keeps the target of every link in the bundle", async () => {
    const krsPath = join(tmpDir, "links.krs");
    writeFileSync(
      krsPath,
      `system S { service A { domain D { entity E {} usecase U {} } } }
       organization O { team T { team Sub {} } }`,
    );
    const svg = await renderToString(krsPath);
    const optimized = optimize(svg, { multipass: true }).data;

    // Where each link goes, in document order, whichever spelling it is left with.
    const targets = (input: string) =>
      Array.from(
        input.matchAll(/<a\b[^>]*>/g),
        ([tag]) => /\s(?:xlink:)?href="([^"]*)"/.exec(tag)?.[1],
      );
    expect(targets(svg)).toContain("#krs-org-root"); // a tab
    expect(targets(svg)).toContain("#krs-system-A"); // a card, and a Back button
    expect(targets(svg)).not.toContain(undefined);
    expect(targets(optimized)).toEqual(targets(svg));
    // Without the declaration of the prefix the file is not XML.
    expect(optimized).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
  });

  it("keeps the SVG file of a shape", async () => {
    const picture = '<svg xmlns="http://www.w3.org/2000/svg"><path id="pay" d="M0 0z"/></svg>';
    const krsPath = join(tmpDir, "picture.krs");
    writeFileSync(join(tmpDir, "pay.svg"), picture);
    writeFileSync(join(tmpDir, "main.krs.style"), '#A { shape: url("pay.svg"); }');
    writeFileSync(krsPath, '@import "main.krs.style"\nsystem S { service A {} }');
    const svg = await renderToString(krsPath);
    const optimized = optimize(svg, { multipass: true }).data;

    /** What the card shows: the definition its `<use>` names, under whichever id. */
    const shown = (input: string) =>
      Array.from(input.matchAll(/<use\b[^>]*href="#([^"]+)"/g), ([, id]) => {
        const image = input.match(/<image\b[^>]*>/g)?.find((tag) => tag.includes(` id="${id}"`));
        return decodeURIComponent(/\shref="([^"]*)"/.exec(image ?? "")?.[1] ?? "");
      });
    expect(shown(svg)).toEqual([`data:image/svg+xml,${picture}`]);
    expect(shown(optimized)).toEqual(shown(svg));
  });

  // svgo turns the boxes of the tabs into paths, which a rule for `rect` lost, and
  // moves a rule for one tab onto it, where it wins over the one for the open tab.
  it.each([
    ["one", "organization O { team T {} }"],
    ["two", "system S { service A {} }\norganization O { team T {} }"],
  ])("keeps the colours of the tab bar with %s of its tabs enabled", async (_name, krs) => {
    const krsPath = join(tmpDir, "tabs.krs");
    writeFileSync(krsPath, krs);
    const optimized = optimize(await renderToString(krsPath), { multipass: true }).data;

    const boxes = Array.from(
      optimized.matchAll(/<\w+ [^>]*class="krs-tab-box"[^>]*>/g),
      (m) => m[0],
    );
    expect(boxes).toHaveLength(3);
    for (const box of boxes) {
      expect(box).toMatch(/ fill="#/);
      expect(box).not.toContain("style=");
    }
    expect(optimized).toMatch(/svg:has\(\[id\^=krs-org-\]:target\) \.krs-tab--org \.krs-tab-box/);
  });

  // svgo moves a rule that matches one element onto it, then deletes what that
  // hides: a plain `display: none` for `.krs-pane` or `.krs-view` empties a
  // bundle of one view or of one level (#4286).
  it.each([
    ["system", "system S { service A { domain D { usecase U {} } } }", "A"],
    ["org", "organization O { team T { team Sub {} } }", "T"],
    ["system", "system S { service A {} }", "A"],
    ["org", "organization O { team T {} }", "T"],
  ])("keeps the only view of a bundle: %s, %s", async (view, krs, node) => {
    const krsPath = join(tmpDir, "one-view.krs");
    writeFileSync(krsPath, krs);
    const optimized = optimize(await renderToString(krsPath), { multipass: true }).data;

    expect(optimized).toContain(`id="krs-${view}-root"`);
    expect(optimized).toContain(`data-node-id="${node}"`);
    expect(optimized).not.toMatch(/style="[^"]*display:\s*none/);
  });
});
