import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";

/**
 * AT-3058 (docs/acceptance/3058-edge-details-from-focus-canvas.md): an edge's description
 * and links from the focus canvas, and the canvas from an edge's detail panel.
 */

const KRS = `system Shop {
  service Web { label "Web shop" }
  service Orders {
    label "Orders"
    domain Ordering { Ordering -> Counting "holds" }
    domain Refunds { Refunds -> Counting "returns" }
  }
  service Stock { label "Stock" domain Counting {} }
  Web -> Orders "places orders" {
    description "At least once, so an order can arrive twice."
    link "https://runbook.example.com/orders" "Runbook"
  }
  Orders -> Web "confirms"
}
`;

const title = (page: Page) => page.locator(".focus-canvas__title");
const panel = (page: Page) => page.locator(".node-detail-panel");
const PLACES = "Details of Web shop → Orders: places orders";
const info = (page: Page, name = PLACES) => page.getByRole("button", { name, exact: true });
const line = (page: Page) =>
  page.locator('.preview-zoom-layer .krs-edge[data-edge-from="Web"] .krs-edge__hitline');

async function openOrders(page: Page) {
  await page.locator('.preview-container svg [data-node-path="Shop.Orders"]').hover();
  await page.locator(".node-focus-pill").click();
  await expect(title(page)).toHaveText("Orders");
}

test.beforeEach(async ({ page, opfs }) => {
  await bootProjectApp(page, opfs, KRS);
});

test("an edge's panel opens the canvas of its two nodes (AC-1)", async ({ page }) => {
  await line(page).click({ force: true });
  await expect(panel(page)).toContainText("At least once");
  await panel(page).getByRole("button", { name: "⇄ Relations 2" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(title(page)).toHaveText("Web shop → Orders");
  await expect(page.locator(".focus-canvas__lane")).toHaveCount(2);
});

test("the button is in reach below a long breakdown, on the diagram too (AC-1)", async ({
  page,
  opfs,
}) => {
  const domains = Array.from({ length: 14 }, (_, i) => `D${i}`);
  await bootProjectApp(
    page,
    opfs,
    `system Shop {
  service Orders { ${domains.map((d) => `domain ${d} { ${d} -> Counting "holds" }`).join("\n")} }
  service Stock { domain Counting {} }
}
`,
  );
  await page.locator(".preview-zoom-layer [data-domain-edges] text").click();
  await expect(panel(page).getByRole("listitem")).toHaveCount(14);
  await panel(page).hover();
  await page.mouse.wheel(0, 2000);
  const button = panel(page).getByRole("button", { name: "⇄ Relations 1" });
  await expect(button).toBeInViewport({ ratio: 1 });
  await expect(panel(page).getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
  await button.click();
  await expect(title(page)).toHaveText("Orders → Stock");
});

test("the ⓘ of a line shows its description and links over the canvas (AC-2)", async ({ page }) => {
  await openOrders(page);
  await info(page).click();
  await expect(panel(page)).toContainText("At least once");
  await expect(panel(page).getByRole("link", { name: /Runbook/ })).toHaveAttribute(
    "href",
    "https://runbook.example.com/orders",
  );
  const inFront = await panel(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  });
  expect(inFront).toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(title(page)).toHaveText("Orders");

  // The rest of the line moves to the pair, as before; its ⓘ is there too.
  await page.locator('.focus-canvas__lane[data-focus-from="Web"] text').click();
  await expect(title(page)).toHaveText("Web shop → Orders");
  await info(page).click();
  await expect(panel(page)).toContainText("At least once");
  await expect(panel(page).getByRole("button", { name: /Relations/ })).toHaveCount(0);
});

test("the breakdown of an aggregated edge leads to its pair, and Back returns (AC-3)", async ({
  page,
}) => {
  await openOrders(page);
  await expect(page.locator('.focus-canvas__lane[data-focus-to="Stock"]')).toHaveText(
    "2 domain edges",
  );
  await info(page, "Details of Orders → Stock: 2 domain edges").click();
  await expect(panel(page).getByRole("listitem")).toHaveCount(2);
  await panel(page)
    .getByRole("button", { name: /Relations/ })
    .click();
  await expect(title(page)).toHaveText("Orders → Stock");
  await page.getByRole("button", { name: "← Back" }).click();
  await expect(title(page)).toHaveText("Orders");
});

test("the keyboard opens the details of a line and comes back to its ⓘ (AC-4)", async ({
  page,
}) => {
  await openOrders(page);
  await page.locator('.focus-canvas__lane[data-focus-from="Web"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(info(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(info(page)).toBeFocused();
});

test.describe("by touch", () => {
  test.use({ hasTouch: true });

  test("a tap on the ⓘ of a line opens its details (AC-2)", async ({ page }) => {
    await openOrders(page);
    // The corner of what takes a press, outside the drawn ring.
    const box = (await info(page).locator("rect").boundingBox())!;
    await page.touchscreen.tap(box.x + 3, box.y + 3);
    await expect(panel(page)).toContainText("At least once");
  });
});
