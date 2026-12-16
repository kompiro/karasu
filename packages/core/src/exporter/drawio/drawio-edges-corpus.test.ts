/**
 * The draw.io export leaves out an edge whose end it cannot place on the page,
 * silently, so a kind of end nobody thought of is a line missing from the file.
 * `exportDrawio` is wrapped to read the layouts `buildDrawio` hands it, and every
 * edge of every page of every example must come out as a cell (ADR-3038 D4).
 */
import { beforeEach, expect, it, vi } from "vitest";
import { loadExampleCorpus } from "../../renderer/fixtures/example-corpus.js";
import { buildDrawio } from "./build-drawio-project.js";
import type { DrawioPage } from "./drawio-exporter.js";

let pages: DrawioPage[] = [];
vi.mock("./drawio-exporter.js", async (importOriginal) => {
  const mod = await importOriginal<typeof import("./drawio-exporter.js")>();
  const exportDrawio: typeof mod.exportDrawio = (input) => {
    pages = input.pages;
    return mod.exportDrawio(input);
  };
  return { ...mod, exportDrawio };
});

beforeEach(() => {
  pages = [];
});

it("exports every edge the layout draws, on every page of every example", async () => {
  const missing: string[] = [];
  let drawn = 0;
  for (const { name, krsFile } of await loadExampleCorpus()) {
    const diagrams = buildDrawio(krsFile).split("<diagram ").slice(1);
    for (const [i, page] of pages.entries()) {
      const cells = [...diagrams[i]!.matchAll(/ edge="1"/g)].length;
      // An edge between two systems is still left out of the root page (#4139).
      const crossSystem = page.id === "system" && krsFile.systems.length > 1;
      const expected = page.layout.edges.filter((e) => !crossSystem || e.fromKey !== undefined);
      if (cells !== expected.length) {
        missing.push(`${name} ${page.id}: ${cells} of ${expected.length}`);
      }
      drawn += cells;
    }
  }
  expect(missing).toEqual([]);
  expect(drawn).toBeGreaterThan(500);
}, 60_000);
