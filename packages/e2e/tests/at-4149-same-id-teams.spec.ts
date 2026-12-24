import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4149: two organizations each have a team `T`, and each one opens its own
 * contents.
 *
 * Both root cards carry `data-node-id="T"`, so the strict locators below
 * address a card by `data-node-path` (TPL-2920).
 */

const KRS = `organization A { team T { member x {} } }
organization B { team T { member y {} } }
`;

const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const node = (page: Page, id: string) => page.locator(`.preview-column svg [data-node-id="${id}"]`);

test.beforeEach(async ({ opfs }) => {
  await opfs.seed({
    projects: [{ id: "p", name: "P", files: { "index.krs": KRS } }],
    lastProjectId: "p",
  });
  // An org-only file opens on the org tab (#817).
  await opfs.gotoApp("/");
});

test("each team's card opens its own contents", async ({ page }) => {
  await card(page, "B.T").click({ position: { x: 4, y: 4 } });
  await expect(node(page, "y")).toHaveCount(1);
  await expect(node(page, "x")).toHaveCount(0);
  await expect(page.locator(".breadcrumb-link")).toHaveText(["B"]);

  await page.locator(".breadcrumb-link").click();
  await card(page, "A.T").click({ position: { x: 4, y: 4 } });
  await expect(node(page, "x")).toHaveCount(1);
  await expect(node(page, "y")).toHaveCount(0);
});

test("the first team reopens after a reload", async ({ page }) => {
  await card(page, "A.T").click({ position: { x: 4, y: 4 } });
  await expect(node(page, "x")).toHaveCount(1);
  // The hash names the organization (#4241; `at-4241-org-anchor.spec.ts` has the second team).
  await expect.poll(() => page.evaluate(() => location.hash.split("?")[0])).toBe("#krs-org-A.T");

  await page.reload();
  await expect(node(page, "x")).toHaveCount(1);
  await expect(node(page, "y")).toHaveCount(0);
});
