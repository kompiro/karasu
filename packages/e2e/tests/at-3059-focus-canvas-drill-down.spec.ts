import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootMemoryApp } from "../fixtures/boot.js";

/**
 * AT-3059 (docs/acceptance/edge-label-focus-canvas.md, AC-7): the button on a card
 * of the focus canvas opens the level inside it. Which cards have one is covered in
 * `FocusCanvas.test.tsx`; this spec has what needs a browser: a press on the
 * button's face outside its text, by mouse and by touch, and the level it leads to.
 */

const KRS = `system Shop {
  service Web { label "Web shop" domain Cart {} }
  service Orders { description "Takes orders" domain Ordering {} }
  Web -> Orders "places orders"
}
`;

const cards = (page: Page) => page.locator(".preview-container svg");
const drill = (page: Page) =>
  page.locator(".focus-canvas").getByRole("button", { name: "↓ Drill down: Web shop" });

/** Just inside the left end of the button, where it draws no text. */
async function atLeftEnd(button: Locator) {
  const box = (await button.boundingBox())!;
  const text = (await button.locator("text").boundingBox())!;
  const position = { x: 4, y: box.height / 2 };
  expect(box.x + position.x).toBeLessThan(text.x);
  return { position };
}

async function expectWebLevel(page: Page) {
  await expect(page.locator(".focus-canvas")).toHaveCount(0);
  await expect(page.locator(".breadcrumb-current")).toHaveText("Web shop");
  await expect(cards(page).locator('[data-node-path="Shop.Web.Cart"]')).toBeVisible();
}

test("the button on a neighbour opens its level, and Back returns without the canvas", async ({
  page,
  opfs,
}) => {
  await bootMemoryApp(page, opfs, KRS);
  await page.locator('.preview-container svg [data-node-path="Shop.Orders"]').hover();
  await page.locator(".node-focus-pill").click();
  await expect(page.locator(".focus-canvas__title")).toHaveText("Orders");

  await expect(drill(page)).toHaveCSS("cursor", "pointer");
  await drill(page).click(await atLeftEnd(drill(page)));
  await expectWebLevel(page);

  await page.goBack();
  await expect(cards(page).locator('[data-node-path="Shop.Orders"]')).toBeVisible();
  await expect(page.locator(".focus-canvas")).toHaveCount(0);
});

test.describe("by touch", () => {
  test.use({ hasTouch: true });

  test("a tap on the button opens the level", async ({ page, opfs }) => {
    await bootMemoryApp(page, opfs, KRS);
    await page.locator('.preview-container svg [data-info-button="Orders"]').tap();
    await page.locator(".node-detail-panel button", { hasText: "⇄ Relations" }).tap();
    await expect(page.locator(".focus-canvas__title")).toHaveText("Orders");
    await drill(page).tap(await atLeftEnd(drill(page)));
    await expectWebLevel(page);
  });
});

for (const [pinLocale, text] of [
  ["en", "↓ Drill down"],
  ["ja", "↓ 下の階層へ"],
] as const) {
  test(`the button's text is drawn inside it (${pinLocale})`, async ({ page, opfs }) => {
    await opfs.seed({
      projects: [{ id: "shop", name: "Shop", files: { "index.krs": KRS } }],
      lastProjectId: "shop",
      pinLocale,
    });
    await opfs.gotoApp();
    await page.locator('.preview-container svg [data-node-path="Shop.Orders"]').hover();
    await page.locator(".node-focus-pill").click();
    const button = page.locator('.focus-canvas [data-focus-drill="Orders"]');
    await expect(button.locator("text")).toHaveText(text);
    // The width is laid out from an estimate, so measure what the browser draws (TPL-4087).
    const { drawn, width } = await button.evaluate((g) => ({
      drawn: g.querySelector("text")!.getComputedTextLength(),
      width: Number(g.querySelector("rect")!.getAttribute("width")),
    }));
    expect(drawn).toBeGreaterThan(0);
    expect(drawn).toBeLessThanOrEqual(width - 10);
  });
}
