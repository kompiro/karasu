import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootMemoryApp } from "../fixtures/boot.js";

/**
 * AT-4366: a click on a ghost card opens the level its node is on. What each kind
 * of ghost opens is covered in `mount-viewer.test.tsx`; this spec has what needs a
 * browser: the breadcrumb, the URL, Back, the cursor and a drag.
 */

const KRS = `system Shop {
  service Orders {
    domain Ordering {
      usecase Place {}
      entity Order { -> Customers.Customer }
      -> Customers
      -> Leaf
    }
  }
  service CRM {
    domain Customers {
      usecase Register {}
      entity Customer {}
    }
    domain Leaf {}
  }
}
`;

const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const ghost = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-source-node-path="${path}"]`);

test.beforeEach(async ({ page, opfs }) => {
  await bootMemoryApp(page, opfs, KRS);
  await card(page, "Shop.Orders").click({ position: { x: 4, y: 4 } });
  await expect(ghost(page, "Shop.CRM.Customers")).toBeVisible();
});

for (const id of ["Customers", "Leaf"]) {
  test(`a click on the ghost of ${id} opens its service, and Back returns`, async ({ page }) => {
    const target = ghost(page, `Shop.CRM.${id}`);
    await expect(target).toHaveCSS("cursor", "pointer");
    await target.click();
    await expect(card(page, `Shop.CRM.${id}`)).toHaveClass(/karasu-highlighted/);
    await expect(page.locator(".breadcrumb-current")).toHaveText("CRM");
    await expect(page).toHaveURL(new RegExp(`#krs-system-CRM:${id}(\\?|$)`));
    await page.goBack();
    await expect(card(page, "Shop.Orders.Ordering")).toBeVisible();
    await expect(page.locator(".breadcrumb-current")).toHaveText("Orders");
  });
}

test("a drag that starts on a ghost pans and stays on the level", async ({ page }) => {
  const target = ghost(page, "Shop.CRM.Customers");
  const box = (await target.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 30, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await target.boundingBox())!.x).toBeGreaterThan(box.x + 30);
  await expect(card(page, "Shop.Orders.Ordering")).toBeVisible();
});

test("a ghost entity opens the entity view of its domain, and Back returns", async ({ page }) => {
  await card(page, "Shop.Orders.Ordering").click({ position: { x: 4, y: 4 } });
  await page.getByRole("button", { name: "Toggle entity view" }).click();
  await expect(page).toHaveURL(/#krs-entity-/);
  const target = ghost(page, "Shop.CRM.Customers.Customer");
  await expect(target).toHaveCSS("cursor", "pointer");
  await target.click();
  await expect(card(page, "Shop.CRM.Customers.Customer")).toHaveClass(/karasu-highlighted/);
  await expect(page).toHaveURL(/#krs-entity-.*Customers/);
  await expect(page.locator(".breadcrumb-current")).toHaveText("Customers");
  await page.goBack();
  await expect(card(page, "Shop.Orders.Ordering.Order")).toBeVisible();
});

test.describe("from touch", () => {
  test.use({ hasTouch: true });

  test("a tap on a ghost opens its service, not the edge that ends at it", async ({ page }) => {
    await ghost(page, "Shop.CRM.Leaf").tap();
    await expect(card(page, "Shop.CRM.Leaf")).toHaveClass(/karasu-highlighted/);
  });
});

test.describe("in a compare", () => {
  const shop = (user: string) => `system Shop { ${user} service Orders { domain Ordering {} } }\n`;

  test("the ghost of a user that a compare removed opens the level it was on", async ({
    page,
    opfs,
  }) => {
    const files = {
      "index.krs": shop(""),
      "before.krs": shop("user Buyer {} Buyer -> Orders"),
    };
    await opfs.seed({ projects: [{ id: "p", name: "P", files }], lastProjectId: "p" });
    await opfs.gotoApp();
    await page.locator(".file-tree-item", { hasText: "index.krs" }).first().click();
    await page.locator(".file-tree-item", { hasText: "before.krs" }).first().click({
      button: "right",
    });
    await page.getByRole("button", { name: "⇄ Compare with current" }).click();
    await expect(card(page, "Shop.Buyer")).toHaveAttribute("data-diff-state", "removed");
    await card(page, "Shop.Orders").click({ position: { x: 4, y: 4 } });
    await ghost(page, "Shop.Buyer").click();
    await expect(card(page, "Shop.Buyer")).toHaveClass(/karasu-highlighted/);
    await expect(card(page, "Shop.Buyer")).toHaveAttribute("data-diff-state", "removed");
  });
});
