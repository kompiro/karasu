import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { replaceEditorContent } from "../fixtures/editor.js";
import { treeContextMenuAction, treeItem } from "../fixtures/file-tree.js";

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

  // Opened again, it adds no entry to go back through.
  const entries = await page.evaluate(() => history.length);
  await treeItem(page, "teams.krs").click();
  // Past the debounced compile, which settles the tab.
  await page.waitForTimeout(800);
  await expectShown(page, "Org", "Platform");
  expect(await page.evaluate(() => history.length)).toBe(entries);
});

test("Forward to a file left before its tab was chosen lands on that tab (AT-D)", async ({
  page,
  opfs,
}) => {
  await opfs.seed({ projects: [{ id: "p", name: "P", files: FILES }], lastProjectId: "p" });
  await opfs.gotoApp("/");
  await expectShown(page, "System", "Orders");
  await treeItem(page, "teams.krs").click();
  await expect(treeItem(page, "teams.krs")).toHaveClass(/file-tree-item-selected/);
  await page.goBack();
  await expect(treeItem(page, "index.krs")).toHaveClass(/file-tree-item-selected/);
  await expectShown(page, "System", "Orders");

  await page.goForward();
  await expect(treeItem(page, "teams.krs")).toHaveClass(/file-tree-item-selected/);
  await page.waitForTimeout(800);
  await expectShown(page, "Org", "Platform");
  await page.goBack();
  await expectShown(page, "System", "Orders");
});

test("the System tab chosen after Back stays (AT-B)", async ({ page, opfs }) => {
  await opfs.seed({ projects: [{ id: "p", name: "P", files: FILES }], lastProjectId: "p" });
  await opfs.gotoApp("/");
  await expectShown(page, "System", "Orders");
  // The diagram stays on teams.krs, so Back has its index at once.
  for (const file of ["teams.krs", "look.krs.style", "teams.krs"]) {
    await treeItem(page, file).click();
    await expect(treeItem(page, file)).toHaveClass(/file-tree-item-selected/);
    // Past the debounced compile, which settles the tab.
    await page.waitForTimeout(800);
    await expectShown(page, "Org", "Platform");
  }
  await page.goBack();
  await expect(treeItem(page, "look.krs.style")).toHaveClass(/file-tree-item-selected/);
  await page.waitForTimeout(800);
  await expectShown(page, "Org", "Platform");

  await page.getByRole("tab", { name: "System" }).click();
  await page.waitForTimeout(800);
  await expect(page.getByRole("tab", { name: "System" })).toHaveAttribute("aria-selected", "true");
});

test("a file made again under a deleted name opens on its own tab (AT-E)", async ({
  page,
  opfs,
}) => {
  const project = (files: Record<string, string>) => ({
    projects: [{ id: "p", name: "P", files }],
    lastProjectId: "p",
  });
  await opfs.seed(project({ "index.krs": FILES["teams.krs"] }));
  await opfs.gotoApp("/");
  await expectShown(page, "Org", "Platform");
  page.once("dialog", (dialog) => void dialog.accept());
  await treeContextMenuAction(page, "index.krs", "Delete");
  await expect(treeItem(page, "index.krs")).toHaveCount(0);
  await page.getByRole("button", { name: "+File" }).click();
  const input = page.getByRole("textbox", { name: "Name", exact: true });
  await input.fill("index");
  await input.press("Enter");
  await expect(treeItem(page, "index.krs")).toHaveClass(/file-tree-item-selected/);
  await replaceEditorContent(page, FILES["index.krs"]);
  await expectShown(page, "System", "Orders");
});
