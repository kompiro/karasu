import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";
import { openTreeContextMenu } from "../fixtures/file-tree.js";

/**
 * AT-3932 (docs/acceptance/3932-preview-layers.md): which surface over the diagram is on
 * top, and which one Esc and a click close.
 */

const KRS = `system Shop {
  service Web { label "Web shop" description "Where people buy." }
  service Orders {
    label "Orders"
    description "Takes orders."
    domain Ordering {}
  }
  service Stock { label "Stock" description "Counts what is left." }
  Web -> Orders "places orders"
  Orders -> Stock "reserves"
}
`;

const canvas = (page: Page) => page.locator(".focus-canvas");
const title = (page: Page) => page.locator(".focus-canvas__title");
const panel = (page: Page, name?: string) =>
  name
    ? page.locator(".node-detail-panel", { has: page.getByText(name, { exact: true }) })
    : page.locator(".node-detail-panel");
const info = (page: Page, id: string) => page.locator(`.focus-canvas [data-focus-info="${id}"]`);

/** Opens the focus canvas on Orders, which has a neighbour on each side. */
async function openOrders(page: Page) {
  await page.locator('.preview-container svg [data-node-path="Shop.Orders"]').hover();
  await page.locator(".node-focus-pill").click();
  await expect(title(page)).toHaveText("Orders");
}

async function openStockDetails(page: Page) {
  await info(page, "Stock").click();
  await expect(panel(page, "Stock")).toContainText("Counts what is left.");
}

/** A point of `target` that the detail panel does not cover. */
async function clearPoint(page: Page, target: Locator) {
  const point = await target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    for (let y = r.top + 6; y < r.bottom - 6; y += 8) {
      for (let x = r.left + 6; x < r.right - 6; x += 8) {
        const hit = document.elementFromPoint(x, y);
        if (hit && el.contains(hit) && !hit.closest("text, [data-focus-info], [data-focus-drill]"))
          return { x: Math.round(x), y: Math.round(y) };
      }
    }
    return null;
  });
  expect(point, "a point the panel leaves free").not.toBeNull();
  return point!;
}

test.beforeEach(async ({ page, opfs }) => {
  await bootProjectApp(page, opfs, KRS);
});

test("Esc in a toolbar menu closes the menu and leaves the focus canvas (AC-1)", async ({
  page,
}) => {
  await openOrders(page);
  await page.getByRole("button", { name: "Documentation links" }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(canvas(page)).toHaveCount(0);
});

test("the panel is in front of the canvas, and Esc closes one at a time (AC-2)", async ({
  page,
}) => {
  await openOrders(page);
  await openStockDetails(page);
  const inFront = await panel(page).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && el.contains(hit);
  });
  expect(inFront).toBe(true);

  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(title(page)).toHaveText("Orders");
  await page.keyboard.press("Escape");
  await expect(canvas(page)).toHaveCount(0);
});

test("a click on a card, a line or the backdrop closes only the panel (AC-3)", async ({ page }) => {
  // Room beside the panel for all three.
  await page.setViewportSize({ width: 1900, height: 900 });
  await openOrders(page);
  for (const target of [
    page.locator('.focus-canvas [data-focus-node="Web"]'),
    page.locator('.focus-canvas [data-focus-from="Web"]'),
    canvas(page),
  ]) {
    await openStockDetails(page);
    const { x, y } = await clearPoint(page, target);
    await page.mouse.click(x, y);
    await expect(panel(page)).toHaveCount(0);
    await expect(title(page)).toHaveText("Orders");
  }
  // The next click acts.
  await page.locator('.focus-canvas [data-focus-node="Web"] rect').first().click();
  await expect(title(page)).toHaveText("Web shop");
});

test("details low on the canvas stay in the pane, and the canvas stays where it was (AC-2)", async ({
  page,
  opfs,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  const many = Array.from({ length: 12 }, (_, i) => `N${i}`);
  const services = many.map(
    (n) =>
      `service ${n} { description "${"What this one is for, at some length. ".repeat(6)}" }\n  Hub -> ${n} "uses"`,
  );
  await bootProjectApp(
    page,
    opfs,
    `system Shop {\n  service Hub {}\n  ${services.join("\n  ")}\n}\n`,
  );
  await page.locator('.preview-container svg [data-node-path="Shop.Hub"]').hover();
  await page.locator(".node-focus-pill").click();
  const body = page.locator(".focus-canvas__body");
  await body.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const place = () => body.evaluate((el) => [el.scrollTop, el.scrollLeft, el.clientWidth]);
  const before = await place();
  expect(before[0]).toBeGreaterThan(0);

  for (const press of ["click", "key"]) {
    if (press === "click") await info(page, "N11").click();
    else await info(page, "N11").press("Enter");
    await expect(panel(page)).toBeVisible();
    const pane = (await page.locator(".preview-container").boundingBox())!;
    const box = (await panel(page).boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(pane.y);
    expect(box.y + box.height).toBeLessThanOrEqual(pane.y + pane.height);
    expect(await place()).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    expect(await place()).toEqual(before);
  }
});

test("details stay readable in a low pane and in one that gets narrower (AC-2)", async ({
  page,
  opfs,
}) => {
  // Wide enough for the panel to open where the editor comes back.
  await page.setViewportSize({ width: 1900, height: 900 });
  const long = "What this one is for, at some length. ".repeat(12);
  const links = Array.from({ length: 12 }, (_, i) => `link "https://example.com/${i}" "Link ${i}"`);
  await bootProjectApp(
    page,
    opfs,
    `system Shop {
  service Web {}
  service Orders {}
  service Stock {
    description "${long}"
    label "${"Stock".repeat(14)}"
    ${links.join("\n    ")}
  }
  Web -> Orders "places"
  Orders -> Stock "reserves"
}
deploy "prod" { oci stock { realizes Stock } }
`,
  );
  await page.keyboard.press("ControlOrMeta+Shift+F");
  await expect(page.locator(".monaco-editor")).toBeHidden();
  await openOrders(page);
  await info(page, "Stock").click();
  await expect(panel(page)).toBeVisible();

  await page.keyboard.press("ControlOrMeta+Shift+F");
  await expect(page.locator(".monaco-editor").first()).toBeVisible();
  await expect(panel(page)).toBeInViewport({ ratio: 1 });

  await page.setViewportSize({ width: 1280, height: 400 });
  const jump = panel(page).getByRole("button", { name: /Jump to editor/ });
  const description = panel(page).locator(".node-detail-description");
  await expect.poll(async () => (await description.boundingBox())!.height).toBeGreaterThan(80);
  await panel(page).locator(".node-detail-header").hover();
  await page.mouse.wheel(0, 1000);
  await expect(jump).toBeInViewport({ ratio: 1 });
  await expect(panel(page).locator(".node-detail-close")).toBeInViewport({ ratio: 1 });

  // Going back with the keyboard, no link stops under the header.
  await jump.focus();
  for (let i = 11; i >= 0; i--) {
    const link = panel(page).getByRole("link", { name: `Link ${i} ↗`, exact: true });
    while (!(await link.evaluate((el) => el === document.activeElement))) {
      await page.keyboard.press("Shift+Tab");
    }
    const inFront = await link.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 2));
    });
    expect(inFront, `Link ${i}`).toBe(true);
  }
});

test("the details open beside the copy that was pressed (AC-2)", async ({ page, opfs }) => {
  await page.setViewportSize({ width: 1900, height: 900 });
  // Long enough for the panel to be as wide as it gets.
  const krs = KRS.replace("Counts what is left.", "Counts what is left. ".repeat(6)).replace(
    /}\n$/,
    '  Stock -> Orders "restocks"\n}\n',
  );
  await bootProjectApp(page, opfs, krs);
  await openOrders(page);
  for (const side of ["in", "out"]) {
    const pressed = page.locator(
      `.focus-canvas [data-focus-info="Stock"][data-focus-side="${side}"]`,
    );
    await pressed.click();
    const at = (await pressed.boundingBox())!;
    const box = (await panel(page).boundingBox())!;
    const gap = Math.max(box.x - (at.x + at.width), at.x - (box.x + box.width));
    // No further than the card is wide.
    expect(gap).toBeLessThan(260);
    await page.keyboard.press("Escape");
  }
});

test("a drag of the drawing leaves the panel open (AC-3)", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await openOrders(page);
  await openStockDetails(page);
  const { x, y } = await clearPoint(page, page.locator(".focus-canvas__body"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 10, { steps: 4 });
  await page.mouse.up();
  await expect(panel(page, "Stock")).toBeVisible();
});

test("the canvas's bar acts at the first press (AC-4)", async ({ page }) => {
  await openOrders(page);
  await page.locator('.focus-canvas [data-focus-node="Web"] rect').first().click();
  await expect(title(page)).toHaveText("Web shop");

  await info(page, "Orders").click();
  await expect(panel(page, "Orders")).toBeVisible();
  await page.getByRole("button", { name: "＋ Larger" }).click();
  await expect(panel(page, "Orders")).toBeVisible();
  await page.getByRole("button", { name: "← Back" }).click();
  await expect(title(page)).toHaveText("Orders");
  await expect(panel(page)).toHaveCount(0);

  await openStockDetails(page);
  await page.getByRole("button", { name: "✕ Close" }).click();
  await expect(canvas(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});

test("a click in the editor leaves the panel open (AC-4)", async ({ page }) => {
  await openOrders(page);
  await openStockDetails(page);
  const inEditor = () =>
    page
      .locator(".monaco-editor .view-line")
      .first()
      .click({ position: { x: 20, y: 8 } });
  await inEditor();
  await expect(panel(page, "Stock")).toBeVisible();
  await expect(canvas(page)).toBeVisible();

  // Esc is the editor's now, and the canvas's again after the next press of a ⓘ.
  await page.keyboard.press("Escape");
  await expect(panel(page, "Stock")).toBeVisible();
  await page.locator(".node-detail-close").click();
  await inEditor();
  await openStockDetails(page);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();
});

test("the file tree's menu takes its own Esc, and goes away on a press elsewhere (AC-5)", async ({
  page,
}) => {
  await openOrders(page);
  const menu = await openTreeContextMenu(page, "index.krs");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(canvas(page)).toBeVisible();

  // The palette opens over the menu, and closes before it.
  await openTreeContextMenu(page, "index.krs");
  await page.keyboard.press("ControlOrMeta+Shift+P");
  const palette = page.getByRole("dialog", { name: "Command Palette" });
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
  await expect(menu).toBeVisible();
  await expect(canvas(page)).toBeVisible();

  // So does a menu that the keyboard opens.
  const docs = page.getByRole("menu").and(page.locator(":not(.context-menu)"));
  const docsButton = page.getByRole("button", { name: "Documentation links" });
  await docsButton.press("Enter");
  await expect(docs).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(docs).toHaveCount(0);
  await expect(menu).toBeVisible();
  // The closed menu gives focus back a moment later, which would take it from the next button.
  await expect(docsButton).toBeFocused();

  // And a tooltip.
  await page.getByRole("button", { name: /Format/ }).focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(menu).toBeVisible();

  await page.locator(".focus-canvas__title").click();
  await expect(menu).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(canvas(page)).toHaveCount(0);

  // A right-click on a line opens its own menu, in place of the tree's.
  await openTreeContextMenu(page, "index.krs");
  const treeMenu = page.locator(".context-menu:not(.edge-context-menu)");
  await expect(treeMenu).toBeVisible();
  const line = page.locator('.preview-container [data-edge-from="Web"] .krs-edge__hitline').first();
  await line.click({ button: "right", force: true });
  await expect(page.locator(".edge-context-menu")).toBeVisible();
  await expect(treeMenu).toHaveCount(0);
});

test("the keyboard opens the details from the ⓘ and comes back to it (AC-6)", async ({ page }) => {
  await openOrders(page);
  await page.locator('.focus-canvas [data-focus-node="Stock"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(info(page, "Stock")).toBeFocused();
  await expect(info(page, "Stock")).toHaveAccessibleName("Details of Stock");
  await page.keyboard.press("Enter");
  await expect(panel(page, "Stock")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(info(page, "Stock")).toBeFocused();

  // From the panel to that node's canvas, and Back.
  await page.keyboard.press("Space");
  await expect(panel(page, "Stock")).toBeFocused();
  await panel(page)
    .getByRole("button", { name: /⇄ Relations 1/ })
    .press("Enter");
  await expect(title(page)).toHaveText("Stock");
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator(".focus-canvas__panel")).toBeFocused();
  // Its own details do not offer the canvas that is already there.
  await info(page, "Stock").click();
  await expect(panel(page, "Stock")).toBeVisible();
  await expect(panel(page).getByRole("button", { name: /Relations/ })).toHaveCount(0);
  await page.getByRole("button", { name: "← Back" }).click();
  await expect(title(page)).toHaveText("Orders");
});

test("a panel that leads to another view keeps a place for focus (AC-6)", async ({
  page,
  opfs,
}) => {
  await bootProjectApp(page, opfs, `${KRS}deploy "prod" { oci stock { realizes Stock } }\n`);
  await openOrders(page);
  await info(page, "Stock").focus();
  await page.keyboard.press("Enter");
  await panel(page)
    .getByRole("button", { name: /Deploy/ })
    .press("Enter");
  await expect(page.getByRole("tab", { name: "Deploy" })).toHaveAttribute("aria-selected", "true");
  await expect(canvas(page)).toHaveCount(0);
  await expect(page.locator(".outline-item:focus, [role=tab]:focus")).toHaveCount(1);
});

test.describe("by touch", () => {
  test.use({ hasTouch: true });

  test("a tap on the ⓘ opens the details (AC-6)", async ({ page }) => {
    await page.locator('.preview-container svg [data-info-button="Orders"]').tap();
    await panel(page)
      .getByRole("button", { name: /⇄ Relations/ })
      .tap();
    await expect(title(page)).toHaveText("Orders");
    await info(page, "Stock").tap();
    await expect(panel(page, "Stock")).toBeVisible();
  });
});
