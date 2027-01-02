import type { Page } from "@playwright/test";
import { clickAndDownload, readDownloadText } from "../fixtures/download.js";
import { replaceEditorContent } from "../fixtures/editor.js";
import { treeItem } from "../fixtures/file-tree.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4564 (`docs/acceptance/4564-exports-from-project.md`): the whole-model SVGs are made
 * from the project that the preview shows, and not from the file that is open.
 */
const seed = {
  projects: [
    {
      id: "demo",
      name: "Demo",
      files: {
        "index.krs": `@import "theme.krs.style"
import "./orders.krs"

system Shop {
  service Payment { label "Payment card" }
}
`,
        "orders.krs": `system Shop {
  service Orders { label "Orders card" }
}
`,
        "theme.krs.style": "#Payment { background-color: #ff0000; }\n",
        "logo.svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>\n',
      },
    },
  ],
  lastProjectId: "demo",
};

async function exportAs(page: Page, item: string): Promise<string> {
  await page.getByRole("button", { name: "Export options" }).click();
  return readDownloadText(await clickAndDownload(page.getByRole("menuitem", { name: item })));
}

async function openAllViews(page: Page): Promise<string> {
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Export options" }).click();
  await page.getByRole("menuitem", { name: "Open all views in new window" }).click();
  const opened = await popup;
  await opened.waitForLoadState();
  const svg = await opened.evaluate(() => document.documentElement.outerHTML);
  await opened.close();
  return svg;
}

const allLayers = (page: Page) => page.frameLocator("iframe").locator("body");

async function open(page: Page, file: string, text: string): Promise<void> {
  await treeItem(page, file).click();
  await expect(page.locator(".monaco-editor .view-lines")).toContainText(text);
}

test("the exports show the project, also while a sheet or an SVG file is open (AT-A, AT-B)", async ({
  page,
  opfs,
}) => {
  await opfs.seed(seed);
  await opfs.gotoApp();
  await expect(page.locator('.preview-container [data-node-id="Orders"]').first()).toBeVisible();

  const exportsNow = async () => ({
    drillDown: await exportAs(page, "Export Drill-down SVG"),
    allDiagrams: await exportAs(page, "Export All Diagrams SVG"),
    allViews: await openAllViews(page),
  });
  const fromEntry = await exportsNow();
  for (const svg of Object.values(fromEntry)) {
    for (const part of ["Payment card", "Orders card", "#ff0000"]) expect(svg).toContain(part);
  }

  for (const [file, text] of [
    ["theme.krs.style", "#ff0000"],
    ["logo.svg", "viewBox"],
  ]) {
    await open(page, file, text);
    expect(await exportsNow(), file).toEqual(fromEntry);
    await page.getByRole("button", { name: "Toggle all layers" }).click();
    await expect(allLayers(page)).toContainText("Payment card");
    await expect(allLayers(page)).toContainText("Orders card");
    await page.getByRole("button", { name: "Toggle all layers" }).click();
  }

  // Another `.krs` becomes the model of the preview, and so of the exports.
  await open(page, "orders.krs", "Orders");
  await expect(page.locator('.preview-container [data-node-id="Payment"]')).toHaveCount(0);
  for (const svg of Object.values(await exportsNow())) {
    expect(svg).toContain("Orders card");
    expect(svg).not.toContain("Payment card");
  }
});

test("an edit of the open sheet reaches the all-layers panel and the export (AT-D)", async ({
  page,
  opfs,
}) => {
  await opfs.seed(seed);
  await opfs.gotoApp();
  await open(page, "theme.krs.style", "#ff0000");
  await page.getByRole("button", { name: "Toggle all layers" }).click();
  const panel = () => allLayers(page).innerHTML();
  await expect.poll(panel).toContain("#ff0000");
  await replaceEditorContent(page, "#Payment { background-color: #00ff00; }");
  await expect.poll(panel).toContain("#00ff00");
  expect(await exportAs(page, "Export Drill-down SVG")).toContain("#00ff00");
});
