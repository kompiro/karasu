import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/serve.js";

/**
 * AT-4480 (`docs/acceptance/4480-serve-documents.md`): `karasu serve` hands over the
 * documents that a model links to. Runs in the `serve` project (`E2E_SERVE=1`), over
 * `fixtures/serve-project/documents/`.
 */
const NOTE = "documents/notes/Orders.md";
const MODEL = readFileSync(
  new URL("../fixtures/serve-project/documents/index.krs", import.meta.url),
  "utf-8",
);

const documentButton = (page: Page, service = "Orders"): Locator =>
  page.locator(
    `.preview-container svg [data-node-path="Documents.${service}"] [data-document-button]`,
  );
const pane = (page: Page): Locator => page.getByRole("complementary", { name: "Document" });

test("a linked document opens, and follows the file on disk without a reload (AT-A)", async ({
  page,
  serveProject,
}) => {
  const watching = page.waitForResponse((res) => res.url().endsWith("/api/watch"));
  await serveProject.open("/documents/index");
  await watching;
  let loads = 0;
  page.on("load", () => loads++);

  await documentButton(page).click();
  await expect(pane(page).getByRole("heading", { name: "Orders note" })).toBeVisible();

  await serveProject.writeFile(NOTE, "# Orders, second edition\n");
  await expect(pane(page).getByRole("heading", { name: "Orders, second edition" })).toBeVisible();

  // A half-edited model keeps the documents of its last valid text.
  await serveProject.writeFile("documents/index.krs", 'system Documents { label "Doc');
  await expect(page.locator(".diagnostics-panel__header")).toHaveAccessibleName(/errors [1-9]/);
  await serveProject.writeFile(NOTE, "# Orders, third edition\n");
  await expect(pane(page).getByRole("heading", { name: "Orders, third edition" })).toBeVisible();
  await serveProject.writeFile("documents/index.krs", MODEL);

  await serveProject.remove(NOTE);
  await expect(pane(page)).toContainText("was not found");
  await expect(documentButton(page)).toHaveCount(0);

  await serveProject.writeFile(NOTE, "# Orders, back again\n");
  await expect(pane(page).getByRole("heading", { name: "Orders, back again" })).toBeVisible();
  await expect(documentButton(page)).toBeVisible();
  expect(loads).toBe(0);
});

test("a document that no model links to does not reach the page (AT-B)", async ({
  page,
  serveProject,
}) => {
  const project = page.waitForResponse((res) => res.url().endsWith("/api/project"));
  await serveProject.open("/documents/index");
  const { files } = (await (await project).json()) as { files: { path: string }[] };
  const paths = files.map((file) => file.path);
  expect(paths).toContain(NOTE);
  expect(paths.filter((path) => path.includes("Private"))).toEqual([]);

  await documentButton(page).click();
  await pane(page).getByText("the private one").click();
  await expect(pane(page)).toContainText("was not found");
});

test("a document without a label is named by its path in the directory (AT-F)", async ({
  page,
  serveProject,
}) => {
  await serveProject.open("/documents/index");
  await documentButton(page, "Mail").click();
  await expect(page.locator(".node-detail-panel").getByRole("button", { name: "📖" })).toHaveText([
    "📖 documents/notes/Orders.md",
    "📖 documents/notes/Mail.md",
  ]);
  // A link out of the directory is a name, even one that spells the app's own mirror.
  await expect(page.locator(".node-detail-panel")).toContainText("Not in this directory");
});
