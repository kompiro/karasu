import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";
import { flushPriorChords, focusEditor, pressChord } from "../fixtures/keyboard.js";
import { openOrgTreeView, openTeamDependencies } from "../fixtures/org.js";
import { expectFitsPane, zoomLayer } from "../fixtures/preview-pane.js";

/**
 * AT-3883: a diagram opens with all of it inside the pane, and "fit to screen"
 * brings that state back.
 *
 * A diagram used to be fitted to the pane's width only, so one taller than the
 * pane opened with its top and bottom cut off. Fitting the height as well makes
 * such a diagram open small, so what a reader does from there is covered here
 * too: the zoom goes past the natural size, stays under the cursor and leaves
 * the pane's scroll range alone; a redraw keeps the size it reached; and the
 * Relations pill neither covers a small card nor leaves the pane with a large
 * one.
 */

const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** `n` services in one column, each calling the next. */
const chain = (n: number, extra = "") => `system Shop {
${range(n)
  .map((i) => `  service N${i}`)
  .join("\n")}
${range(n - 1)
  .map((i) => `  N${i} -> N${i + 1}`)
  .join("\n")}
}
${extra}`;

/** The same column, all of it owned by one team, for the grouping by team. */
const OWNED_CHAIN = chain(
  12,
  `organization O { team T {
${range(12)
  .map((i) => `  owns N${i}`)
  .join("\n")}
} }`,
);

const entities = (prefix: string, n: number) =>
  range(n)
    .map((i) => `      entity ${prefix}${i} {${i < n - 1 ? ` -> ${prefix}${i + 1} ` : ""}}`)
    .join("\n");

const TWO_DOMAINS = `system Shop {
  service Orders {
    domain Tall {
${entities("T", 14)}
    }
    domain Small {
${entities("S", 2)}
    }
  }
}
`;

/** Twelve teams that all depend on one: a tall tree, and a tall column of dependants. */
const MANY_TEAMS = `system Shop {
  service Core
${range(12)
  .map((i) => `  service S${i}`)
  .join("\n")}
${range(12)
  .map((i) => `  S${i} -> Core`)
  .join("\n")}
}
organization ShopOrg {
  team Platform { owns Core }
${range(12)
  .map((i) => `  team T${i} { owns S${i} }`)
  .join("\n")}
}
`;

const DIAGRAM = ".preview-pane";
const ENTITY = ".preview-pane--entity";
const ORG_TREE = ".preview-pane--org-tree";
const DEPENDENCIES = ".preview-pane--team-dependencies";
const FITTED = "translate(0px, 0px) scale(1)";

const transform = (page: Page) =>
  zoomLayer(page, DIAGRAM).evaluate((el) => (el as HTMLElement).style.transform);
const fitButton = (page: Page) =>
  page.getByRole("button", { name: "Fit the whole diagram in the pane" });
const card = (page: Page, id: string) =>
  page.locator(`.preview-container svg [data-node-id="${id}"]`).first();
const pill = (page: Page) => page.locator(".node-focus-pill");

async function boxOf(page: Page, id: string) {
  const box = await card(page, id).boundingBox();
  if (!box) throw new Error(`${id} is not drawn`);
  return box;
}

/** Puts the pointer on a point of a card (the middle by default) and returns it. */
async function pointAt(page: Page, id: string, at = { x: 0.5, y: 0.5 }) {
  const box = await boxOf(page, id);
  const point = {
    x: Math.round(box.x + box.width * at.x),
    y: Math.round(box.y + box.height * at.y),
  };
  await page.mouse.move(point.x, point.y);
  return point;
}

/** Zooms in by `steps` wheel steps where the pointer is, and waits for the last. */
async function zoomIn(page: Page, steps: number): Promise<void> {
  const scale = async () => Number(/scale\(([\d.]+)\)/.exec(await transform(page))![1]);
  const target = (await scale()) * 1.1 ** steps;
  for (const _ of range(steps)) await page.mouse.wheel(0, -100);
  await expect.poll(scale).toBeCloseTo(target, 2);
}

/** How large the diagram is drawn against its natural size. */
const drawnScale = (page: Page) =>
  page
    .locator(".preview-container svg")
    .first()
    .evaluate((el) => (el as SVGSVGElement).getScreenCTM()!.a);

/**
 * The pane's scroll range and the part of it on screen. Compared as numbers:
 * headless Chromium hides the scrollbars themselves.
 */
const scrollRange = (page: Page) =>
  page
    .locator(".preview-container")
    .first()
    .evaluate((el) => [el.scrollWidth, el.scrollHeight, el.clientWidth, el.clientHeight]);

test.describe("AT-3883 a tall diagram opens whole in every pane", () => {
  test("the system view (AT-A)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, chain(12));
    await expectFitsPane(page, DIAGRAM, "height");
  });

  test("the entity view (AT-A)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, TWO_DOMAINS);
    await page.evaluate(() => (location.hash = "#krs-entity-Tall"));
    await expectFitsPane(page, ENTITY, "height");
  });

  test("the org tree (AT-A)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, MANY_TEAMS);
    await openOrgTreeView(page);
    await expectFitsPane(page, ORG_TREE, "height");
  });

  test("the team dependencies (AT-A)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, MANY_TEAMS);
    await openTeamDependencies(page);
    await expectFitsPane(page, DEPENDENCIES, "height");
  });

  test("a diagram smaller than the pane is not enlarged (AT-B)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, chain(2));
    expect(await drawnScale(page)).toBeCloseTo(1, 3);
    expect(await transform(page)).toBe(FITTED);
  });
});

test.describe("AT-3883 fit to screen", () => {
  test("the button and Shift+1 bring the whole diagram back (AT-C)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, chain(12));
    await pointAt(page, "N3");
    await zoomIn(page, 6);
    await fitButton(page).click();
    await expect.poll(() => transform(page)).toBe(FITTED);

    await pointAt(page, "N3");
    await zoomIn(page, 6);
    await page.keyboard.press("Shift+1");
    await expect.poll(() => transform(page)).toBe(FITTED);
    await expectFitsPane(page, DIAGRAM, "height");
  });

  test("the palette runs it (AT-C)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, chain(12));
    await pointAt(page, "N3");
    await zoomIn(page, 3);
    await pressChord(page, "Shift+P");
    await page.getByRole("combobox", { name: "Search commands" }).fill("Fit Diagram to Screen");
    await page.keyboard.press("Enter");
    await expect.poll(() => transform(page)).toBe(FITTED);
  });

  test("Shift+1 in the editor types ! and leaves the zoom alone (AT-D)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, `// note\n${chain(2)}`);
    await pointAt(page, "N1");
    await zoomIn(page, 3);
    const zoomed = await transform(page);

    await focusEditor(page);
    await page.keyboard.press("ControlOrMeta+Home");
    await page.keyboard.press("End");
    // The key code, not "Shift+1": with a character Playwright sends "1" itself,
    // where a keyboard sends "!".
    await page.keyboard.press("Shift+Digit1");
    await flushPriorChords(page);
    await expect(page.locator(".view-line").first()).toHaveText(/^\/\/\snote!$/);
    expect(await transform(page)).toBe(zoomed);
  });

  test("another domain's entity view starts whole (AT-E)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, TWO_DOMAINS);
    await page.evaluate(() => (location.hash = "#krs-entity-Tall"));
    await expect(page.locator(`${ENTITY} [data-node-id="T0"]`)).toBeVisible();
    await page.locator(`${ENTITY} .preview-container`).hover();
    await zoomIn(page, 5);

    await page.evaluate(() => (location.hash = "#krs-entity-Small"));
    await expect(page.locator(`${ENTITY} [data-node-id="S0"]`)).toBeVisible();
    await expect.poll(() => transform(page)).toBe(FITTED);
  });
});

test.describe("AT-3883 zooming into a diagram that opened small", () => {
  test("goes past the natural size and keeps the card under the cursor (AT-F, AT-G)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, chain(40));
    expect(await drawnScale(page)).toBeLessThan(0.1);

    // A card far from the middle: zooming at the pane's centre throws it out.
    const cursor = await pointAt(page, "N30");
    await zoomIn(page, 28);
    expect(await drawnScale(page)).toBeGreaterThan(1);
    const box = await boxOf(page, "N30");
    expect(box.x).toBeLessThan(cursor.x);
    expect(box.x + box.width).toBeGreaterThan(cursor.x);
    expect(box.y).toBeLessThan(cursor.y);
    expect(box.y + box.height).toBeGreaterThan(cursor.y);
  });

  test("neither a zoom nor a pan changes what the pane scrolls (AT-H)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, chain(2));
    const before = await scrollRange(page);
    expect(before.slice(0, 2)).toEqual(before.slice(2));

    // Until the card's right edge is outside the pane, with its pill showing.
    const at = await pointAt(page, "N1", { x: 0.2, y: 0.5 });
    await expect(pill(page)).toBeVisible();
    await zoomIn(page, 16);
    const pane = (await page.locator(".preview-container").boundingBox())!;
    const box = await boxOf(page, "N1");
    expect(box.x + box.width).toBeGreaterThan(pane.x + pane.width);
    await expect(pill(page)).toBeVisible();
    expect(await scrollRange(page)).toEqual(before);

    await page.mouse.down();
    await page.mouse.move(at.x + 150, at.y + 60, { steps: 6 });
    await page.mouse.up();
    expect(await scrollRange(page)).toEqual(before);
  });

  test("a collapse keeps the size it was zoomed to (AT-I)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, OWNED_CHAIN);
    await page.getByRole("combobox", { name: "Group by" }).selectOption("team");
    const toggle = page.locator("[data-collapse-group]").first();
    await expect(toggle).toBeVisible();

    // Fitted, it stays fitted.
    await toggle.click();
    await expect(card(page, "N0")).toHaveCount(0);
    expect(await transform(page)).toBe(FITTED);
    await toggle.click();
    await expect(card(page, "N0")).toBeVisible();
    expect(await transform(page)).toBe(FITTED);

    // Zoomed in on the toggle, where the collapsed drawing is still on screen.
    const corner = (await toggle.boundingBox())!;
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2);
    await zoomIn(page, 6);
    const zoomed = await drawnScale(page);
    await toggle.click();
    await expect(card(page, "N0")).toHaveCount(0);
    await expect.poll(() => drawnScale(page)).toBeCloseTo(zoomed, 3);
    expect(await transform(page)).not.toBe(FITTED);
  });

  test("a click that moves the mouse a pixel leaves the diagram fitted (AT-I)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, OWNED_CHAIN);
    await page.getByRole("combobox", { name: "Group by" }).selectOption("team");
    const toggle = page.locator("[data-collapse-group]").first();
    await expect(toggle).toBeVisible();
    const box = (await toggle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 1, y);
    await page.mouse.up();
    await expect(card(page, "N0")).toHaveCount(0);
    expect(await transform(page)).toBe(FITTED);
  });

  test("a collapse that leaves nothing on screen shows the whole diagram (AT-I)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, OWNED_CHAIN);
    await page.getByRole("combobox", { name: "Group by" }).selectOption("team");
    await expect(page.locator("[data-collapse-group]").first()).toBeVisible();

    await pointAt(page, "N11");
    await zoomIn(page, 14);
    await page.getByRole("button", { name: /Collapse all/ }).click();
    await expect(card(page, "N0")).toHaveCount(0);
    await expect.poll(() => transform(page)).toBe(FITTED);
  });
});

test.describe("AT-3883 the Relations pill on a zoomed diagram", () => {
  test("stays off a card drawn lower than itself, and comes with the zoom (AT-J)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, chain(12));
    // On the plain part of the card: on its name the browser may send a fresh
    // `mouseover` at the release, which hides a pill that does not come back.
    const at = await pointAt(page, "N5", { x: 0.2, y: 0.5 });
    // The hover is felt (the other edges dim), and the pill stays away.
    await expect(page.locator(".krs-edge[data-edge-from='N8']").first()).toHaveCSS(
      "opacity",
      "0.12",
    );
    await expect(pill(page)).toBeHidden();

    // No pointer move in between: the zoom alone brings it.
    await zoomIn(page, 8);
    await expect(pill(page)).toBeVisible();

    await page.mouse.down();
    await page.mouse.move(at.x + 40, at.y + 30, { steps: 5 });
    await expect(pill(page)).toBeHidden();
    await page.mouse.up();
    await expect(pill(page)).toBeVisible();
  });

  test("lets the wheel through (AT-J)", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, chain(2));
    await pointAt(page, "N1");
    await pill(page).hover();
    await zoomIn(page, 2);
  });

  test("is inside the pane and opens the relations on a card larger than it (AT-K)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, chain(2));
    await pointAt(page, "N1", { x: 0.2, y: 0.5 });
    await zoomIn(page, 16);
    const pane = (await page.locator(".preview-container").boundingBox())!;
    const box = (await pill(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(pane.x);
    expect(box.y).toBeGreaterThanOrEqual(pane.y);
    expect(box.x + box.width).toBeLessThanOrEqual(pane.x + pane.width);
    expect(box.y + box.height).toBeLessThanOrEqual(pane.y + pane.height);

    await pill(page).click();
    await expect(page.locator(".focus-canvas")).toBeVisible();
  });

  test("is inside the pane on a card whose top is all that is left of it (AT-K)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, chain(2));
    const pane = (await page.locator(".preview-container").boundingBox())!;
    const box = await boxOf(page, "N1");
    // At the left, clear of the pill on the card's top right corner.
    const x = box.x + box.width * 0.1;
    await page.mouse.move(x, box.y + 4);
    await page.mouse.down();
    await page.mouse.move(x, pane.y + pane.height - 3, { steps: 8 });
    await page.mouse.up();
    await expect(pill(page)).toBeVisible();
    const drawn = (await pill(page).boundingBox())!;
    expect(drawn.y + drawn.height).toBeLessThanOrEqual(pane.y + pane.height);
    await pill(page).click();
    await expect(page.locator(".focus-canvas")).toBeVisible();
  });

  test("stays on its card when the pane changes size under a still pointer (AT-J)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, chain(2));
    await pointAt(page, "N1");
    await expect(pill(page)).toBeVisible();
    const offset = async () => {
      const box = await boxOf(page, "N1");
      const drawn = (await pill(page).boundingBox())!;
      return Math.round(drawn.y - box.y);
    };
    const onCard = await offset();
    const top = (await boxOf(page, "N1")).y;

    // The card moves by less than half its height, so it stays under the pointer
    // and the browser reports no `mouseover`.
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width, height: height - 40 });
    await expect.poll(async () => (await boxOf(page, "N1")).y).toBeLessThan(top - 10);
    await expect.poll(offset).toBe(onCard);
  });

  test("stays through a resize on the card a drill-down put under the pointer (AT-J)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(
      page,
      opfs,
      `system Shop {
  service Orders {
    domain A { -> B }
    domain B { -> C }
    domain C
  }
}`,
    );
    // Low on the card, where the resize does not bring the pill under the
    // pointer: leaving the pill again would send the `mouseover` this does without.
    await pointAt(page, "Orders", { x: 0.5, y: 0.8 });
    await page.mouse.down();
    await page.mouse.up();
    // B, the middle one, is drawn where Orders was.
    await expect(card(page, "B")).toBeVisible();
    await expect(pill(page)).toBeVisible();
    const top = (await boxOf(page, "B")).y;

    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width, height: height - 20 });
    await expect.poll(async () => (await boxOf(page, "B")).y).not.toBe(top);
    // Two frames: the observer that could hide it has run by then.
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await expect(pill(page)).toBeVisible();
  });

  test("an open Relations canvas keeps the zoom of the diagram under it (AT-N)", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, chain(2));
    await pointAt(page, "N1");
    await zoomIn(page, 3);
    const zoomed = await transform(page);
    await pill(page).click();
    await expect(page.locator(".focus-canvas")).toBeVisible();
    await expect(fitButton(page)).toBeDisabled();
    await page.keyboard.press("Shift+1");
    await page.keyboard.press("Escape");
    await expect(page.locator(".focus-canvas")).toHaveCount(0);
    expect(await transform(page)).toBe(zoomed);

    await fitButton(page).click();
    await expect.poll(() => transform(page)).toBe(FITTED);
  });
});
