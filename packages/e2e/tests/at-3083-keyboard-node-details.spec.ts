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
  service Web { label "Web shop" }
}
system Admin {
  service Api {
    label "Admin API"
    description "Runs the back office."
    link "https://example.com/runbook" "Runbook"
    domain Audit {
      label "Audit log"
      description "Keeps every change."
      usecase Browse { label "Browse entries" }
      entity Entry {}
    }
  }
}
deploy "prod" { oci web { realizes Web } }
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
  await expect(row(page, /Audit log$/)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect(row(page, /Audit log$/)).toBeFocused();
});

test("a node asked for while its level is still opening is answered (AT-B)", async ({ page }) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Enter");
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Audit log")).toBeFocused();
});

test("the panel does not open over what the reader has gone on to do (AT-B)", async ({ page }) => {
  // The compile of the level waits on a timer, so the keys all come before it.
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 60_000);
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Enter");
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Tab");
  await page.clock.resume();
  await expect(card(page, "Admin.Api.Audit")).toHaveClass(/karasu-highlighted/);
  await expect(row(page, /Audit log$/)).toHaveAttribute("aria-current", "true");
  await expect(panel(page, "Audit log")).toHaveCount(0);
});

test("from the CRUD view the System view opens with the panel (AT-B)", async ({ page }) => {
  await page.getByRole("tab", { name: /CRUD/ }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page, "Admin.Api")).toHaveCount(0);
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Audit log")).toBeFocused();
});

test("the entity view left on for its domain does not stop it elsewhere (AT-B)", async ({
  page,
}) => {
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Toggle entity view" }).focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".preview-pane--entity")).toBeVisible();
  // The entity view covers the cards, so there the key highlights only.
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(row(page, /Admin API$/)).toHaveAttribute("aria-current", "true");
  await expect(panel(page, "Admin API")).toHaveCount(0);

  await row(page, /Shop API$/).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".preview-pane--entity")).toHaveCount(0);
  await expect(panel(page, "Admin API")).toHaveCount(0);
  // Nor on a level of that same domain, which it would cover again.
  await row(page, /Browse entries$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Browse entries")).toBeFocused();
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Admin API")).toBeFocused();
});

test("Escape goes on to the view's tab when Focus mode has hidden the Outline (AT-I)", async ({
  page,
}) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Admin API")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Shift+F");
  await expect(row(page, /Admin API$/)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(panel(page, "Admin API")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "System" })).toBeFocused();
});

test("the entity view stays on through a request for a level it does not cover (AT-B)", async ({
  page,
}) => {
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Toggle entity view" }).focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".preview-pane--entity")).toBeVisible();
  await row(page, /Shop API$/).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".preview-pane--entity")).toHaveCount(0);
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Admin API")).toBeFocused();
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".preview-pane--entity")).toBeVisible();
});

test("the Relations canvas gives focus back to what had it before the palette (AT-C)", async ({
  page,
}) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Space");
  const outline = page.getByRole("button", { name: "Hide outline" });
  await outline.focus();
  await command(page, "Show Relations");
  await expect(page.locator(".focus-canvas")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(outline).toBeFocused();
});

test("so does the Relations canvas (AT-I)", async ({ page }) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Space");
  await command(page, "Show Relations");
  await expect(page.locator(".focus-canvas")).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+F");
  await expect(row(page, /Admin API$/)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator(".focus-canvas")).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "System" })).toBeFocused();
});

test("nor the one left on before the CRUD view (AT-B)", async ({ page }) => {
  await row(page, /Audit log$/).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Toggle entity view" }).focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".preview-pane--entity")).toBeVisible();
  await page.getByRole("tab", { name: /CRUD/ }).focus();
  await page.keyboard.press("Enter");
  await row(page, /Browse entries$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(panel(page, "Browse entries")).toBeFocused();
});

test("the panel replaces the Relations canvas that covers it (AT-F)", async ({ page }) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByRole("combobox", { name: "Search commands" }).fill("Show Relations");
  await page.keyboard.press("Enter");
  await expect(page.locator(".focus-canvas")).toBeVisible();
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(page.locator(".focus-canvas")).toHaveCount(0);
  await expect(panel(page, "Admin API")).toBeFocused();
});

test("Escape returns to what had focus before the palette, without the Outline (AT-C)", async ({
  page,
}) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ControlOrMeta+Shift+E");
  await expect(page.locator(".outline-item")).toHaveCount(0);
  const files = page.getByRole("button", { name: "Hide files" });
  await files.focus();
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByRole("combobox", { name: "Search commands" }).fill("Show Details of Highlighted");
  await page.keyboard.press("Enter");
  await expect(panel(page, "Admin API")).toBeFocused();
  // Once more from inside the panel: the new one returns to the same place.
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByRole("combobox", { name: "Search commands" }).fill("Show Details of Highlighted");
  await page.keyboard.press("Enter");
  await expect(panel(page, "Admin API")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(files).toBeFocused();
});

/** Runs a palette command by the start of its name. */
async function command(page: Page, name: string) {
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByRole("combobox", { name: "Search commands" }).fill(name);
  await page.keyboard.press("Enter");
}

test("Escape goes on to the view's tab when the panel took the canvas it was asked from (AT-C)", async ({
  page,
}) => {
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ControlOrMeta+Shift+E");
  await expect(page.locator(".outline-item")).toHaveCount(0);
  const tab = page.getByRole("tab", { name: "System" });
  await tab.focus();
  await command(page, "Show Relations");
  await expect(page.locator(".focus-canvas")).toBeVisible();
  await command(page, "Show Details of Highlighted");
  await expect(panel(page, "Admin API")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tab).toBeFocused();
});

test("a move to the Deploy view from the panel keeps a place for focus (AT-A)", async ({
  page,
}) => {
  await row(page, /Web shop$/).focus();
  await page.keyboard.press("Shift+Enter");
  const deploy = panel(page, "Web shop").getByRole("button", { name: /Deploy/ });
  await deploy.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tab", { name: "Deploy" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".outline-item:focus, [role=tab]:focus")).toHaveCount(1);
});

// All layers covers the diagram, so nothing could answer; it must not open later.
test("a node asked for under Show All Layers opens nothing when it closes (AT-E)", async ({
  page,
}) => {
  const all = page.getByRole("button", { name: "Toggle all layers" });
  await all.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("iframe")).toBeVisible();
  await row(page, /Admin API$/).focus();
  await page.keyboard.press("Shift+Enter");
  await expect(row(page, /Admin API$/)).toHaveAttribute("aria-current", "true");
  await expect(panel(page, "Admin API")).toHaveCount(0);
  // Not a key or a press of the reader, which would end the request by itself.
  await all.evaluate((button: HTMLElement) => button.click());
  await expect(card(page, "Admin.Api")).toHaveClass(/karasu-highlighted/);
  await expect(panel(page, "Admin API")).toHaveCount(0);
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
