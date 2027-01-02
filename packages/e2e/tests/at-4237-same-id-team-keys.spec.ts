import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4237: two organizations each have a team `T`, and the app tells them apart
 * where it used to go by the id: the Outline, the jump to the definition, the
 * org tree, the frames of "Group by: Team" and the team chip.
 *
 * Every case acts on the second organization's team, which an id alone never
 * reaches.
 */

const KRS = `system S {
  service P {}
  service Q {}
}
organization A {
  team T {
    owns P
    member x {}
  }
}
organization B {
  team T {
    owns Q
    member y {}
  }
}
`;
const LINE_OF_B_T = "12";

const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const node = (page: Page, id: string) => page.locator(`.preview-column svg [data-node-id="${id}"]`);

test.beforeEach(async ({ page, opfs }) => {
  await opfs.seed({
    projects: [{ id: "p", name: "P", files: { "index.krs": KRS } }],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/");
  await expect(node(page, "Q")).toBeVisible();
});

test("an Outline row highlights its own organization's team", async ({ page }) => {
  await page.getByRole("tab", { name: "Org" }).click();
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await page.locator(".outline-item", { hasText: /T$/ }).nth(1).click();
  await expect(card(page, "B.T")).toHaveClass(/karasu-highlighted/);
  await expect(card(page, "A.T")).not.toHaveClass(/karasu-highlighted/);
});

test("Ctrl/Cmd+click on a card jumps to that team's definition", async ({ page }) => {
  await page.getByRole("tab", { name: "Org" }).click();
  await card(page, "B.T").click({ position: { x: 4, y: 4 }, modifiers: ["ControlOrMeta"] });
  await expect(page.locator(".monaco-editor .active-line-number")).toHaveText(LINE_OF_B_T);
});

test("a click in the org tree expands that team alone", async ({ page }) => {
  await page.getByRole("tab", { name: "Org" }).click();
  await page.getByRole("button", { name: "Tree View" }).click();
  await card(page, "B.T").click();
  await expect(card(page, "B.T.y")).toBeVisible();
  await expect(card(page, "A.T.x")).toHaveCount(0);
});

test("grouped by team, each team has its frame and folds alone", async ({ page }) => {
  await page.selectOption("#group-by-select", "team");
  const toggles = page.locator(".preview-container svg [data-collapse-group]");
  await expect(toggles).toHaveCount(2);

  await page.locator(`[data-collapse-group='["B","T"]']`).click();
  await expect(node(page, "Q")).toHaveCount(0);
  await expect(node(page, "P")).toBeVisible();
});

test("a service's team chip opens the org view on its own team", async ({ page }) => {
  // The label: with a one-letter id, the middle of the chip is the gap beside its icon.
  await page.locator('.preview-column svg [data-team-button][data-team-path="B.T"] text').click();
  await expect(card(page, "B.T")).toHaveClass(/karasu-highlighted/);
  await expect(card(page, "A.T")).not.toHaveClass(/karasu-highlighted/);
});
