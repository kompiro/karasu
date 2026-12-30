import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-3181 (docs/acceptance/edge-label-focus-canvas.md, AC-8): the scale the focus
 * canvas opens at leaves room for the scrollbar of a tall drawing. In a file of
 * its own: launch options are a worker's, not a test's.
 */

const GETTING_STARTED = readFileSync(
  fileURLToPath(new URL("../../../examples/en/getting-started/index.krs", import.meta.url)),
  "utf8",
);

// Playwright hides scrollbars in a headless browser.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } });

// Shrunk to the panel, and at its own size in a panel as wide as the drawing.
for (const width of [1280, 1900]) {
  test(`a scrollbar takes no room from a tall canvas at ${width} px (AT-G)`, async ({
    page,
    opfs,
  }) => {
    await page.setViewportSize({ width, height: 560 });
    await opfs.seed({
      projects: [{ id: "gs", name: "GS", files: { "index.krs": GETTING_STARTED } }],
      lastProjectId: "gs",
    });
    await opfs.gotoApp();
    await page.getByRole("button", { name: "Enter focus mode" }).click();
    await page.locator('.preview-container svg [data-node-id="ECommerce"]').first().hover();
    await page.locator(".node-focus-pill").click();

    const body = page.locator(".focus-canvas__body");
    const drawn = await body.evaluate((el: HTMLElement) => {
      const view = el.getBoundingClientRect();
      return {
        scrollbar: el.offsetWidth - el.clientWidth,
        tall: el.scrollHeight - el.clientHeight,
        // Not `scrollWidth`, which rounds: half a pixel too many has a scrollbar as well.
        wide: el.offsetHeight - el.clientHeight,
        cut: [...el.querySelectorAll(".focus-canvas__card")].filter((card) => {
          const r = card.getBoundingClientRect();
          return r.left < view.left - 1 || r.right > view.left + el.clientWidth + 1;
        }).length,
      };
    });
    expect(drawn.scrollbar).toBeGreaterThan(0);
    expect(drawn.tall).toBeGreaterThan(0);
    expect(drawn.wide).toBe(0);
    expect(drawn.cut).toBe(0);

    // A pane beside the editor can have a fraction of a pixel in its width.
    // Without a scrollbar at the side, whose own width hides it.
    await page.setViewportSize({ width, height: 900 });
    for (const less of [0.2, 0.5, 0.8]) {
      await page.locator(".focus-canvas").evaluate((el: HTMLElement, px) => {
        el.style.right = `${px}px`;
      }, less);
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      );
      expect(
        await body.evaluate((el: HTMLElement) => el.offsetHeight - el.clientHeight),
        `${less} px less`,
      ).toBe(0);
    }
  });
}
