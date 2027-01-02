import { expect, test } from "../fixtures/serve.js";
import { shownPicture } from "../fixtures/svg-page.js";

/**
 * AT-4501 (`docs/acceptance/4501-svg-file-as-shape.md`): `karasu serve` hands over the SVG
 * file that a sheet names. Runs in the `serve` project (`E2E_SERVE=1`), over
 * `fixtures/serve-project/icons/`.
 */
test("a node shows its SVG file, and follows the file on disk without a reload (AT-G)", async ({
  page,
  serveProject,
}) => {
  const watching = page.waitForResponse((res) => res.url().endsWith("/api/watch"));
  await serveProject.open("/icons/index");
  await watching;
  let loads = 0;
  page.on("load", () => loads++);

  const picture = page.locator('.preview-container svg [data-node-id="Payment"] use');
  await expect.poll(() => shownPicture(picture)).toMatch(/first/);

  await serveProject.writeFile(
    "icons/theme/pay.svg",
    '<svg xmlns="http://www.w3.org/2000/svg"><rect id="second" width="9" height="9"/></svg>\n',
  );
  await expect.poll(() => shownPicture(picture)).toMatch(/second/);

  await serveProject.remove("icons/theme/pay.svg");
  await expect(picture).toHaveCount(0);
  await expect(page.locator(".diagnostics-panel")).toBeVisible();
  expect(loads).toBe(0);
});
