import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";

/**
 * AT-4523 (docs/acceptance/4523-diagram-arrow-keys.md): the diagram is one Tab stop, the
 * arrow keys go through its buttons, and the one in focus can be seen.
 */

const names = Array.from({ length: 8 }, (_, i) => `S${i}`);
const KRS = `system Shop {
${names.map((n) => `  service ${n} { label "${n}" description "Does ${n}." domain D${n} {} }`).join("\n")}
${names
  .slice(1)
  .map((n, i) => `  ${names[i]} -> ${n} "asks"`)
  .join("\n")}
}
`;

const diagram = (page: Page) => page.locator(".preview-zoom-layer");
const control = (page: Page, name: string) =>
  diagram(page).getByRole("button", { name, exact: true });
const isInDiagram = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest(".preview-zoom-layer") !== null);

async function isInside(target: Locator, frame: Locator) {
  const a = (await target.boundingBox())!;
  const b = (await frame.boundingBox())!;
  return (
    a.x >= b.x - 0.5 &&
    a.y >= b.y - 0.5 &&
    a.x + a.width <= b.x + b.width + 0.5 &&
    a.y + a.height <= b.y + b.height + 0.5
  );
}

async function zoomIn(page: Page) {
  const pane = (await page.locator(".preview-container").boundingBox())!;
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  for (let i = 0; i < 14; i++) await page.mouse.wheel(0, -100);
  // All 14 steps are in: a button's place is read after this.
  await expect
    .poll(() =>
      diagram(page).evaluate((el) => Number(/scale\((.+)\)/.exec(el.style.transform)?.[1])),
    )
    .toBeCloseTo(1.1 ** 14, 3);
}

test.beforeEach(async ({ page, opfs }) => {
  await bootProjectApp(page, opfs, KRS);
});

test("one Tab goes past the diagram, and Shift+Tab comes back to the same button (AC-1)", async ({
  page,
}) => {
  await expect(diagram(page).locator('[role="button"]')).toHaveCount(16);
  await control(page, "Details of S3").focus();
  await page.keyboard.press("Tab");
  expect(await isInDiagram(page)).toBe(false);
  await page.keyboard.press("Shift+Tab");
  await expect(control(page, "Details of S3")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(await isInDiagram(page)).toBe(false);
});

test("the arrow keys reach every button, and bring it into a zoomed diagram (AC-2, AC-3)", async ({
  page,
}) => {
  const pane = page.locator(".preview-zoom-clip");
  await zoomIn(page);
  await control(page, "Details of S0").focus();
  const wasOutside: string[] = [];
  for (const n of names) {
    for (const name of [`Details of ${n}`, `Expand ${n}`]) {
      await expect(control(page, name)).toBeFocused();
      await expect.poll(() => isInside(control(page, name), pane)).toBe(true);
      await expect(control(page, name)).toHaveCSS("outline-style", "solid");
      if (name.startsWith("Details")) await page.keyboard.press("ArrowRight");
    }
    const next = names[names.indexOf(n) + 1];
    if (!next) break;
    if (!(await isInside(control(page, `Details of ${next}`), pane))) wasOutside.push(next);
    await page.keyboard.press("ArrowDown");
  }
  // The zoom did put some of them out of sight.
  expect(wasOutside.length).toBeGreaterThan(1);
});

test("⊕ pressed in a zoomed diagram leaves its ⊖ in sight (AC-3)", async ({ page }) => {
  await zoomIn(page);
  await control(page, "Expand S7").focus();
  await page.keyboard.press("Enter");
  await expect(control(page, "Collapse S7")).toBeFocused();
  await expect
    .poll(() => isInside(control(page, "Collapse S7"), page.locator(".preview-zoom-clip")))
    .toBe(true);
});

test("a click on a button does not move the diagram (AC-3)", async ({ page }) => {
  await zoomIn(page);
  const pane = (await page.locator(".preview-zoom-clip").boundingBox())!;
  await control(page, "Details of S4").focus();
  await control(page, "Details of S4").evaluate((el) => (el as SVGElement).blur());
  // Half of the button past the left edge of the pane.
  const box = (await control(page, "Details of S4").boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  // From the right end: a drag that leaves the pane stops there.
  const from = pane.x + pane.width - 10;
  await page.mouse.move(from, pane.y + 4);
  await page.mouse.down();
  await page.mouse.move(from + pane.x + 3 - centre.x, pane.y + 4, { steps: 4 });
  await page.mouse.up();
  expect(await isInside(control(page, "Details of S4"), page.locator(".preview-zoom-clip"))).toBe(
    false,
  );
  const before = await diagram(page).evaluate((el) => el.style.transform);
  await page.mouse.click(pane.x + 4, centre.y);
  await expect(page.locator(".node-detail-panel")).toContainText("Does S4.");
  expect(await diagram(page).evaluate((el) => el.style.transform)).toBe(before);
});

test("the focus canvas is one Tab stop too, and scrolls to the one in focus (AC-4)", async ({
  page,
}) => {
  await page.locator('.preview-container svg [data-node-path="Shop.S3"]').hover();
  await page.locator(".node-focus-pill").click();
  const body = page.locator(".focus-canvas__body");
  const all = await body.locator('[role="button"]').count();
  expect(all).toBeGreaterThan(4);
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "＋ Larger" }).click();
  await page.locator(".focus-canvas__close").focus();
  await page.keyboard.press("Tab");
  const focused = body.locator('[role="button"]:focus');
  const seen = new Set<string | null>();
  for (let row = 0; row < all; row++) {
    for (let nth = 0; nth < 3; nth++) {
      await expect(focused).toHaveCount(1);
      await expect(focused).toBeInViewport();
      seen.add(await focused.evaluate((el) => el.outerHTML));
      await page.keyboard.press("ArrowRight");
    }
    await page.keyboard.press("ArrowDown");
  }
  // Without the tabindex, which says where the stop is.
  expect(new Set([...seen].map((html) => html?.replace(/ tabindex="[^"]*"/, ""))).size).toBe(all);
  await page.keyboard.press("Tab");
  await expect(focused).toHaveCount(0);
});
