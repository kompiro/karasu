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

/** The panel is about 8 px left or right of `card`: the border of the pane takes one. */
async function expectBeside(page: Page, card: Locator) {
  const { x, width } = await box(panel(page));
  const at = await box(card);
  const gap = Math.max(at.x - (x + width), x - (at.x + at.width));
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
  await page.setViewportSize({ width: 1500, height: 720 });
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

test("a panel right of its card shrinks with the pane, on the diagram too (AC-2)", async ({
  page,
  opfs,
}) => {
  await page.setViewportSize({ width: 2200, height: 720 });
  await bootProjectApp(page, opfs, KRS.replace("Counts what is left.", LONG.repeat(4)));
  const card = page.locator('.preview-container svg [data-node-path="Shop.Stock"]');
  await card.locator("[data-info-button]").click();
  const { x, width } = await box(panel(page));
  expect(width).toBeCloseTo(360, 0);
  expect(x).toBeGreaterThan((await box(card)).x);
  await expectBeside(page, card);

  await page.setViewportSize({ width: 1300, height: 720 });
  await expect
    .poll(async () => {
      const pane = await box(page.locator(".preview-container"));
      const now = await box(panel(page));
      return pane.x + pane.width - (now.x + now.width);
    })
    .toBeGreaterThan(7);
  expect((await box(panel(page))).width).toBeGreaterThan(195);
});

test("a wide panel gets narrower beside the card, and a table in it keeps its words (AC-2)", async ({
  page,
  opfs,
}) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  const table = `| Status | Owner | Meaning |\n|---|---|---|\n| Cancelled | Orders | ${LONG.repeat(2)} |`;
  const krs = KRS.replace('"Counts what is left."', `"""\n${LONG}\n\n${table}\n"""`);
  await bootProjectApp(page, opfs, krs);
  await openStock(page);
  const width = (await box(panel(page))).width;
  expect(width).toBeGreaterThan(195);
  expect(width).toBeLessThan(355);
  await expectBeside(page, page.locator('.focus-canvas [data-focus-node="Stock"]'));
  const lines = await panel(page)
    .getByRole("cell", { name: "Cancelled" })
    .evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set(Array.from(range.getClientRects(), (r) => r.top)).size;
    });
  expect(lines).toBe(1);
});

test("a long URL does not push the panel out of the pane (AC-2)", async ({ page, opfs }) => {
  const url = "https://runbook.example.com/InventoryReservationServiceOperationsHandbook";
  await page.setViewportSize({ width: 1000, height: 720 });
  const krs = KRS.replace("Counts what is left.", `See ${url}`).replace(
    '"reserves"',
    `"reserves" { link "${url}" }`,
  );
  await bootProjectApp(page, opfs, krs);

  const expectInside = async () => {
    await expect(panel(page)).toBeVisible();
    // None of the URL is cut off either.
    const link = await box(panel(page).getByRole("link"));
    const frame = await box(panel(page));
    expect(link.x + link.width).toBeLessThan(frame.x + frame.width);
    await expect(panel(page).locator(".node-detail-close")).toBeInViewport({ ratio: 1 });
    const pane = await box(page.locator(".preview-container"));
    const { x, width } = await box(panel(page));
    expect(x).toBeGreaterThan(pane.x + 7);
    expect(x + width).toBeLessThan(pane.x + pane.width - 7);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
  };
  await page
    .locator('.preview-container svg [data-node-path="Shop.Stock"] [data-info-button]')
    .click();
  await expectInside();

  await page.locator('.preview-container svg [data-node-path="Shop.Orders"]').hover();
  await page.locator(".node-focus-pill").click();
  await page
    .locator(".focus-canvas")
    .getByRole("button", { name: /Details of Orders →/ })
    .click();
  await expectInside();
});
