import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";

/**
 * AT-4494 (docs/acceptance/4494-narrow-panel-beside-card.md): a detail panel left of its
 * card ends right beside it, whatever its width.
 */

const KRS = `system Shop {
  service Web { label "Web shop" description "Where people buy." }
  service Orders { label "Orders" description "Takes orders." }
  service Stock { label "Stock" description "Counts what is left." }
  Web -> Orders "places orders"
  Orders -> Stock "reserves"
}
`;
const LONG = "Counts what is left in every warehouse, and tells the shop when a shelf runs low. ";

const panel = (page: Page) => page.locator(".node-detail-panel");
const box = async (target: Locator) => (await target.boundingBox())!;

/** Opens the details of Stock, the neighbour on the right, over the canvas of Orders. */
async function openStock(page: Page) {
  await page.locator('.preview-container svg [data-node-path="Shop.Orders"]').hover();
  await page.locator(".node-focus-pill").click();
  await page.locator('.focus-canvas [data-focus-info="Stock"]').click();
  await expect(panel(page)).toContainText("Counts what is left");
}

/** The panel ends about 8 px left of `card`: the border of the pane takes one. */
async function expectBeside(page: Page, card: Locator) {
  const { x, width } = await box(panel(page));
  const gap = (await box(card)).x - (x + width);
  expect(gap).toBeGreaterThan(5);
  expect(gap).toBeLessThan(11);
}

for (const width of [1280, 800]) {
  test(`a narrow panel stands beside the card on the focus canvas, ${width} px (AC-1)`, async ({
    page,
    opfs,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    await bootProjectApp(page, opfs, KRS);
    await openStock(page);
    expect((await box(panel(page))).width).toBeLessThan(200);
    await expectBeside(page, page.locator('.focus-canvas [data-focus-node="Stock"]'));
  });
}

test("a narrow panel stands beside the card on the diagram (AC-1)", async ({ page, opfs }) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  await bootProjectApp(page, opfs, KRS);
  const card = page.locator('.preview-container svg [data-node-path="Shop.Stock"]');
  await card.locator("[data-info-button]").click();
  await expect(panel(page)).toContainText("Counts what is left");
  expect((await box(panel(page))).width).toBeLessThan(200);
  await expectBeside(page, card);
});

test("a wide panel stays in the pane, also when the pane gets narrower (AC-2)", async ({
  page,
  opfs,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await bootProjectApp(page, opfs, KRS.replace("Counts what is left.", LONG.repeat(4)));
  await openStock(page);
  expect((await box(panel(page))).width).toBeCloseTo(360, 0);
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
  for (const width of [900, 640]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(panel(page)).toBeVisible();
    await expect
      .poll(async () => {
        const pane = await box(page.locator(".preview-container"));
        const { x, width: w } = await box(panel(page));
        return x >= pane.x + 7.5 && x + w <= pane.x + pane.width - 7.5;
      })
      .toBe(true);
  }
});
