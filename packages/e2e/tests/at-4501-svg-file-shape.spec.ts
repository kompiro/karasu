import type { Page } from "@playwright/test";
import { hostileSvgs } from "../../core/src/testing/hostile-svgs.js";
import { clickAndDownload, readDownloadText } from "../fixtures/download.js";
import { rightClickEdge } from "../fixtures/edges.js";
import { openDiagnostics, replaceEditorContent } from "../fixtures/editor.js";
import { treeContextMenuAction, treeItem } from "../fixtures/file-tree.js";
import { expect, test } from "../fixtures/opfs.js";
import { shownPicture, openAsPage } from "../fixtures/svg-page.js";
import { leaveApp, openShareDialog, openSharedUrl, readPrivateUrl } from "../fixtures/share.js";
import { setDisplayMode } from "../fixtures/tabs.js";

/**
 * AT-4501 (`docs/acceptance/4501-svg-file-as-shape.md`): an SVG file of the project as the
 * shape of a node, in the app.
 */
const BEACON = "http://beacon.test";
const HOSTILE = hostileSvgs(BEACON);
const svgOf = (id: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect id="${id}" width="24" height="24" fill="#00f"/></svg>`;

const seedOf = (files: Record<string, string>) => ({
  projects: [{ id: "demo", name: "Demo", files }],
  lastProjectId: "demo",
});
const SHOP = {
  "index.krs": `@import "theme/main.krs.style"

system Shop {
  service Payment { label "Payment" }
  service Orders { label "Orders" }
  Orders -> Payment "charges"
}
`,
  "theme/main.krs.style": '#Payment { shape: url("../icons/pay.svg"); }\n',
  "icons/pay.svg": svgOf("first"),
};

const cardOf = (page: Page, node: string) =>
  page.locator(`.preview-container svg [data-node-id="${node}"] use`);

async function openAllViews(page: Page): Promise<Page> {
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Export options" }).click();
  await page.getByRole("menuitem", { name: "Open all views in new window" }).click();
  const opened = await popup;
  await opened.waitForLoadState();
  return opened;
}

test("the same file shows in the preview, in icon mode, in the exports and behind a shared link (AT-A, AT-B, AT-C, AT-F)", async ({
  page,
  opfs,
}) => {
  await opfs.seed(seedOf(SHOP));
  await opfs.gotoApp();
  await expect.poll(() => shownPicture(cardOf(page, "Payment"))).toMatch(/first/);
  await expect(cardOf(page, "Orders")).toHaveCount(0);
  const href = await shownPicture(cardOf(page, "Payment"));

  const exported = await readDownloadText(
    await clickAndDownload(page.getByRole("button", { name: "Export SVG", exact: true })),
  );
  expect(exported).toContain(href);

  await page.getByRole("button", { name: "Export options" }).click();
  const drillDown = await readDownloadText(
    await clickAndDownload(page.getByRole("menuitem", { name: "Export Drill-down SVG" })),
  );
  expect(drillDown).toContain(href);

  const popup = await openAllViews(page);
  expect(await shownPicture(popup.locator("use").first())).toBe(href);
  await expect(popup.locator("use").first()).toBeVisible();
  await popup.close();

  // The cards of icon mode have another height. Until they are drawn, the old drawing is there.
  const height = () =>
    page
      .locator('.preview-container svg [data-node-id="Payment"] rect')
      .first()
      .getAttribute("height");
  const inShapeMode = await height();
  await setDisplayMode(page, "icon");
  await expect.poll(height).not.toBe(inShapeMode);
  await expect.poll(() => shownPicture(cardOf(page, "Payment"))).toBe(href);

  const url = await readPrivateUrl(await openShareDialog(page));
  await leaveApp(page);
  await openSharedUrl(page, opfs, url);
  await expect.poll(() => shownPicture(cardOf(page, "Payment"))).toBe(href);
});

test("adding, editing and deleting the file redraws the node (AT-D, AT-E)", async ({
  page,
  opfs,
}) => {
  const { "icons/pay.svg": _, ...withoutFile } = SHOP;
  await opfs.seed(seedOf({ ...withoutFile, "icons/other.svg": svgOf("other") }));
  await opfs.gotoApp();
  const payment = page.locator('.preview-container [data-node-id="Payment"]');
  await expect(payment).toBeVisible();
  await expect(cardOf(page, "Payment")).toHaveCount(0);
  await expect(await openDiagnostics(page)).toContainText("SVG file not found");

  await treeItem(page, "icons").click();
  await treeContextMenuAction(page, "other.svg", "Rename");
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  await name.fill("pay.svg");
  await name.press("Enter");
  await expect.poll(() => shownPicture(cardOf(page, "Payment"))).toMatch(/other/);
  await expect(page.locator(".diagnostics-panel")).not.toContainText("SVG file not found");

  await treeItem(page, "pay.svg").click();
  // Until the editor shows the file, what is typed goes into the one before it.
  await expect(page.locator(".monaco-editor .view-lines").first()).toContainText("other");
  await replaceEditorContent(page, svgOf("edited"));
  await expect.poll(() => shownPicture(cardOf(page, "Payment"))).toMatch(/edited/);

  await replaceEditorContent(page, "not a picture");
  await expect(cardOf(page, "Payment")).toHaveCount(0);
  await expect(payment).toBeVisible();
  await expect(page.locator(".diagnostics-panel")).toContainText("its root element is not");

  await replaceEditorContent(page, svgOf("again"));
  await expect.poll(() => shownPicture(cardOf(page, "Payment"))).toMatch(/again/);
  await treeItem(page, "index.krs").click();
  page.on("dialog", (dialog) => dialog.accept());
  await treeContextMenuAction(page, "pay.svg", "Delete");
  await expect(cardOf(page, "Payment")).toHaveCount(0);
  await expect(payment).toBeVisible();
  await expect(page.locator(".diagnostics-panel")).toContainText("SVG file not found");
});

test("nothing that writes .krs is offered while an SVG file is open (AT-L)", async ({
  page,
  opfs,
}) => {
  await opfs.seed(seedOf(SHOP));
  await opfs.gotoApp();
  await expect(cardOf(page, "Payment")).toBeVisible();
  const format = page.getByRole("button", { name: "⌥ Format" });
  const menu = page.locator(".edge-context-menu");
  await expect(format).toBeVisible();
  await rightClickEdge(page, "Orders->Payment");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await treeItem(page, "icons").click();
  await treeItem(page, "pay.svg").click();
  await expect(format).toHaveCount(0);
  await expect(cardOf(page, "Payment")).toBeVisible();
  await rightClickEdge(page, "Orders->Payment");
  await page.waitForTimeout(300);
  await expect(menu).toHaveCount(0);
});

test.describe("an SVG that acts on the page it is in (AT-H)", () => {
  /** What reached the beacon, and whether a script marked a page. */
  async function watchFor(page: Page) {
    const requests: string[] = [];
    await page.context().route(`${BEACON}/**`, (route) => {
      requests.push(route.request().url());
      return route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": "*" },
        contentType: route.request().url().endsWith(".js") ? "text/javascript" : "text/css",
        body: route.request().url().endsWith(".js") ? "window.pwned=1" : "",
      });
    });
    return requests;
  }
  const isMarked = (page: Page) =>
    page.evaluate(() => (window as unknown as { pwned?: number }).pwned === 1);

  // Without this, the test below could pass because the files never do anything.
  for (const [name, svg] of Object.entries(HOSTILE)) {
    test(`${name} acts when it is opened as a page`, async ({ page }) => {
      const requests = await watchFor(page);
      await openAsPage(page, svg);
      if (name === "javascript-link") await page.locator("a").click();
      await expect.poll(async () => requests.length > 0 || (await isMarked(page))).toBe(true);
    });
  }

  test("does nothing in the preview, in all views, in all layers and behind a shared link", async ({
    page,
    opfs,
  }) => {
    const names = Object.keys(HOSTILE);
    const services = names.map((_, i) => `  service S${i} { label "Service ${i}" }`).join("\n");
    const rules = names.map((name, i) => `#S${i} { shape: url("./${name}.svg"); }`).join("\n");
    await opfs.seed(
      seedOf({
        "index.krs": `@import "main.krs.style"\n\nsystem Shop {\n${services}\n}\n`,
        "main.krs.style": rules,
        ...Object.fromEntries(names.map((name) => [`${name}.svg`, HOSTILE[name]])),
      }),
    );
    const requests = await watchFor(page);

    const isHarmless = async (shown: Page) => {
      await expect(shown.locator("use").first()).toBeVisible();
      expect(await shown.locator("use").count()).toBeGreaterThanOrEqual(names.length);
      await expect(shown.getByText("Service 0").first()).toBeVisible();
      await expect(shown.locator("foreignObject, animate, use script, use + script")).toHaveCount(
        0,
      );
      // A click where the link is, and time for an animation to begin.
      const link = names.indexOf("javascript-link");
      await shown.locator(`[data-node-id="S${link}"] use`).first().click({ force: true });
      await shown.waitForTimeout(300);
      expect(await isMarked(shown)).toBe(false);
      expect(requests).toEqual([]);
    };

    await opfs.gotoApp();
    await expect(cardOf(page, "S0")).toBeVisible();
    await isHarmless(page);
    const popup = await openAllViews(page);
    await isHarmless(popup);
    await popup.close();

    await page.getByRole("button", { name: "Toggle all layers" }).click();
    const layers = page.frameLocator('iframe[title="Full diagram view"]');
    await expect(layers.locator('[data-node-id="S0"] use').first()).toBeVisible();
    await expect(layers.getByText("Service 0").first()).toBeVisible();
    await expect(layers.locator("foreignObject, animate, use script, use + script")).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(requests).toEqual([]);
    await page.getByRole("button", { name: "Toggle all layers" }).click();

    const url = await readPrivateUrl(await openShareDialog(page));
    await leaveApp(page);
    await openSharedUrl(page, opfs, url);
    await expect(cardOf(page, "S0")).toBeVisible();
    await isHarmless(page);
  });
});
