import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-3082: from the keyboard alone, a node at any depth is reached and its
 * level shown, from the Outline and from the command palette. No case here
 * uses the pointer, except the one about the pointer.
 */

const FILES = {
  "index.krs": `system Shop {
  service Api {
    domain Orders {
      usecase Place {}
      usecase Pay {
        resource Ledger {}
      }
    }
  }
  database Store {
    table Rows {}
  }
}
system Admin {
  service Api {
    domain Audit {
      usecase Review {}
    }
  }
}
`,
};

const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const row = (page: Page, name: RegExp) => page.locator(".outline-item", { hasText: name });
const breadcrumb = (page: Page) => page.locator(".breadcrumb-current");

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

test("Enter on an Outline entry opens its level, at any depth (AT-A)", async ({ page }) => {
  await row(page, /Audit$/).focus();
  await page.keyboard.press("Enter");
  await expect(breadcrumb(page)).toHaveText("Audit");
  await expect(card(page, "Admin.Api.Audit.Review")).toBeVisible();

  // A usecase has no level of its own: its domain's opens, with it highlighted.
  await row(page, /Place$/).focus();
  await page.keyboard.press("Enter");
  await expect(breadcrumb(page)).toHaveText("Orders");
  await expect(card(page, "Shop.Api.Orders.Place")).toHaveClass(/karasu-highlighted/);
  await expect(row(page, /Place$/)).toBeFocused();
});

test("what is in a usecase or a database is reached too (AT-A)", async ({ page }) => {
  await row(page, /Ledger$/).focus();
  await page.keyboard.press("Enter");
  await expect(breadcrumb(page)).toHaveText("Pay");
  await expect(page.locator(".preview-column svg .karasu-highlighted")).toHaveAttribute(
    "data-node-id",
    "Ledger",
  );
  await row(page, /Store$/).focus();
  await page.keyboard.press("Enter");
  await expect(card(page, "Shop.Store.Rows")).toBeVisible();
});

test("Space highlights and stays on the level (AT-B)", async ({ page }) => {
  await row(page, /Api$/).nth(1).focus();
  await page.keyboard.press("Space");
  await expect(card(page, "Admin.Api")).toHaveClass(/karasu-highlighted/);
  await expect(card(page, "Shop.Api")).toBeVisible();
});

// Command `view.drillIntoHighlighted`.
test("the palette opens the level of the highlighted node (AT-C)", async ({ page }) => {
  await row(page, /Api$/).nth(1).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  await page.getByRole("combobox", { name: "Search commands" }).fill("Drill Into Highlighted");
  await page.keyboard.press("Enter");
  await expect(card(page, "Admin.Api.Audit")).toBeVisible();
});

test("a click highlights and a double click opens the level, as before (AT-D)", async ({
  page,
}) => {
  await row(page, /Api$/).nth(1).click();
  await expect(card(page, "Admin.Api")).toHaveClass(/karasu-highlighted/);
  await expect(card(page, "Shop.Api")).toBeVisible();
  await row(page, /Api$/).nth(1).dblclick();
  await expect(card(page, "Admin.Api.Audit")).toBeVisible();
});
