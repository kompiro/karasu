import type { Page } from "@playwright/test";
import { clickAndDownload, readDownloadText } from "../fixtures/download.js";
import { nodeLocator } from "../fixtures/drill.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4540 (docs/acceptance/4540-open-dense-database-folded.md): a `database` canvas with many
 * lines opens folded. Here is what needs the whole app: what comes to a folded table from
 * outside the diagram, Back, and the file that Export SVG writes.
 */

const TABLES = Array.from({ length: 12 }, (_, i) => `t${i}`);
const LINES = TABLES.flatMap((from) =>
  TABLES.filter((to) => to !== from).map((to) => `${from} -> ${to}`),
).slice(0, 61);

/** Four boundaries of three tables each: `b1` holds t1, t5 and t9. */
const KRS = `system Shop {
  service App { link "./notes/Tables.md" "Tables" }
  App -> Db
  database Db {
    ${TABLES.map((table) => `table ${table} {}`).join("\n    ")}
    ${LINES.join("\n    ")}
    ${[0, 1, 2, 3]
      .map(
        (i) =>
          `boundary b${i} { ${TABLES.filter((_, t) => t % 4 === i)
            .map((table) => `contains ${table}`)
            .join(" ")} }`,
      )
      .join("\n    ")}
  }
}
`;

const folded = (page: Page) => page.locator(".preview-zoom-layer .krs-group-stub");
const tables = (page: Page) => page.locator('.preview-zoom-layer [data-node-id^="t"]');

/** Only the group of t5 is open, and t5 is lit and named by the URL. */
async function expectShown(page: Page) {
  await expect(page).toHaveURL(/#krs-system-Db:t5(\?|$)/);
  await expect(nodeLocator(page, "t5")).toHaveClass(/karasu-highlighted/);
  await expect(folded(page)).toHaveCount(3);
  await expect(tables(page)).toHaveCount(3);
}

async function boot(page: Page, gotoApp: (path: string) => Promise<void>, hash = "") {
  await gotoApp(`/${hash}`);
  await expect(page.locator(".preview-zoom-layer svg")).toBeVisible();
}

test.beforeEach(async ({ opfs }) => {
  await opfs.seed({
    projects: [
      { id: "p", name: "P", files: { "index.krs": KRS, "notes/Tables.md": "# Tables\n\n`t5`\n" } },
    ],
    lastProjectId: "p",
  });
});

test("opens folded, says by what, and keeps an opened group over Back (AC-1, AC-2)", async ({
  page,
  opfs,
}) => {
  await boot(page, (path) => opfs.gotoApp(path));
  await nodeLocator(page, "Db").click();
  await expect(folded(page)).toHaveCount(4);
  await expect(tables(page)).toHaveCount(0);
  await expect(page.getByLabel("Group by")).toHaveValue("boundary");

  await folded(page).filter({ hasText: "b1" }).click();
  await expect(tables(page)).toHaveCount(3);
  await page.goBack();
  await expect(nodeLocator(page, "App")).toBeVisible();
  await expect(page.getByLabel("Group by")).toHaveValue("none");
  await page.goForward();
  await expect(folded(page)).toHaveCount(3);
  await expect(nodeLocator(page, "t5")).toBeVisible();
});

test("the Outline opens the group of its table, each time (AC-3)", async ({ page, opfs }) => {
  await boot(page, (path) => opfs.gotoApp(path));
  await page.getByRole("button", { name: "Show outline" }).click();
  const row = page.locator(".outline-item", { hasText: /t5$/ });
  // A double click goes to the level; a click lights the table of the level on screen.
  await row.dblclick();
  await expectShown(page);

  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(folded(page)).toHaveCount(4);
  await row.click();
  await expectShown(page);
});

test("a shared link opens the group of its table (AC-3)", async ({ page, opfs }) => {
  await boot(page, (path) => opfs.gotoApp(path), "#krs-system-Db:t5");
  await expectShown(page);
});

test("an id in a document opens the group of its table alone (AC-3)", async ({ page, opfs }) => {
  await boot(page, (path) => opfs.gotoApp(path));
  await nodeLocator(page, "App").locator("[data-document-button]").click();
  await page
    .getByRole("complementary", { name: "Document" })
    .getByRole("link", { name: "t5" })
    .click();
  await expect(nodeLocator(page, "t5")).toBeVisible();
  await expect(folded(page)).toHaveCount(3);
});

test("Export SVG writes every table, and leaves the screen folded (AC-5)", async ({
  page,
  opfs,
}) => {
  await boot(page, (path) => opfs.gotoApp(path), "#krs-system-Db");
  await expect(folded(page)).toHaveCount(4);
  const save = async () =>
    readDownloadText(await clickAndDownload(page.getByRole("button", { name: "Export SVG" })));
  const whileFolded = await save();
  for (const table of TABLES) expect(whileFolded).toContain(`data-node-id="${table}"`);
  expect(whileFolded).not.toContain("krs-group-stub");
  expect(whileFolded).not.toContain("data-collapse-group");
  await expect(folded(page)).toHaveCount(4);

  await page.getByRole("button", { name: "Expand all" }).click();
  await expect(folded(page)).toHaveCount(0);
  expect(await save()).toBe(whileFolded);
});
