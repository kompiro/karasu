import { bootMemoryApp } from "../fixtures/boot.js";
import { replaceEditorContent } from "../fixtures/editor.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-3712: a diagnostic in the banner and in the warnings panel carries the ID
 * the CLI prints, linking to the catalog on the docs site.
 *
 * The component tests fence the markup and the locale; this spec reads both
 * surfaces from a real compile and checks that the link can be followed.
 */

const CATALOG = "https://kompiro.github.io/karasu/spec/diagnostics/";

const UNKNOWN_ENDPOINT = `system Shop {
  service Web {}
  Web -> Ghost
}
`;
const TOP_LEVEL_USER = `user Customer {}
`;

test.describe("AT-3712 Diagnostic IDs in the app", () => {
  test("the warnings panel links a warning's ID to the catalog in a new tab", async ({
    page,
    opfs,
    context,
  }) => {
    // Answer for the docs site, so following the link needs no network.
    await context.route(`${CATALOG}**`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>catalog</h1>" }),
    );
    await bootMemoryApp(page, opfs, UNKNOWN_ENDPOINT);

    const row = page.locator(".warning-panel .warning-item--warning", {
      hasText: 'unknown node "Ghost"',
    });
    const link = row.getByRole("link", { name: /^KRS041/ });
    await expect(link).toHaveText("KRS041");

    const opened = context.waitForEvent("page");
    await link.click();
    await expect(await opened).toHaveURL(CATALOG);
  });

  test("the diagnostic banner links an error's ID to the catalog", async ({ page, opfs }) => {
    await bootMemoryApp(page, opfs, UNKNOWN_ENDPOINT);
    await replaceEditorContent(page, TOP_LEVEL_USER);

    const row = page.locator(".diagnostic-banner__item--error").first();
    const link = row.getByRole("link", { name: /^KRS012/ });
    await expect(link).toHaveText("KRS012");
    await expect(link).toHaveAttribute("href", CATALOG);
  });
});
