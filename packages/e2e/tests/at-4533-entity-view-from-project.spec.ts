import type { Page } from "@playwright/test";
import { replaceEditorContent } from "../fixtures/editor.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4533: the entity view is drawn from the project, with its imports. What it
 * draws is covered in `entity-view.test.ts` and what it keeps on an error in
 * `useEntityView.test.tsx`; this spec has what needs the whole app: the toggle, the
 * link, and what is on screen on the way from one level to the next.
 */

const INDEX = `import "./crm.krs"
system Shop {
  service Web {
    domain Local {
      usecase Browse { Browse -> Pay "a"  Browse -> Pay "b" }
      usecase Pay {}
      entity Cart { Cart -> Customers.Customer "owned by" }
    }
  }
}
`;
const CRM = `system Shop {
  service Crm {
    domain Customers {
      usecase Register {}
      entity Customer {}
    }
  }
}
`;

const toggle = (page: Page) => page.getByRole("button", { name: "Toggle entity view" });
const entityPane = (page: Page) => page.locator(".preview-pane--entity");
const card = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-node-path="${path}"]`);
const ghost = (page: Page, path: string) =>
  page.locator(`.preview-column svg [data-source-node-path="${path}"]`);

async function drill(page: Page, ...paths: string[]) {
  for (const path of paths) await card(page, path).click({ position: { x: 4, y: 4 } });
}

/** Records each thing the preview shows from now on, in order, until `read`. */
async function watchPreview(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    const look = () => {
      const pane = document.querySelector(".preview-container")?.closest(".preview-pane");
      const ids = [...(pane?.querySelectorAll("svg [data-node-path]") ?? [])].map((n) =>
        n.getAttribute("data-node-path"),
      );
      const kind = pane?.classList.contains("preview-pane--entity") ? "entity" : "usecase";
      const button = document.querySelector("[aria-label='Toggle entity view']") ? "+" : "-";
      const now = `${kind}${button} ${ids.join(",")}`;
      if (seen.at(-1) !== now) seen.push(now);
    };
    look();
    new MutationObserver(look).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
    });
    (window as Window & { __seen?: string[] }).__seen = seen;
  });
  return () => page.evaluate(() => (window as Window & { __seen?: string[] }).__seen ?? []);
}

test.beforeEach(async ({ page, opfs }) => {
  await opfs.seed({
    projects: [{ id: "shop", name: "Shop", files: { "index.krs": INDEX, "crm.krs": CRM } }],
    lastProjectId: "shop",
  });
  await opfs.gotoApp();
  await expect(card(page, "Shop.Crm")).toBeVisible();
});

test("a domain of an imported file has the toggle, its entities and a link (AT-A, AT-C)", async ({
  page,
}) => {
  await drill(page, "Shop.Crm", "Shop.Crm.Customers");
  await expect(card(page, "Shop.Crm.Customers.Register")).toBeVisible();
  await toggle(page).click();
  await expect(entityPane(page)).toBeVisible();
  await expect(card(page, "Shop.Crm.Customers.Customer")).toBeVisible();
  await expect(ghost(page, "Shop.Web.Local.Cart")).toBeVisible();

  await expect(page).toHaveURL(/#krs-entity-Customers/);
  await page.reload();
  await expect(entityPane(page)).toBeVisible();
  await expect(card(page, "Shop.Crm.Customers.Customer")).toBeVisible();
});

test("a ghost of another file opens its entity view, with nothing in between (AT-B, AT-D)", async ({
  page,
}) => {
  await drill(page, "Shop.Web", "Shop.Web.Local");
  await expect(card(page, "Shop.Web.Local.Browse")).toBeVisible();
  await toggle(page).click();
  const target = ghost(page, "Shop.Crm.Customers.Customer");
  await expect(target).toBeVisible();
  const seen = await watchPreview(page);
  await target.click();
  await expect(card(page, "Shop.Crm.Customers.Customer")).toBeVisible();
  expect(await seen()).toEqual([
    "entity+ Shop.Web.Local.Cart",
    "entity+ Shop.Crm.Customers.Customer",
  ]);
});

test("nothing else shows on the way up to the service and back down (AT-E)", async ({ page }) => {
  await drill(page, "Shop.Crm", "Shop.Crm.Customers");
  await expect(card(page, "Shop.Crm.Customers.Register")).toBeVisible();
  await toggle(page).click();
  await expect(entityPane(page)).toBeVisible();

  const drawings = (seen: string[]) =>
    seen.map((s) => s.replace(/[+-]/, "")).filter((s, i, all) => s !== all[i - 1]);
  const entity = "entity Shop.Crm.Customers.Customer";
  const service = "usecase Shop.Crm.Customers";

  const up = await watchPreview(page);
  await page.locator(".preview-context-row").getByRole("button", { name: "Crm" }).click();
  await expect(card(page, "Shop.Crm.Customers")).toBeVisible();
  expect(drawings(await up())).toEqual([entity, service]);

  const down = await watchPreview(page);
  await drill(page, "Shop.Crm.Customers");
  await expect(card(page, "Shop.Crm.Customers.Customer")).toBeVisible();
  expect(drawings(await down())).toEqual([service, entity]);
});

test("a link from a usecase view to another domain's entity view shows nothing in between (AT-E)", async ({
  page,
}) => {
  await drill(page, "Shop.Web", "Shop.Web.Local");
  await expect(card(page, "Shop.Web.Local.Browse")).toBeVisible();
  const seen = await watchPreview(page);
  await page.evaluate(() => void (location.hash = "#krs-entity-Customers"));
  await expect(card(page, "Shop.Crm.Customers.Customer")).toBeVisible();
  const kinds = (await seen()).map((s) => s.replace(/[+-]/, ""));
  expect(kinds.filter((s, i) => s !== kinds[i - 1])).toEqual([
    "usecase Shop.Web.Local.Browse,Shop.Web.Local.Pay",
    "entity Shop.Crm.Customers.Customer",
  ]);
});

test("an error keeps the drawing and is listed, without the usecase view's findings (AT-F)", async ({
  page,
}) => {
  await drill(page, "Shop.Web", "Shop.Web.Local");
  await expect(card(page, "Shop.Web.Local.Browse")).toBeVisible();
  const list = page.getByRole("button", { name: /^Diagnostics: / });
  await expect(list).toBeVisible();
  await toggle(page).click();
  await expect(entityPane(page)).toBeVisible();

  await replaceEditorContent(page, `import "./missing.krs"\n${INDEX}`);
  await expect(list).toBeVisible();
  if ((await list.getAttribute("aria-expanded")) === "false") await list.click();
  const rows = page.locator(".diagnostics-panel__list");
  await expect(rows).toContainText("missing.krs");
  await expect(rows).not.toContainText("Browse");
  await expect(card(page, "Shop.Web.Local.Cart")).toBeVisible();
  await expect(toggle(page)).toHaveAttribute("aria-pressed", "true");
});
