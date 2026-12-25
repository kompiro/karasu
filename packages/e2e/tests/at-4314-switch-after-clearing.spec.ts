import { expect, test } from "../fixtures/opfs.js";
import { bootMemoryApp } from "../fixtures/boot.js";
import { replaceEditorContent } from "../fixtures/editor.js";

/**
 * AT-0063 item 6 and AT-0064 item 7: a model with one kind of view opens on that view
 * even when the editor stood empty before it (#4314). An empty model and an
 * org-only one draw the same System view, so nothing drawn tells them apart.
 *
 * Only the Org row failed before #4314. The deploy model comes with warnings the
 * empty one lacks, which published it already; its row keeps that case working.
 */
for (const [view, krs, drawn] of [
  ["Org", "organization A { team Platform { member x {} } }\n", "Platform"],
  ["Deploy", 'deploy Production { oci "web" { realizes Storefront } }\n', "Storefront"],
] as const) {
  test(`a model with only the ${view} view opens on it after the editor was cleared`, async ({
    page,
    opfs,
  }) => {
    await bootMemoryApp(page, opfs, "system S { service P {} }\n");
    const shown = page.locator(".preview-column svg");
    await expect(shown.locator('[data-node-id="P"]')).toHaveCount(1);

    await page.getByRole("textbox", { name: "Editor content" }).focus();
    await page.keyboard.press("Control+A");
    await page.keyboard.press("Delete");
    // The empty model is compiled and shown before the paste.
    await expect(shown.getByText("No nodes to render")).toBeVisible();

    await replaceEditorContent(page, krs);
    await expect(page.getByRole("tab", { name: view })).toHaveAttribute("aria-selected", "true");
    await expect(shown.getByText(drawn, { exact: true })).toBeVisible();
  });
}
