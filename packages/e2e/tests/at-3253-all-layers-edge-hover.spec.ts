import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootMemoryApp } from "../fixtures/boot.js";
import { openViewTab } from "../fixtures/tabs.js";

/**
 * Hovering an edge in "Show all layers" highlights it and dims the others, as
 * in the preview (#3253, docs/acceptance/3253-all-layers-edge-hover.md). The
 * diagram is in an iframe the app's stylesheet does not reach.
 */

const HR_TOOL = readFileSync(
  fileURLToPath(new URL("../../../examples/en/hr-tool/system.krs", import.meta.url)),
  "utf8",
);

const STROKE = "line:not(.krs-edge__hitline), polyline:not(.krs-edge__hitline), path";

/** The opacity a reader sees: the element's own times every ancestor's. */
const effectiveOpacity = (locator: Locator) =>
  locator.evaluate((el) => {
    let o = 1;
    for (let n: Element | null = el; n !== null; n = n.parentElement) {
      o *= Number.parseFloat(getComputedStyle(n).opacity);
    }
    return Math.round(o * 1000) / 1000;
  });

test("AT-3253 an edge hovered in all layers stands out and dims the other edges and marks", async ({
  page,
  opfs,
}) => {
  await bootMemoryApp(page, opfs, HR_TOOL);
  await openViewTab(page, "System");
  await page.getByRole("button", { name: "Toggle all layers" }).click();
  const iframe = page.locator('iframe[title="Full diagram view"]');
  const frame = page.frameLocator('iframe[title="Full diagram view"]');
  const edges = frame.locator(".krs-edge");
  const marks = frame.locator("[data-edges]");
  await expect(marks.first()).toBeAttached();

  // An edge with a mark of its own while its layer has others' marks too, and a
  // point on its line where the pointer reaches the edge itself.
  const target = await edges.evaluateAll((groups) => {
    const allMarks = [...document.querySelectorAll("[data-edges]")];
    const names = (m: Element, index: string) =>
      m.getAttribute("data-edges")!.split(" ").includes(index);
    for (const [nth, g] of groups.entries()) {
      const index = g.getAttribute("data-edge-index");
      const layer = g.closest("svg")!;
      if (index === null) continue;
      const inLayer = allMarks.filter((m) => m.closest("svg") === layer);
      const own = inLayer.find((m) => names(m, index));
      const other = inLayer.find((m) => !names(m, index));
      if (!own || !other) continue;
      const line = g.querySelector<SVGGeometryElement>(".krs-edge__hitline")!;
      line.scrollIntoView({ block: "center", inline: "center" });
      const m = line.getScreenCTM()!;
      for (let i = 1; i < 50; i++) {
        const p = line.getPointAtLength((line.getTotalLength() * i) / 50);
        const x = p.x * m.a + p.y * m.c + m.e;
        const y = p.x * m.b + p.y * m.d + m.f;
        if (document.elementFromPoint(x, y)?.closest(".krs-edge") !== g) continue;
        return {
          nth,
          x,
          y,
          peer: groups.findIndex((e) => e !== g && e.closest("svg") === layer),
          elsewhere: groups.findIndex((e) => e.closest("svg") !== layer),
          own: allMarks.indexOf(own),
          other: allMarks.indexOf(other),
        };
      }
    }
    return null;
  });
  expect(target).not.toBeNull();
  const t = target!;
  expect(t.peer).toBeGreaterThanOrEqual(0);
  expect(t.elsewhere).toBeGreaterThanOrEqual(0);

  const rest = await effectiveOpacity(edges.nth(t.peer));
  const box = (await iframe.boundingBox())!;
  await page.mouse.move(box.x + t.x, box.y + t.y);

  await expect(edges.nth(t.nth).locator(STROKE).first()).toHaveCSS("stroke-width", "3px");
  await expect.poll(() => effectiveOpacity(edges.nth(t.nth))).toBe(1);
  await expect(edges.nth(t.peer)).toHaveCSS("opacity", "0.25");
  await expect(edges.nth(t.elsewhere)).toHaveCSS("opacity", "0.25");
  await expect(marks.nth(t.own)).toHaveCSS("opacity", "1");
  await expect(marks.nth(t.other)).toHaveCSS("opacity", "0.25");

  // Off the frame, everything comes back.
  await page.mouse.move(1, 1);
  await expect.poll(() => effectiveOpacity(edges.nth(t.peer))).toBe(rest);
  await expect(marks.nth(t.other)).toHaveCSS("opacity", "1");
});
