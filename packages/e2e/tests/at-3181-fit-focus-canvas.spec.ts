import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";
import { focusEditor } from "../fixtures/keyboard.js";

/**
 * AT-3181 (docs/acceptance/edge-label-focus-canvas.md, AC-8): the focus canvas
 * opens as large as its panel's width allows, from 0.75 to 1, and the reader can
 * zoom it. The arithmetic is covered in `scale.test.ts`; this spec has what
 * needs a layout.
 */

const GETTING_STARTED = readFileSync(
  fileURLToPath(new URL("../../../examples/en/getting-started/index.krs", import.meta.url)),
  "utf8",
);

const svg = (page: Page) => page.locator(".focus-canvas__svg");
const body = (page: Page) => page.locator(".focus-canvas__body");
const smaller = (page: Page) => page.getByRole("button", { name: "− Smaller" });
const larger = (page: Page) => page.getByRole("button", { name: "＋ Larger" });

/** How large the drawing is on the screen, as a share of its own size. */
const scaleOf = (page: Page) =>
  svg(page).evaluate((el) => el.getBoundingClientRect().width / Number(el.getAttribute("width")));

async function openCanvas(page: Page, opfs: OpfsFixture, { withEditor = false } = {}) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await opfs.seed({
    projects: [{ id: "gs", name: "GS", files: { "index.krs": GETTING_STARTED } }],
    lastProjectId: "gs",
  });
  await opfs.gotoApp();
  await expect(page.locator('.preview-container svg [data-node-id="ECommerce"]')).toBeVisible();
  if (!withEditor) await page.getByRole("button", { name: "Enter focus mode" }).click();
  await page.locator('.preview-container svg [data-node-id="ECommerce"]').first().hover();
  await page.locator(".node-focus-pill").click();
  await expect(page.locator(".focus-canvas__title")).toBeVisible();
}

/** The cards that are not whole inside the panel, left to right. */
const cutCards = (page: Page) =>
  body(page).evaluate((el) => {
    const view = el.getBoundingClientRect();
    return [...el.querySelectorAll(".focus-canvas__card")]
      .filter((card) => {
        const r = card.getBoundingClientRect();
        return r.left < view.left - 1 || r.right > view.right + 1;
      })
      .map((card) => card.getAttribute("data-focus-node"));
  });

test("with the editor hidden, every neighbour is inside the panel (AT-A)", async ({
  page,
  opfs,
}) => {
  await openCanvas(page, opfs);
  const scale = await scaleOf(page);
  expect(scale).toBeGreaterThanOrEqual(0.749);
  expect(scale).toBeLessThan(1);
  expect(await cutCards(page)).toEqual([]);
  // Fitted to the width, there is nothing to scroll to at its sides.
  expect(await body(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
});

test("a narrow panel stops at 0.75, and opens on the node (AT-B)", async ({ page, opfs }) => {
  await openCanvas(page, opfs, { withEditor: true });
  expect(await scaleOf(page)).toBeCloseTo(0.75, 2);
  const off = await body(page).evaluate((el) => {
    const view = el.getBoundingClientRect();
    const node = el.querySelector('[data-focus-node="ECommerce"]')!.getBoundingClientRect();
    return node.left + node.width / 2 - (view.left + view.width / 2);
  });
  expect(Math.abs(off)).toBeLessThan(2);
});

test("the buttons zoom around the middle of the panel, and end at both ends (AT-C)", async ({
  page,
  opfs,
}) => {
  await openCanvas(page, opfs);
  const opened = await scaleOf(page);
  /** The point of the drawing in the middle of the panel, as a share of its width. */
  const middle = () =>
    body(page).evaluate((el) => {
      const view = el.getBoundingClientRect();
      const r = el.querySelector("svg")!.getBoundingClientRect();
      return (view.left + view.width / 2 - r.left) / r.width;
    });

  await larger(page).click();
  await expect.poll(() => scaleOf(page)).toBeCloseTo(opened * 1.25, 2);
  const at = await middle();
  const place = await larger(page).boundingBox();
  await larger(page).click();
  // The step past the drawing's own size stops there.
  await expect.poll(() => scaleOf(page)).toBeCloseTo(1, 3);
  expect(await middle()).toBeCloseTo(at, 2);
  // The panel keeps its width once the reader zooms, so the button is where it was.
  expect(await larger(page).boundingBox()).toEqual(place);

  // By keyboard, to the end: the button is disabled, and its place in the Tab order passes on.
  await larger(page).focus();
  for (let i = 0; i < 6 && (await larger(page).isEnabled()); i++)
    await page.keyboard.press("Enter");
  await expect(larger(page)).toBeDisabled();
  expect(await scaleOf(page)).toBeCloseTo(2, 2);
  await expect(smaller(page)).toBeFocused();

  for (let i = 0; i < 12 && (await smaller(page).isEnabled()); i++) {
    await page.keyboard.press("Enter");
  }
  await expect(smaller(page)).toBeDisabled();
  // The whole drawing is in view, both ways, and in the middle of the panel.
  const left = await body(page).evaluate((el) => {
    const view = el.getBoundingClientRect();
    const r = el.querySelector("svg")!.getBoundingClientRect();
    return {
      over: [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight],
      off: r.left + r.width / 2 - (view.left + view.width / 2),
    };
  });
  expect(left.over).toEqual([0, 0]);
  expect(Math.abs(left.off)).toBeLessThan(2);
  await page.keyboard.press("Escape");
  await expect(page.locator(".focus-canvas")).toHaveCount(0);
});

test("Ctrl + wheel zooms at the pointer, and the wheel alone scrolls (AT-D)", async ({
  page,
  opfs,
}) => {
  await openCanvas(page, opfs);
  const before = await scaleOf(page);
  const card = page.locator('.focus-canvas [data-focus-node="ECommerce"]').first();
  const box = (await card.boundingBox())!;
  const at = { x: box.x + 10, y: box.y + 10 };
  await page.mouse.move(at.x, at.y);
  /** Where the pointer is on the drawing. */
  const under = () =>
    svg(page).evaluate((el, p) => {
      const r = el.getBoundingClientRect();
      return [(p.x - r.left) / r.width, (p.y - r.top) / r.height];
    }, at);
  const [x] = await under();
  await page.keyboard.down("Control");
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  await page.keyboard.up("Control");
  await expect.poll(() => scaleOf(page)).toBeGreaterThan(before * 1.8);
  expect((await under())[0]).toBeCloseTo(x, 2);
  // The page itself was not zoomed, and neither was the diagram under the canvas.
  expect(await page.evaluate(() => window.devicePixelRatio)).toBe(1);
  await expect(page.locator(".preview-zoom-layer")).toHaveAttribute("style", /scale\(1\)/);

  // In the middle of a drag, the drag goes on from where the zoom left the view.
  // Beside the card and its lines, where a press pans.
  await page.mouse.move(at.x, box.y - 30);
  await page.mouse.down();
  await page.mouse.move(at.x + 20, box.y - 30, { steps: 4 });
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 100);
  await page.keyboard.up("Control");
  await expect.poll(() => scaleOf(page)).toBeLessThan(before * 1.8);
  const left = await body(page).evaluate((el) => el.scrollLeft);
  await page.mouse.move(at.x + 21, box.y - 30);
  await expect.poll(() => body(page).evaluate((el) => el.scrollLeft)).toBeCloseTo(left - 1, 0);
  await page.mouse.up();

  const scale = await scaleOf(page);
  const top = await body(page).evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, 60);
  await expect.poll(() => body(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(top);
  expect(await scaleOf(page)).toBe(scale);
});

test("an edit keeps the reader's zoom and place, and a move forgets them (AT-E)", async ({
  page,
  opfs,
}) => {
  await openCanvas(page, opfs, { withEditor: true });
  for (let i = 0; i < 3; i++) await larger(page).click();
  const scale = await scaleOf(page);
  // Larger than a canvas ever opens at, so a zoom that is kept after a move shows.
  expect(scale).toBeGreaterThan(1.2);
  await body(page).evaluate((el) => el.scrollTo(30, 20));
  // Pasted over the whole text in one edit: an empty diagram in between would close the canvas.
  const edited = GETTING_STARTED.replace('"Process payments"', '"Process card payments"');
  await page.evaluate((text) => navigator.clipboard.writeText(text), edited);
  await focusEditor(page);
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Control+V");
  await expect(svg(page)).toContainText("Process card payments");
  expect(await scaleOf(page)).toBeCloseTo(scale, 3);
  expect(await body(page).evaluate((el) => [el.scrollLeft, el.scrollTop])).toEqual([30, 20]);

  await page
    .locator('.focus-canvas .focus-canvas__card[role="button"]')
    .first()
    .dispatchEvent("click");
  const back = page.getByRole("button", { name: "← Back" });
  await expect(back).toBeVisible();
  expect(await scaleOf(page)).toBeLessThanOrEqual(1);
  await back.click();
  await expect(back).toHaveCount(0);
  expect(await scaleOf(page)).toBeCloseTo(0.75, 2);

  // To an edge as well.
  for (let i = 0; i < 3; i++) await larger(page).click();
  await page.locator(".focus-canvas .focus-canvas__lane").first().dispatchEvent("click");
  await expect(back).toBeVisible();
  expect(await scaleOf(page)).toBeLessThanOrEqual(1);
});

test("a wider window enlarges a fitted canvas, and leaves a zoomed one (AT-F)", async ({
  page,
  opfs,
}) => {
  await openCanvas(page, opfs);
  const before = await scaleOf(page);
  await page.setViewportSize({ width: 1900, height: 800 });
  await expect.poll(() => scaleOf(page)).toBe(1);
  expect(await cutCards(page)).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(() => scaleOf(page)).toBeCloseTo(before, 3);

  await larger(page).click();
  const zoomed = await scaleOf(page);
  expect(zoomed).toBeGreaterThan(before);
  await page.setViewportSize({ width: 1900, height: 800 });
  await expect
    .poll(() => page.locator(".focus-canvas").evaluate((el) => el.clientWidth))
    .toBeGreaterThan(1500);
  expect(await scaleOf(page)).toBeCloseTo(zoomed, 3);
});

test("on a phone, every button of the bar is inside the panel (AT-H)", async ({ page, opfs }) => {
  await openCanvas(page, opfs);
  await page.setViewportSize({ width: 390, height: 800 });
  // A move, so that Back is there too.
  await page
    .locator('.focus-canvas .focus-canvas__card[role="button"]')
    .first()
    .dispatchEvent("click");
  await expect(page.getByRole("button", { name: "← Back" })).toBeVisible();
  const outside = await page.locator(".focus-canvas__panel").evaluate((panel) => {
    const view = panel.getBoundingClientRect();
    return [...panel.querySelectorAll(".focus-canvas__bar button")]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.left < view.left || r.right > view.right;
      })
      .map((b) => b.textContent);
  });
  expect(outside).toEqual([]);
});
