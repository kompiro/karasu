import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-2935: two systems each have a service `Api`, in a file of its own, and the
 * Outline, the jump to the definition and an `owns` link reach the one they
 * name. Every case acts on `Admin.Api`: by the id alone all of them reached
 * `Shop.Api`. The click on a deploy container is AT-2818's.
 */

const FILES = {
  "index.krs": `import "./shop.krs"
import "./admin.krs"
organization Org {
  team Ops {
    owns Admin.Api
  }
}
`,
  "shop.krs": `system Shop {
  service Api {
    domain Orders {}
  }
}
`,
  "admin.krs": `system Admin {
  user Buyer { label "Buying desk" description "Places the orders" }
  service Api {
    domain Audit {}
    domain Buyer {}
  }
  Buyer -> Api
}
`,
};

const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const rows = (page: Page) => page.locator(".outline-item", { hasText: /Api$/ });
/** The card's lower left: the Relations pill is on its upper edge, left of its buttons. */
const EMPTY_CORNER = { x: 4, y: 56 };
const activeLine = (page: Page) => page.locator(".monaco-editor .active-line-number");

test.beforeEach(async ({ page, opfs }) => {
  await opfs.seed({
    projects: [{ id: "p", name: "P", files: FILES }],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/");
  await expect(card(page, "Admin.Api")).toBeVisible();
});

test("an Outline row highlights and marks its own node alone", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await rows(page).nth(1).click();
  await expect(card(page, "Admin.Api")).toHaveClass(/karasu-highlighted/);
  await expect(page.locator(".preview-column svg .karasu-highlighted")).toHaveCount(1);
  await expect(rows(page).nth(1)).toHaveAttribute("aria-current", "true");
  await expect(rows(page).nth(0)).not.toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/#krs-system-root:Api(\?|$)/);
});

test("a double click on an Outline row drills into its own node", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await rows(page).nth(1).dblclick();
  await expect(card(page, "Admin.Api.Audit")).toBeVisible();
  await expect(card(page, "Shop.Api.Orders")).toHaveCount(0);
});

test("Ctrl/Cmd+click opens the file and the line of the card's own node", async ({ page }) => {
  await card(page, "Admin.Api").click({
    position: EMPTY_CORNER,
    modifiers: ["ControlOrMeta"],
  });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Audit");
  await expect(activeLine(page)).toHaveText("3");
});

// The user shares its id with a domain of the opened service (#4345).
const buyer = (page: Page) =>
  page.locator('.preview-column svg [data-source-node-path="Admin.Buyer"]');

test("Ctrl/Cmd+click on the user outside an opened service opens its file", async ({ page }) => {
  await card(page, "Admin.Api").click({ position: EMPTY_CORNER });
  await expect(card(page, "Admin.Api.Buyer")).toBeVisible();
  await buyer(page).click({ modifiers: ["ControlOrMeta"] });
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Buyer");
  await expect(activeLine(page)).toHaveText("2");
});

test("the ⓘ of that user opens its details, whose jump opens its file", async ({ page }) => {
  await card(page, "Admin.Api").click({ position: EMPTY_CORNER });
  await buyer(page).locator("[data-info-button]").click();
  const panel = page.locator(".node-detail-panel");
  await expect(panel).toContainText("Buying desk");
  await panel.getByRole("button", { name: /Jump to editor/ }).click();
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("Buyer");
  await expect(activeLine(page)).toHaveText("2");
});

test("a qualified owns opens the node it names", async ({ page }) => {
  await page.getByRole("tab", { name: "Org" }).click();
  await page.locator('.preview-column svg [data-owned-service-button="Admin.Api"]').click();
  await expect(card(page, "Admin.Api.Audit")).toBeVisible();
});
