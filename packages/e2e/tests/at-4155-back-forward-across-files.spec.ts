import { expect, test } from "../fixtures/opfs.js";
import { drillInto, nodeLocator } from "../fixtures/drill.js";
import { treeItem } from "../fixtures/file-tree.js";

/**
 * #4155: Back or Forward to a drilled view in another file opens that view.
 *
 * The unit layer drives the hook on the real reducer. What it cannot reach is
 * the app around it: the file read, the compile that fills the path index a
 * while after the file lands, and the browser's own history. Before #4155 the
 * other file's SELECT_FILE reset the view, the app opened it at its root, and
 * pushed that root as a new entry, so Forward had nothing left to go to.
 */

const INDEX = `system Shop {
  service Orders {
    domain Ordering {}
  }
}
`;

const OTHER = `system Billing {
  service Invoices {
    domain Invoicing {}
  }
}
`;

const file = (path: string) => `?file=${encodeURIComponent(path)}`;
const INDEX_PATH = file("/projects/shop/index.krs");
const OTHER_PATH = file("/projects/shop/other.krs");

test("Back and Forward across files open the view each entry names, and add no entry", async ({
  page,
  opfs,
}) => {
  await opfs.seed({
    projects: [{ id: "shop", name: "Shop", files: { "index.krs": INDEX, "other.krs": OTHER } }],
    lastProjectId: "shop",
  });
  await opfs.gotoApp("/");

  await drillInto(page, ["Orders"], { firstMatch: true });
  await expect(nodeLocator(page, "Ordering", { firstMatch: true })).toBeVisible();
  const drilled = `#krs-system-Orders${INDEX_PATH}`;
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(drilled);

  await treeItem(page, "other.krs").click();
  await expect(nodeLocator(page, "Invoices", { firstMatch: true })).toBeVisible();
  const other = `#krs-system-root${OTHER_PATH}`;
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(other);
  const length = await page.evaluate(() => history.length);

  await page.goBack();
  await expect(nodeLocator(page, "Ordering", { firstMatch: true })).toBeVisible();
  await expect(page.locator(".breadcrumb-current")).toHaveText("Orders");
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(drilled);

  // A push here would replace the Forward entry and keep the length, so it
  // is Forward reaching `other.krs` that shows nothing was pushed.
  await page.goForward();
  await expect(nodeLocator(page, "Invoices", { firstMatch: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(other);
  expect(await page.evaluate(() => history.length)).toBe(length);

  // Back again lands on the drill once more: nothing was dropped on the way.
  await page.goBack();
  await expect(page.locator(".breadcrumb-current")).toHaveText("Orders");
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(drilled);
});
