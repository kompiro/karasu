import type { Page } from "@playwright/test";
import { clickAndDownload, readDownloadText } from "../fixtures/download.js";
import { nodeLocator } from "../fixtures/drill.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4541 (docs/acceptance/4541-fold-dense-entity-view.md): an entity view with many foreign
 * entities opens folded. Here is what needs the whole app: a press on a card, the toggle that
 * is there for the other drawing too, an id in a document, and the file of Export SVG.
 */

const CALLERS = Array.from({ length: 14 }, (_, i) => `C${i}`);
const TARGETS = Array.from({ length: 6 }, (_, i) => `T${i}`);

/** Of `Hub`, fourteen entities are above and six below. */
const KRS = `system Shop {
  service App {
    domain Core {
      link "./notes/Core.md" "Core"
      usecase Look {}
      entity Hub {
        ${TARGETS.map((t) => `Hub -> Targets.${t}`).join("\n        ")}
      }
    }
    domain Callers {
      ${CALLERS.map((c) => `entity ${c} { ${c} -> Core.Hub }`).join("\n      ")}
    }
    domain Targets {
      ${TARGETS.map((t) => `entity ${t} {}`).join("\n      ")}
    }
  }
}
`;

const folded = (page: Page) => page.locator(".preview-zoom-layer .krs-group-stub");
const foreign = (page: Page) => page.locator(".preview-zoom-layer [data-source-node-path]");

test.beforeEach(async ({ page, opfs }) => {
  await opfs.seed({
    projects: [
      { id: "p", name: "P", files: { "index.krs": KRS, "notes/Core.md": "# Core\n\n`T3`\n" } },
    ],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/#krs-entity-Core");
  await expect(nodeLocator(page, "Hub")).toBeVisible();
});

test("opens folded, and a press opens one domain, kept over Back (AC-1, AC-2)", async ({
  page,
}) => {
  await expect(folded(page)).toHaveCount(2);
  await expect(foreign(page)).toHaveCount(0);
  await folded(page).filter({ hasText: "Targets (6)" }).click();
  await expect(foreign(page)).toHaveCount(6);
  await expect(folded(page)).toHaveCount(1);

  await page.locator('[data-source-node-path="Shop.App.Targets.T3"]').click();
  await expect(page.locator(".breadcrumb-current")).toHaveText("Targets");
  await page.goBack();
  await expect(nodeLocator(page, "Hub")).toBeVisible();
  await expect(foreign(page)).toHaveCount(6);
  await expect(folded(page)).toHaveCount(1);
});

test("“Expand all” opens every domain, and is there for the entity view alone (AC-2)", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Expand all" }).click();
  await expect(foreign(page)).toHaveCount(20);
  await expect(folded(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Collapse all" }).click();
  await expect(folded(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Toggle entity view" }).click();
  await expect(nodeLocator(page, "Look")).toBeVisible();
  await expect(page.getByRole("button", { name: "Expand all" })).toHaveCount(0);
});

test("an id in a document opens the domain of its entity alone (AC-3)", async ({ page }) => {
  await page.getByRole("button", { name: "📖 Core" }).click();
  await page
    .getByRole("complementary", { name: "Document" })
    .getByRole("link", { name: "T3" })
    .click();
  await expect(page.locator('[data-source-node-path="Shop.App.Targets.T3"]')).toHaveClass(
    /karasu-highlighted/,
  );
  await expect(page).toHaveURL(/#krs-entity-Core:T3(\?|$)/);
  await expect(foreign(page)).toHaveCount(6);
  await expect(page.locator(".breadcrumb-current")).toHaveText("Core");
});

test("a shared link opens the domain of the entity it names (AC-3)", async ({ page, opfs }) => {
  await expect(folded(page)).toHaveCount(2);
  await page.goto("about:blank");
  await opfs.gotoApp("/#krs-entity-Core:T3");
  await expect(page.locator('[data-source-node-path="Shop.App.Targets.T3"]')).toHaveClass(
    /karasu-highlighted/,
  );
  await expect(foreign(page)).toHaveCount(6);
  await expect(folded(page)).toHaveCount(1);
});

test("Export SVG writes every foreign entity, and leaves the screen folded (AC-4)", async ({
  page,
}) => {
  await expect(folded(page)).toHaveCount(2);
  const save = async () =>
    readDownloadText(await clickAndDownload(page.getByRole("button", { name: "Export SVG" })));
  const whileFolded = await save();
  for (const id of CALLERS) expect(whileFolded).toContain(`"Shop.App.Callers.${id}"`);
  for (const id of TARGETS) expect(whileFolded).toContain(`"Shop.App.Targets.${id}"`);
  expect(whileFolded).not.toContain("krs-group-stub");
  expect(whileFolded).not.toContain("data-collapse-group");
  await expect(folded(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Expand all" }).click();
  await expect(folded(page)).toHaveCount(0);
  expect(await save()).toBe(whileFolded);
});
