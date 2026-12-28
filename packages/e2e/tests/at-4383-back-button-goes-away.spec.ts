import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4383: an edit can take the Back button of the Relations canvas away while it
 * has the focus. The canvas then keeps the focus, so Esc still closes it.
 */

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const model = (a: string) => `system Shop {
  ${a}
  service B { B -> C "bc" }
  service C {}
}
`;

test("the canvas keeps the focus when an edit takes the Back button away (AT-L)", async ({
  page,
  opfs,
}) => {
  await page.clock.install();
  await opfs.seed({
    projects: [{ id: "p", name: "P", files: { "index.krs": model('service A { A -> B "ab" }') } }],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/");
  await page.locator('.preview-container svg [data-node-path="Shop.A"]').hover();
  await page.locator(".node-focus-pill").click();
  await page.locator('.focus-canvas [data-focus-node="B"]').press("Enter");
  const title = page.locator(".focus-canvas__title");
  await expect(title).toHaveText("B");
  const back = page.locator(".focus-canvas__back");
  await expect(back).toBeVisible();

  // The edit is compiled after a pause in the typing. The clock stands still until the
  // reader is on Back, however slow the machine is.
  await page.evaluate((text) => navigator.clipboard.writeText(text), model(""));
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 100)));
  const editor = page.getByRole("textbox", { name: "Editor content" });
  await editor.focus();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Control+V");
  await back.focus();
  await expect(back).toBeFocused();
  await page.clock.resume();

  await expect(back).toHaveCount(0);
  await expect(title).toHaveText("B");
  await expect(page.locator(".focus-canvas__panel")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".focus-canvas")).toHaveCount(0);
});
