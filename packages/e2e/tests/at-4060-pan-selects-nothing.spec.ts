import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";
import { zoomLayer } from "../fixtures/preview-pane.js";

/**
 * AT-4060: a drag that starts on a card pans the diagram and selects nothing.
 *
 * The card's label used to be selected by the drag and kept the selection
 * background after it. The text beside the diagram (the node's detail panel,
 * the focus canvas) is still there to select and copy.
 */

const SHOP = `system Shop {
  service A { label "Alpha" }
  service B { label "Beta" }
  A -> B "calls"
}
`;

const selection = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getSelection()?.toString() ?? "");

test.describe("AT-4060 a pan selects nothing", () => {
  test("a drag from a card pans the diagram and selects no text (AT-A)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, SHOP);
    const layer = zoomLayer(page, ".preview-pane");
    const before = await layer.evaluate((el) => (el as HTMLElement).style.transform);
    const box = (await page
      .locator('.preview-container svg [data-node-id="A"]')
      .first()
      .boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y + 40, { steps: 10 });
    await page.mouse.up();

    // The drag was a pan, not a click that opened something.
    await expect
      .poll(() => layer.evaluate((el) => (el as HTMLElement).style.transform))
      .not.toBe(before);
    expect(await selection(page)).toBe("");
  });

  test("the detail panel's and the focus canvas's text stays selectable (AT-B)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, SHOP);
    const card = page.locator('.preview-container svg [data-node-id="A"]').first();

    await card.click();
    const title = page.locator(".node-detail-label");
    await expect(title).toHaveText("Alpha");
    await title.dblclick();
    expect(await selection(page)).toBe("Alpha");
    await page.locator(".node-detail-close").click();

    await card.hover();
    await page.locator(".node-focus-pill").click();
    // A click on a lane moves the focus, so the label is selected by a drag,
    // as AT-3031 does.
    const label = page.locator(".focus-canvas .focus-canvas__label tspan").first();
    await expect(label).toHaveText("calls");
    const t = (await label.boundingBox())!;
    await page.mouse.move(t.x + 1, t.y + t.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + t.width - 1, t.y + t.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(await selection(page)).toContain("call");
  });
});
