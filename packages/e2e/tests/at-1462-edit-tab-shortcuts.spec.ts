import { expect, test } from "../fixtures/opfs.js";
import { flushPriorChords, focusEditor, pressChord } from "../fixtures/keyboard.js";
import { selectedTab } from "../fixtures/tabs.js";

/**
 * AT-1462: `Ctrl/Cmd+Shift+1` switches the edit pane back to the Editor tab
 * through a real keydown. The command is `whenTextInputFocused: "allow"`, so
 * it fires while a text input holds focus (here the project rename field;
 * a `<select>` would not count as one); that is the half the unit tests can
 * only approximate with a jsdom `<input>`.
 *
 * The Chat tab and its `Ctrl/Cmd+Shift+2` were removed (#3978). The edit pane
 * offers Editor and Settings only, the old chord does nothing, and Settings
 * has no API key field.
 */

const SHOP_KRS = `system Shop {
  service Storefront
}
`;

test.describe("AT-1462 edit tab shortcuts", () => {
  test.beforeEach(async ({ page, opfs }) => {
    await opfs.seed({
      projects: [{ id: "demo", name: "Demo", files: { "index.krs": SHOP_KRS } }],
      lastProjectId: "demo",
    });
    await opfs.gotoApp();
    await expect(page.locator(".preview-container svg [data-node-id]").first()).toBeVisible();
  });

  test("Ctrl/Cmd+Shift+1 returns to the Editor while a text input holds focus", async ({
    page,
  }) => {
    await page.getByRole("tab", { name: "Settings" }).click();
    await expect(selectedTab(page, "Settings")).toBeVisible();

    // A real text input, so a `"skip"` policy would swallow the chord.
    await page.getByRole("button", { name: "✎ Rename" }).click();
    const projectName = page.getByPlaceholder("Project name");
    await projectName.focus();
    await expect(projectName).toBeFocused();
    await pressChord(page, "Shift+1");
    await expect(selectedTab(page, "Editor")).toBeVisible();
    await expect(page.locator(".monaco-editor")).toBeVisible();

    // The active tab's own shortcut is a no-op.
    await pressChord(page, "Shift+1");
    await expect(selectedTab(page, "Editor")).toBeVisible();
  });

  test("the edit pane offers only Editor and Settings, and Ctrl/Cmd+Shift+2 does nothing", async ({
    page,
  }) => {
    await expect(page.locator(".edit-tab-bar").getByRole("tab")).toHaveText([/Editor/, /Settings/]);

    await focusEditor(page);
    await pressChord(page, "Shift+2");
    await flushPriorChords(page);
    await expect(selectedTab(page, "Editor")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Chat" })).toHaveCount(0);
  });

  test("the palette's Show Editor switches tabs, and it offers no Show Chat", async ({ page }) => {
    await page.getByRole("tab", { name: "Settings" }).click();
    await expect(selectedTab(page, "Settings")).toBeVisible();

    await pressChord(page, "Shift+P");
    const search = page.getByRole("combobox", { name: "Search commands" });
    await search.fill("Show Chat");
    await expect(page.getByRole("listbox", { name: "Commands" }).getByRole("option")).toHaveCount(
      0,
    );

    await search.fill("Show Editor");
    await page.keyboard.press("Enter");
    await expect(selectedTab(page, "Editor")).toBeVisible();
  });

  test("Settings has no API key field", async ({ page }) => {
    await page.getByRole("tab", { name: "Settings" }).click();
    await expect(selectedTab(page, "Settings")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Language" })).toBeVisible();

    await expect(page.getByText(/API key/i)).toHaveCount(0);
    await expect(page.locator('.settings-pane input[type="password"]')).toHaveCount(0);
  });

  test("clicking the edit tabs still switches them", async ({ page }) => {
    await page.getByRole("tab", { name: "Settings" }).click();
    await expect(selectedTab(page, "Settings")).toBeVisible();
    await page.getByRole("tab", { name: "Editor" }).click();
    await expect(selectedTab(page, "Editor")).toBeVisible();
  });
});
