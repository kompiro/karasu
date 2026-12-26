import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-3083: the detail panel of a node is opened, read and closed from the
 * keyboard alone. No case here uses the pointer.
 */

const FILES = {
  "index.krs": `system Shop {
  service Api {
    label "Shop API"
    description "Sells."
  }
}
system Admin {
  service Api {
    label "Admin API"
    description "Runs the back office."
    link "https://example.com/runbook" "Runbook"
    domain Audit {
      label "Audit log"
      description "Keeps every change."
    }
  }
}
`,
};

const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const row = (page: Page, name: RegExp) => page.locator(".outline-item", { hasText: name });
const panel = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

test.beforeEach(async ({ page, opfs }) => {
  await opfs.seed({
    projects: [{ id: "p", name: "P", files: FILES }],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/");
  await expect(card(page, "Admin.Api")).toBeVisible();
  await page.getByRole("button", { name: "Show outline" }).focus();
  await page.keyboard.press("Enter");
});

test("Shift+Enter opens the panel, Tab reaches what is in it, Escape returns (AT-A)", async ({
  page,
}) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Admin API")).toBeFocused();
  await expect(panel(page, "Admin API")).toContainText("Runs the back office.");

  await page.keyboard.press("Tab");
  await expect(panel(page, "Admin API").getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(panel(page, "Admin API").getByRole("link", { name: /Runbook/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    panel(page, "Admin API").getByRole("button", { name: /Jump to editor/ }),
  ).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(panel(page, "Admin API")).toHaveCount(0);
  await expect(row(page, /Admin API$/)).toBeFocused();
});

test("a node below the level on screen brings its level with it (AT-B)", async ({ page }) => {
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Audit log")).toBeFocused();
  await expect(panel(page, "Audit log")).toContainText("Keeps every change.");
  await expect(card(page, "Admin.Api.Audit")).toHaveClass(/karasu-highlighted/);
  await page.keyboard.press("Escape");
  await expect(row(page, /Audit log$/)).toBeFocused();
});

// Command `view.showDetails`.
test("the palette opens the panel of the highlighted node (AT-C)", async ({ page }) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByRole("combobox", { name: "Search commands" }).fill("Show Details of Highlighted");
  await page.keyboard.press("Enter");
  await expect(panel(page, "Admin API")).toBeVisible();
  // The palette hands its own focus back a moment after it closes.
  await page.waitForTimeout(300);
  await expect(panel(page, "Admin API")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row(page, /Admin API$/)).toBeFocused();
});
