import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";
import { diagnosticsHeader, openDiagnostics, replaceEditorContent } from "../fixtures/editor.js";
import { openViewTab } from "../fixtures/tabs.js";

/**
 * AT-3179: every finding is in one list under the diagram, and nothing covers
 * the diagram. Whether the list is open is decided when a model opens, so an
 * error typed later does not resize the diagram.
 *
 * `DiagnosticsPanel.test.tsx` fences the starting state for each severity; this
 * spec reads it from a real compile of a real project, and measures the layout,
 * which jsdom does not have. `useSystemView` and the panel meet only here: the
 * first render has no compile result, and the starting state must wait for it.
 */

/** Raises `domain-dispersal`, an info note, and nothing else. */
const INFO_KRS = `system Shop {
  service Web { domain Order {} }
  service Batch { domain Order {} }
}
`;
/** Raises `unassigned-service`, a warning. */
const WARNING_KRS = `service Standalone {}
`;
const CLEAN_KRS = `system Clean {
  service Api {}
}
`;
const MANY_WARNINGS_KRS = "ABCDE".replace(/./g, "service $& {}\n");
const ERROR_KRS = INFO_KRS.trimEnd().replace(/\}$/, "");

test.describe("AT-3179 Diagnostics under the diagram", () => {
  test("a model with only info notes starts closed, and opening the list leaves the diagram uncovered", async ({
    page,
    opfs,
  }) => {
    await bootProjectApp(page, opfs, INFO_KRS);
    const header = diagnosticsHeader(page);
    await expect(header).toHaveAccessibleName("Diagnostics: errors 0, warnings 0, info 1");
    await expect(header).toHaveAttribute("aria-expanded", "false");

    const panel = await openDiagnostics(page);
    await expect(panel).toContainText(/Domain "Order" appears under multiple services/);
    const canvas = (await page.locator(".preview-container").boundingBox())!;
    const list = (await panel.boundingBox())!;
    expect(list.y).toBeGreaterThanOrEqual(canvas.y + canvas.height);
  });

  test("a model with a warning starts open", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, WARNING_KRS);
    await expect(diagnosticsHeader(page)).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".diagnostics-panel__item--warning")).toHaveCount(1);
  });

  test("an error typed later is counted without resizing the diagram", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, INFO_KRS);
    const header = diagnosticsHeader(page);
    await expect(header).toHaveAttribute("aria-expanded", "false");
    const canvas = page.locator(".preview-container");
    const before = await canvas.boundingBox();

    await replaceEditorContent(page, ERROR_KRS);
    await expect(header).toHaveAccessibleName(/errors 1,/);
    await expect(header).toHaveAttribute("aria-expanded", "false");
    expect(await canvas.boundingBox()).toEqual(before);

    // Nor does fixing it.
    await replaceEditorContent(page, INFO_KRS);
    await expect(header).toHaveAccessibleName(/errors 0,/);
    expect(await canvas.boundingBox()).toEqual(before);
  });

  test("the diagram keeps its size when the list is open", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, WARNING_KRS);
    const header = diagnosticsHeader(page);
    await expect(header).toHaveAttribute("aria-expanded", "true");
    const canvas = page.locator(".preview-container");
    const before = await canvas.boundingBox();

    await replaceEditorContent(page, `${WARNING_KRS}user Customer {}\n`);
    await expect(header).toHaveAccessibleName(/errors 1,/);
    expect(await canvas.boundingBox()).toEqual(before);

    await replaceEditorContent(page, INFO_KRS);
    await expect(header).toHaveAccessibleName(/errors 0, warnings 0, info 1$/);
    expect(await canvas.boundingBox()).toEqual(before);

    // Hidden while there is nothing to list, and back at the same height.
    await replaceEditorContent(page, CLEAN_KRS);
    await expect(header).toHaveCount(0);
    await replaceEditorContent(page, MANY_WARNINGS_KRS);
    await expect(header).toHaveAccessibleName(/warnings 5,/);
    expect(await canvas.boundingBox()).toEqual(before);
  });

  test("an open list keeps its height across the CRUD tab", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, WARNING_KRS);
    const header = diagnosticsHeader(page);
    await expect(header).toHaveAttribute("aria-expanded", "true");
    const list = page.locator(".diagnostics-panel__list");
    const row = page.locator(".diagnostics-panel__item--warning").first();
    const before = (await list.boundingBox())!;
    const rowHeight = (await row.boundingBox())!.height;
    expect(before.height).toBeGreaterThan(rowHeight);
    const visitCrud = async () => {
      await openViewTab(page, "CRUD");
      await expect(page.locator(".preview-container")).toHaveCount(0);
      await openViewTab(page, "System");
      await expect(page.locator(".preview-container svg").first()).toBeVisible();
    };

    // Coming back while the panel is hidden mounts the list without a layout.
    await replaceEditorContent(page, CLEAN_KRS);
    await expect(header).toHaveCount(0);
    await visitCrud();
    await expect(header).toHaveCount(0);
    await replaceEditorContent(page, WARNING_KRS);
    await expect(header).toHaveAttribute("aria-expanded", "true");
    expect(await list.boundingBox()).toEqual(before);
    await expect(row).toBeInViewport({ ratio: 1 });

    // Findings that came meanwhile scroll inside the list, as they do while typing.
    await replaceEditorContent(page, MANY_WARNINGS_KRS);
    await expect(header).toHaveAccessibleName(/warnings 5,/);
    await visitCrud();
    await expect(header).toHaveAccessibleName(/warnings 5,/);
    expect(await list.boundingBox()).toEqual(before);
  });

  test("a model without findings gives the diagram the whole height", async ({ page, opfs }) => {
    await bootProjectApp(page, opfs, CLEAN_KRS);
    const canvas = page.locator(".preview-container");
    await expect(canvas.locator("svg").first()).toContainText("Api");
    const header = diagnosticsHeader(page);
    await expect(header).toHaveCount(0);
    const before = (await canvas.boundingBox())!;

    // The first finding adds the header, closed, and takes only its height.
    await replaceEditorContent(page, CLEAN_KRS.trimEnd().replace(/\}$/, ""));
    await expect(header).toHaveAccessibleName(/errors 1,/);
    await expect(header).toHaveAttribute("aria-expanded", "false");
    const panel = (await page.locator(".diagnostics-panel").boundingBox())!;
    expect((await canvas.boundingBox())!.height).toBeCloseTo(before.height - panel.height, 0);

    await replaceEditorContent(page, CLEAN_KRS);
    await expect(header).toHaveCount(0);
    expect(await canvas.boundingBox()).toEqual(before);
  });

  test("opening another project decides again", async ({ page, opfs }) => {
    await opfs.seed({
      projects: [
        { id: "info", name: "Info", files: { "index.krs": INFO_KRS } },
        { id: "warn", name: "Warn", files: { "index.krs": WARNING_KRS } },
        { id: "many", name: "Many", files: { "index.krs": MANY_WARNINGS_KRS } },
      ],
      lastProjectId: "info",
    });
    await opfs.gotoApp();
    const header = diagnosticsHeader(page);
    await expect(header).toHaveAttribute("aria-expanded", "false");

    const projects = page.locator(".project-selector select.project-selector-dropdown");
    await projects.selectOption("warn");
    await expect(header).toHaveAttribute("aria-expanded", "true");
    // An open list takes the height of the new model's findings.
    const list = page.locator(".diagnostics-panel__list");
    const heightOf = async () => (await list.boundingBox())?.height ?? 0;
    const before = await heightOf();
    await projects.selectOption("many");
    await expect(header).toHaveAccessibleName(/warnings 5,/);
    expect(await heightOf()).toBeGreaterThan(before);
    await projects.selectOption("info");
    await expect(header).toHaveAccessibleName(/info 1$/);
    await expect(header).toHaveAttribute("aria-expanded", "false");
  });
});
