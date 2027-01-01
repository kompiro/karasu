import { readFile } from "node:fs/promises";
import type { Locator, Page } from "@playwright/test";
import { clickEdgeGroup } from "../fixtures/edges.js";
import { openDiagnostics } from "../fixtures/editor.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4532 (`docs/acceptance/4532-entity-detail-panel.md`): an entity has a detail panel,
 * which names its table, and opens the documents of both beside the diagram.
 */
const INDEX = `import "./db.krs"
system Shop {
  service Web {
    domain Sales {
      usecase Place { resource Order { operations create } }
      entity Order {
        label "Sales order"
        description "What a customer bought."
        table OrderDB.orders
        link "./notes/order.md" "Order notes"
        Order -> Line "has" { link "./notes/line.md" "Why lines" }
        Order -> Stock.Item "reserves"
      }
      entity Line { table OrderDB.lines  link "./notes/gone.md" "Lost" }
      entity Invoice { table OrderDB.invoices  link "./notes/invoice.md" }
      entity Coupon { table OrderDB.coupons }
    }
    domain Stock {
      usecase Count {}
      entity Item { table OrderDB.items }
    }
  }
}
`;
const DB = `system Shop {
  database OrderDB {
    table orders { label "Orders table"  link "./notes/orders-table.md" "orders definition" }
    table lines {}
    table invoices { link "./notes/invoice.md" "invoices definition" }
    table items { link "./notes/items-table.md" "items definition" }
  }
}
`;
const note = (title: string) => `# ${title}\n`;
const FILES = {
  "index.krs": INDEX,
  "db.krs": DB,
  "notes/order.md": note("Order notes"),
  "notes/line.md": note("Why lines"),
  "notes/invoice.md": note("Invoice"),
  "notes/orders-table.md": note("orders"),
  "notes/items-table.md": note("items"),
};

const SALES = "Shop.Web.Sales";
const card = (page: Page, path: string): Locator =>
  page.locator(`.preview-container svg [data-node-path="${path}"]`);
const body = { position: { x: 4, y: 4 } };
const entityPane = (page: Page) => page.locator(".preview-pane--entity");
const panel = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const documentOf = (page: Page, title: string) =>
  page
    .getByRole("complementary", { name: "Document" })
    .getByRole("heading", { name: title, exact: true });

async function openSales(page: Page) {
  await card(page, "Shop.Web").click(body);
  await card(page, SALES).click(body);
  await expect(card(page, `${SALES}.Place`)).toBeVisible();
}

async function openEntities(page: Page) {
  await openSales(page);
  await page.getByRole("button", { name: "Toggle entity view" }).click();
  await expect(entityPane(page)).toBeVisible();
}

test.beforeEach(async ({ page, opfs }) => {
  await opfs.seed({ projects: [{ id: "p", name: "P", files: FILES }], lastProjectId: "p" });
  await opfs.gotoApp("/");
  await expect(card(page, "Shop.Web")).toBeVisible();
});

test("the panel names the table and opens the document of it beside the diagram (AT-A)", async ({
  page,
}) => {
  await openEntities(page);
  const order = card(page, `${SALES}.Order`);
  await order.click();
  await expect(panel(page, "Sales order")).toContainText("What a customer bought.");
  await expect(panel(page, "Sales order")).toContainText("OrderDB.orders Orders table");
  await panel(page, "Sales order").getByRole("button", { name: "📖 orders definition" }).click();
  await expect(documentOf(page, "orders")).toBeVisible();
  await expect(order).toBeInViewport();
  await panel(page, "Sales order")
    .getByRole("button", { name: /Jump to editor/ })
    .click();
  await expect(
    page.locator(".monaco-editor .view-line", { hasText: "entity Order" }),
  ).toBeVisible();
});

test("the documents of an entity and of a relation open, and a missing one is named (AT-B)", async ({
  page,
}) => {
  await openEntities(page);
  // Two documents, its own and the table's: the panel lists them.
  await card(page, `${SALES}.Order`).locator("[data-document-button]").click();
  await panel(page, "Sales order").getByRole("button", { name: "📖 Order notes" }).click();
  await expect(documentOf(page, "Order notes")).toBeVisible();
  await panel(page, "Sales order").getByRole("button", { name: "Close" }).click();

  await clickEdgeGroup(entityPane(page).locator('[data-edge-from="Order"][data-edge-to="Line"]'));
  await page.getByRole("button", { name: "📖 Why lines" }).click();
  await expect(documentOf(page, "Why lines")).toBeVisible();
  await page.locator(".node-detail-panel").getByRole("button", { name: "Close" }).click();

  const line = card(page, `${SALES}.Line`);
  await expect(line.locator("[data-document-button]")).toHaveCount(0);
  await line.locator("[data-info-button]").click();
  await expect(panel(page, "Line")).toContainText("📖 Lost (./notes/gone.md)");
  await openDiagnostics(page);
  await expect(
    page.locator(".diagnostics-panel__item--warning", { hasText: "gone.md" }),
  ).toHaveCount(1);
});

test("a resource and an entity of one id open their own panels (AT-C)", async ({ page }) => {
  await openSales(page);
  await card(page, `${SALES}.Order`).click();
  const open = page.locator(".node-detail-panel");
  await expect(open).toBeVisible();
  await expect(open).not.toContainText("What a customer bought.");
  await page.getByRole("button", { name: "Toggle entity view" }).click();
  await expect(open).toHaveCount(0);
  await card(page, `${SALES}.Order`).click();
  await expect(open).toContainText("What a customer bought.");
});

test("a document that the entity and its table share opens at once (AT-D)", async ({ page }) => {
  await openEntities(page);
  await card(page, `${SALES}.Invoice`).locator("[data-document-button]").click();
  await expect(documentOf(page, "Invoice")).toBeVisible();
  await expect(page.locator(".node-detail-panel")).toHaveCount(0);
});

test("a ghost's card moves, and its 📖 does not (AT-F)", async ({ page }) => {
  await openEntities(page);
  const ghost = page.locator(
    '.preview-container svg [data-source-node-path="Shop.Web.Stock.Item"]',
  );
  await ghost.locator("[data-document-button]").click();
  await expect(documentOf(page, "items")).toBeVisible();
  await ghost.locator("[data-info-button]").click();
  await expect(panel(page, "Item")).toContainText("OrderDB.items");
  await expect(card(page, `${SALES}.Order`)).toBeVisible();
  await panel(page, "Item").getByRole("button", { name: "Close" }).click();
  await ghost.click(body);
  await expect(card(page, "Shop.Web.Stock.Item")).toBeVisible();
  await expect(entityPane(page)).toBeVisible();
});

test("the Outline opens the panel of an entity with the keyboard alone (AT-G)", async ({
  page,
}) => {
  await openSales(page);
  await page.getByRole("button", { name: "Show outline" }).focus();
  await page.keyboard.press("Enter");
  const row = page.locator(".outline-item", { hasText: /Sales order$/ });
  await row.focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Sales order")).toBeFocused();
  await expect(panel(page, "Sales order")).toContainText("What a customer bought.");
  await expect(entityPane(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel(page, "Sales order")).toHaveCount(0);
  await expect(row).toBeFocused();

  // A ghost on screen answers where it is, and the level stays.
  const item = page.locator(".outline-item", { hasText: /Item$/ });
  await item.focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Item")).toBeFocused();
  await expect(card(page, `${SALES}.Order`)).toBeVisible();
  await page.keyboard.press("Escape");

  // From the top of the model, where neither has a card.
  await page.locator(".outline-item", { hasText: /Shop$/ }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page, "Shop.Web")).toBeVisible();
  await row.focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Sales order")).toBeFocused();
  await expect(card(page, `${SALES}.Order`)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator(".outline-item", { hasText: /Shop$/ }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page, "Shop.Web")).toBeVisible();
  await item.focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Item")).toBeFocused();
  await expect(card(page, "Shop.Web.Stock.Item")).toBeVisible();
});

test("Export SVG leaves the buttons out (AT-I)", async ({ page }) => {
  await openEntities(page);
  await expect(entityPane(page).locator("[data-document-button]").first()).toBeVisible();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Export SVG/ }).click();
  const svg = await readFile(await (await downloading).path(), "utf-8");
  expect(svg).toContain('data-node-id="Order"');
  for (const button of ["data-info-button", "data-document-button", "data-link-button"]) {
    expect(svg).not.toContain(button);
  }
});
