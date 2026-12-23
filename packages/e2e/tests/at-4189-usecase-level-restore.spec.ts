import type { Page } from "@playwright/test";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";
import { drillInto } from "../fixtures/drill.js";

/**
 * AT-4189: a usecase level survives a reload and opens from its URL in another
 * tab.
 *
 * Drilling into a usecase writes `#krs-system-PlaceOrder`. The hash restores
 * the drill by its leaf id, and `nodePathIndex` covers only service / domain /
 * client, so the usecase used to fall back to the system root. It now resolves
 * through the path the static bundle opens the same anchor at.
 */

const KRS = `system Shop {
  database OrderDB {
    table Orders {}
  }
  service OrderService {
    domain Ordering {
      usecase PlaceOrder {
        resource OrderDB.Orders
      }
    }
  }
}
`;

async function seedAndDrill(page: Page, opfs: OpfsFixture) {
  await opfs.seed({
    projects: [{ id: "p", name: "P", files: { "index.krs": KRS } }],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/");
  await drillInto(page, ["OrderService", "Ordering", "PlaceOrder"], { expectBreadcrumb: true });
  await expect
    .poll(() => page.evaluate(() => location.hash.split("?")[0]))
    .toBe("#krs-system-PlaceOrder");
}

async function expectUsecaseLevel(page: Page) {
  await expect(page.locator(".breadcrumb-current")).toHaveText("PlaceOrder");
  await expect(page.locator(".breadcrumb-link")).toHaveText(["Shop", "OrderService", "Ordering"]);
  await expect(page.locator('.preview-column svg [data-node-id="OrderDB.Orders"]')).toHaveCount(1);
}

test.describe("AT-4189 usecase level restore", () => {
  test("reloading a usecase level reopens it", async ({ page, opfs }) => {
    await seedAndDrill(page, opfs);

    await page.reload();

    await expectUsecaseLevel(page);
    await expect
      .poll(() => page.evaluate(() => location.hash.split("?")[0]))
      .toBe("#krs-system-PlaceOrder");
  });

  test("the usecase level's URL opens it in another tab", async ({ page, opfs }) => {
    await seedAndDrill(page, opfs);
    const url = page.url();

    const other = await page.context().newPage();
    await other.goto(url);

    await expectUsecaseLevel(other);
  });
});
