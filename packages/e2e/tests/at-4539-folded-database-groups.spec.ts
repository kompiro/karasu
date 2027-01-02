import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";
import { drillInto, nodeLocator } from "../fixtures/drill.js";

/**
 * AT-4539 (docs/acceptance/4539-folded-database-groups.md): folded groups on a `database`
 * canvas share rows, a line lists what it stands for, and a folded card opens its group.
 */

const TABLES = {
  sales: ["orders", "order_items"],
  stock: ["products", "warehouses"],
  money: ["invoices", "payments"],
  people: ["customers", "addresses"],
};

const KRS = `system Shop {
  service App {}
  App -> Db
  database Db {
    ${Object.values(TABLES)
      .flat()
      .map((table) => `table ${table} {}`)
      .join("\n    ")}
    orders -> customers "placed by"
    orders -> addresses [inferred]
    order_items -> orders
    products -> customers
    invoices -> customers
    ${Object.entries(TABLES)
      .map(([id, tables]) => `boundary ${id} { ${tables.map((t) => `contains ${t}`).join(" ")} }`)
      .join("\n    ")}
  }
}
`;

const panel = (page: Page) => page.locator(".node-detail-panel");
const folded = (page: Page, name?: string) =>
  page.locator(".preview-zoom-layer .krs-group-stub").filter({ hasText: name });

test.beforeEach(async ({ page, opfs }) => {
  await bootProjectApp(page, opfs, KRS);
  await drillInto(page, ["Db"]);
  await expect(nodeLocator(page, "orders")).toBeVisible();
  await page.getByLabel("Group by").selectOption("boundary");
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(folded(page)).toHaveCount(4);
});

test("folded cards stand side by side (AC-1)", async ({ page }) => {
  const boxes = await Promise.all(
    ["sales", "stock", "money"].map((name) => folded(page, name).boundingBox()),
  );
  const tops = boxes.map((box) => Math.round(box!.y));
  expect(new Set(tops).size).toBeLessThan(tops.length);
});

test("a line lists its relations, from its label and from the line (AC-3)", async ({ page }) => {
  const line = page.locator(".preview-zoom-layer .krs-edge", { hasText: /^\s*2\s*$/ });
  for (const part of ["text", ".krs-edge__hitline >> nth=0"]) {
    await line.locator(part).click({ force: true });
    await expect(panel(page).getByRole("listitem")).toHaveText([
      'orders → customers"placed by"',
      "orders → addresses [inferred]",
    ]);
    await expect(page.locator(".focus-canvas")).toHaveCount(0);
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
  }
});

test("the keyboard reaches the label of a line, and lists its relations (AC-3)", async ({
  page,
}) => {
  const layer = page.locator(".preview-zoom-layer");
  await layer.locator('[role="button"][tabindex="0"]').first().focus();
  await page.keyboard.press("End");
  const label = layer.locator("[data-folded-relations]:focus");
  await expect(label).toHaveAttribute("aria-label", /^Relations from .+ to .+: \d+/);
  const name = await label.getAttribute("aria-label");
  await page.keyboard.press("Enter");
  await expect(panel(page)).toBeFocused();
  await expect(panel(page).getByRole("listitem").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(label).toHaveAttribute("aria-label", name!);
});

test("with every group folded, a card opens its group and Expand all opens the rest (AC-5)", async ({
  page,
}) => {
  await folded(page, "sales").click();
  await expect(folded(page)).toHaveCount(3);
  await expect(nodeLocator(page, "order_items")).toBeVisible();

  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(folded(page)).toHaveCount(4);
  await page.getByRole("button", { name: "Expand all" }).click();
  await expect(folded(page)).toHaveCount(0);
  for (const table of Object.values(TABLES).flat()) {
    await expect(nodeLocator(page, table)).toHaveCount(1);
  }
});
