import type { Page } from "@playwright/test";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";
import {
  bootSharer,
  openShareDialog,
  openSharedUrl,
  readPrivateUrl,
  rewriteSharePayload,
  sharePayloadOf,
} from "../fixtures/share.js";

/**
 * AT-4241 (`docs/acceptance/4241-org-anchor-with-organization.md`): two
 * organizations each have a team `T`, and each one has its own link,
 * `#krs-org-<organization>.<team>`. `#krs-org-T`, the form written before,
 * opens the team it always has.
 */

const KRS = `organization A { team T { member x {} } }
organization B { team T { member y {} } }
`;

const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const node = (page: Page, id: string) => page.locator(`.preview-column svg [data-node-id="${id}"]`);
const anchor = (page: Page) => page.evaluate(() => location.hash.split("?")[0]);
const entries = (page: Page) => page.evaluate(() => history.length);

async function openProject(opfs: OpfsFixture, krs = KRS): Promise<void> {
  await opfs.seed({
    projects: [{ id: "p", name: "P", files: { "index.krs": krs } }],
    lastProjectId: "p",
  });
  // An org-only file opens on the org tab (#817).
  await opfs.gotoApp("/");
}

async function drill(page: Page, path: string): Promise<void> {
  await card(page, path).click({ position: { x: 4, y: 4 } });
}

async function expectMember(page: Page, shown: string, hidden: string): Promise<void> {
  await expect(node(page, shown)).toHaveCount(1);
  await expect(node(page, hidden)).toHaveCount(0);
}

test("the second team reopens on a reload, and on Back and Forward (AT-A)", async ({
  page,
  opfs,
}) => {
  await openProject(opfs);
  await drill(page, "B.T");
  await expectMember(page, "y", "x");
  await expect.poll(() => anchor(page)).toBe("#krs-org-B.T");
  const before = await entries(page);

  await page.reload();
  await expectMember(page, "y", "x");
  expect(await entries(page)).toBe(before);

  await page.goBack();
  await expect(card(page, "B.T")).toHaveCount(1);
  await page.goForward();
  await expectMember(page, "y", "x");
});

test("a team whose id is tree or root reopens on a reload (AT-B)", async ({ page, opfs }) => {
  await openProject(
    opfs,
    `organization A { team tree { member x {} } team root { member y {} } }\n`,
  );
  for (const [id, own, other] of [
    ["tree", "x", "y"],
    ["root", "y", "x"],
  ] as const) {
    await drill(page, `A.${id}`);
    await expectMember(page, own, other);
    await expect.poll(() => anchor(page)).toBe(`#krs-org-A.${id}`);
    await page.reload();
    await expectMember(page, own, other);
    await page.locator(".breadcrumb-link").first().click();
  }
});

test("the older link opens the first team, and adds no entry (AT-D)", async ({ page, opfs }) => {
  await openProject(opfs);
  await expect(card(page, "A.T")).toHaveCount(1);
  // A copied link: the open project's address with the older anchor.
  await page.evaluate(() => {
    history.replaceState(null, "", location.href.replace(/#[^?]*/, "#krs-org-T"));
  });
  const before = await entries(page);
  await page.reload();
  await expectMember(page, "x", "y");
  await expect.poll(() => anchor(page)).toBe("#krs-org-A.T");
  expect(await entries(page)).toBe(before);
});

test("a shared link opens the team it was made on (AT-C, AT-D)", async ({ page, opfs }) => {
  await bootSharer(page, opfs, KRS);
  await drill(page, "B.T");
  await expectMember(page, "y", "x");
  const url = await readPrivateUrl(await openShareDialog(page));

  await openSharedUrl(page, opfs, url);
  await expectMember(page, "y", "x");
  await expect.poll(() => anchor(page)).toBe("#krs-org-B.T");

  // A share made before the payload carried the organization.
  const older = new URL("/", url);
  older.search = "?older";
  older.hash = `#s=${rewriteSharePayload(sharePayloadOf(url), (payload) => ({
    ...payload,
    target: { view: "org", node: "T" },
  }))}`;
  await openSharedUrl(page, opfs, older.href);
  await expectMember(page, "x", "y");
});

test("each card of the static SVG opens its own level, and so does an older link (AT-E, AT-F)", async ({
  page,
  opfs,
}) => {
  await openProject(opfs);
  await expect(card(page, "A.T")).toHaveCount(1);
  const popupPromise = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Export options" }).click();
  await page.getByRole("menuitem", { name: "Open all views in new window" }).click();
  const popup = await popupPromise;
  const member = (id: string) => popup.locator(`[data-node-id="${id}"]`);
  const open = (hash: string) =>
    popup.evaluate((next) => {
      location.hash = next;
    }, hash);

  await open("#krs-org-root");
  await popup.locator('[id="krs-org-root"] [data-node-path="B.T"]').click();
  await expect(member("y")).toBeVisible();
  await expect(member("x")).toBeHidden();
  await popup.locator('[id="krs-org-B.T"] .krs-back-button').click();
  await expect(popup.locator('[data-node-path="B.T"]').first()).toBeVisible();
  await expect(member("y")).toBeHidden();

  // The older spelling: its element is empty, and its level is the one shown.
  await open("#krs-org-T");
  await expect(member("x")).toBeVisible();
  await expect(member("y")).toBeHidden();
  await expect(popup.locator('[id="krs-org-root"] [data-node-path="B.T"]')).toBeHidden();
  await expect(popup.locator(".krs-pane--org")).toBeVisible();
});
