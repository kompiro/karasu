import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/serve.js";

/**
 * AT-4533 in `karasu serve` (the `serve` project, `E2E_SERVE=1`), over
 * `fixtures/serve-project/entities/`: an entry that imports another service.
 */

const card = (page: Page, path: string) =>
  page.locator(`.preview-container svg [data-node-path="${path}"]`);

test("draws the entities of an imported file's domain (AT-G)", async ({ page, serveProject }) => {
  await serveProject.open("/entities/index");
  await card(page, "Shop.Crm").click({ position: { x: 4, y: 4 } });
  await card(page, "Shop.Crm.Customers").click({ position: { x: 4, y: 4 } });
  await expect(card(page, "Shop.Crm.Customers.Register")).toBeVisible();
  await page.getByRole("button", { name: "Toggle entity view" }).click();
  await expect(card(page, "Shop.Crm.Customers.Customer")).toBeVisible();
  await expect(
    page.locator('.preview-container svg [data-source-node-path="Shop.Web.Local.Cart"]'),
  ).toBeVisible();
});
