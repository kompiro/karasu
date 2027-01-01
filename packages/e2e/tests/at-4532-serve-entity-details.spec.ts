import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/serve.js";

/**
 * AT-4532 in `karasu serve` (the `serve` project, `E2E_SERVE=1`), over
 * `fixtures/serve-project/entities/`: a table of an imported file, with its definition.
 */

const card = (page: Page, path: string) =>
  page.locator(`.preview-container svg [data-node-path="${path}"]`);

test("opens the panel of an entity and the document of its table (AT-H)", async ({
  page,
  serveProject,
}) => {
  await serveProject.open("/entities/index");
  await card(page, "Shop.Crm").click({ position: { x: 4, y: 4 } });
  await card(page, "Shop.Crm.Customers").click({ position: { x: 4, y: 4 } });
  await page.getByRole("button", { name: "Toggle entity view" }).click();
  const customer = card(page, "Shop.Crm.Customers.Customer");
  await customer.click();
  const panel = page.getByRole("region", { name: "Customer", exact: true });
  await expect(panel).toContainText("CrmDB.customers");
  await panel.getByRole("button", { name: "📖 Customers table" }).click();
  const pane = page.getByRole("complementary", { name: "Document" });
  await expect(pane.getByRole("heading", { name: "customers" })).toBeVisible();
  await expect(customer).toBeInViewport();
});
