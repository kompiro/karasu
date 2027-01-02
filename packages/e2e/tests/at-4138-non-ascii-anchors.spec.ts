import type { Page } from "@playwright/test";
import { drillInto } from "../fixtures/drill.js";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";
import { bootSharer, openShareDialog, openSharedUrl, readPrivateUrl } from "../fixtures/share.js";

/**
 * AT-4138 (`docs/acceptance/4138-non-ascii-anchors.md`): two Japanese ids of one
 * length have their own links.
 *
 * The unit layer holds the grammar and the hook. What only a browser shows is
 * its own encoding: `location.hash` returns `編集` as `%E7%B7%A8%E9%9B%86`, and
 * CSS `:target` has to match `<g id="krs-system-編集">` against that.
 */

const KRS = `system Shop {
  service Web {
    domain "編集" { usecase Draft { resource DraftTable } }
    domain "公開" { usecase Publish { resource PostTable } }
  }
}
`;

const crumb = (page: Page) => page.locator(".breadcrumb-current");

const anchor = (page: Page) =>
  page.evaluate(() => decodeURIComponent(location.hash.split("?")[0] ?? ""));

async function openProject(opfs: OpfsFixture): Promise<void> {
  await opfs.seed({
    projects: [{ id: "shop", name: "Shop", files: { "index.krs": KRS } }],
    lastProjectId: "shop",
  });
  await opfs.gotoApp("/");
}

test.describe("AT-4138 links to non-ASCII ids", () => {
  test("a reload, Back and Forward keep the drilled domain (AT-E)", async ({ page, opfs }) => {
    await openProject(opfs);
    await drillInto(page, ["Web"], { expectBreadcrumb: true });
    const before = await page.evaluate(() => history.length);
    await drillInto(page, ["公開"], { expectBreadcrumb: true });
    await expect.poll(() => anchor(page)).toBe("#krs-system-公開");
    expect(await page.evaluate(() => history.length)).toBe(before + 1);

    await page.reload();
    await expect(crumb(page)).toHaveText("公開");
    await expect(page.locator('svg [data-node-id="Publish"]')).toBeVisible();
    expect(await page.evaluate(() => history.length)).toBe(before + 1);

    await page.goBack();
    await expect(crumb(page)).toHaveText("Web");
    await page.goForward();
    await expect(crumb(page)).toHaveText("公開");
  });

  test("a link shared while drilled in opens the same domain (AT-F)", async ({ page, opfs }) => {
    await bootSharer(page, opfs, KRS);
    await drillInto(page, ["Web", "公開"], { expectBreadcrumb: true });
    const dialog = await openShareDialog(page);
    await openSharedUrl(page, opfs, await readPrivateUrl(dialog));
    await expect(crumb(page)).toHaveText("公開");
    await expect(page.locator('svg [data-node-id="Publish"]')).toBeVisible();
  });

  test("each card of the static SVG opens its own level (AT-B)", async ({ page, opfs }) => {
    await openProject(opfs);
    await expect(page.locator('svg [data-node-id="Web"]')).toBeVisible();
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Export options" }).click();
    await page.getByRole("menuitem", { name: "Open all views in new window" }).click();
    const popup = await popupPromise;

    for (const [id, own, other] of [
      ["公開", "Publish", "Draft"],
      ["編集", "Draft", "Publish"],
    ] as const) {
      await popup.evaluate(() => {
        location.hash = "#krs-system-Web";
      });
      await popup.locator(`#krs-system-Web [data-node-id="${id}"]`).click();
      await expect(popup.locator(`[data-node-id="${own}"]`)).toBeVisible();
      await expect(popup.locator(`[data-node-id="${other}"]`)).toBeHidden();
    }
  });
});
