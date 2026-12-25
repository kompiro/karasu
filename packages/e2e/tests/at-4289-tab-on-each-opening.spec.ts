import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { treeItem } from "../fixtures/file-tree.js";

/**
 * AT-4289 (`docs/acceptance/4289-tab-on-each-opening.md`): the tab is chosen
 * from the opened file on every opening of it, by whichever click opened it.
 */
const FILES = {
  "index.krs": "system Shop { service Orders {} }\n",
  "teams.krs": "organization Acme { team Platform { member x {} } }\n",
  "prod.krs": 'deploy Production { oci "web" { realizes Storefront } }\n',
  "look.krs.style": "service { color: red; }\n",
};

async function expectShown(page: Page, view: string, text: string): Promise<void> {
  await expect(page.getByRole("tab", { name: view })).toHaveAttribute("aria-selected", "true");
  await expect(
    page.locator(".preview-column svg").getByText(text, { exact: true }).first(),
  ).toBeVisible();
}

test("each opening of a file lands on a tab with something to show (AT-A)", async ({
  page,
  opfs,
}) => {
  await opfs.seed({ projects: [{ id: "p", name: "P", files: FILES }], lastProjectId: "p" });
  await opfs.gotoApp("/");
  await expectShown(page, "System", "Orders");

  for (const [file, view, text] of [
    ["teams.krs", "Org", "Platform"],
    // The open file again.
    ["teams.krs", "Org", "Platform"],
    // The diagram stays on teams.krs.
    ["look.krs.style", "Org", "Platform"],
    ["index.krs", "System", "Orders"],
    ["teams.krs", "Org", "Platform"],
    ["prod.krs", "Deploy", "Storefront"],
    ["index.krs", "System", "Orders"],
    ["prod.krs", "Deploy", "Storefront"],
  ] as const) {
    await treeItem(page, file).click();
    await expect(treeItem(page, file)).toHaveClass(/file-tree-item-selected/);
    await expectShown(page, view, text);
  }
});

test("Back from a file the app chose the tab for leaves the file (AT-C)", async ({
  page,
  opfs,
}) => {
  await opfs.seed({ projects: [{ id: "p", name: "P", files: FILES }], lastProjectId: "p" });
  await opfs.gotoApp("/");
  await expectShown(page, "System", "Orders");
  await treeItem(page, "teams.krs").click();
  await expectShown(page, "Org", "Platform");

  await page.goBack();
  await expectShown(page, "System", "Orders");
  await page.goForward();
  await expectShown(page, "Org", "Platform");
});
