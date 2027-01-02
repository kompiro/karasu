import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";

/**
 * AT-4495 (docs/acceptance/4495-card-controls-named-and-pressable.md): the controls on a
 * card of the diagram have names, and the keyboard reaches and presses them.
 */

const KRS = `system Shop {
  service Orders {
    label "Orders"
    description "Takes orders."
    link "https://example.com/orders"
    domain Cart {}
  }
  service Stock { label "Stock" description "Counts what is left." }
  Orders -> Stock "reserves"
}
organization Org { team Core { label "Core team" owns Orders } }
deploy Prod { oci "orders" { realizes Orders } }
`;

const diagram = (page: Page) => page.locator(".preview-zoom-layer");
const control = (page: Page, name: string) =>
  diagram(page).getByRole("button", { name, exact: true });
const panel = (page: Page) => page.locator(".node-detail-panel");

test.beforeEach(async ({ page, opfs }) => {
  await bootProjectApp(page, opfs, KRS);
});

test("the arrow keys go through the named controls of a card, and mark where they are (AC-1)", async ({
  page,
}) => {
  const names = [
    "Links of Orders: 1",
    "Show Core team in the Org view",
    "Details of Orders",
    "Show Orders in the Deploy view",
  ];
  await control(page, names[0]).focus();
  for (const [i, name] of names.entries()) {
    if (i > 0) await page.keyboard.press("ArrowRight");
    await expect(control(page, name)).toBeFocused();
    if (i > 0) await expect(control(page, name)).toHaveCSS("outline-style", "solid");
  }
});

test("Enter on ⓘ opens the details, and Esc comes back to it (AC-2)", async ({ page }) => {
  await control(page, "Details of Orders").focus();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeFocused();
  await expect(panel(page)).toContainText("Takes orders.");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(control(page, "Details of Orders")).toBeFocused();
});

test("⊕ keeps the reader's place through the redraw (AC-2)", async ({ page }) => {
  await control(page, "Expand Orders").focus();
  await page.keyboard.press("Space");
  await expect(control(page, "Collapse Orders")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(control(page, "Expand Orders")).toBeFocused();
});

test("D goes to the Deploy view, and the reader goes on from the page (AC-2)", async ({ page }) => {
  await control(page, "Show Orders in the Deploy view").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Deploy" })).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});

test("Tab does not stop on what the focus canvas covers (AC-3)", async ({ page }) => {
  await page.locator('.preview-container svg [data-node-path="Shop.Orders"]').hover();
  await page.locator(".node-focus-pill").click();
  await expect(page.locator(".focus-canvas__panel")).toBeFocused();
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await page.evaluate(() => !document.activeElement?.closest(".preview-zoom-layer"))).toBe(
      true,
    );
  }
  await page.locator(".focus-canvas__panel").focus();
  await page.keyboard.press("Escape");
  await control(page, "Details of Stock").focus();
  await expect(control(page, "Details of Stock")).toBeFocused();
});
