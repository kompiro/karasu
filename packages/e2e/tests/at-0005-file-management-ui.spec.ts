import type { Page } from "@playwright/test";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";
import { replaceEditorContent } from "../fixtures/editor.js";
import { treeContextMenuAction, treeItem } from "../fixtures/file-tree.js";
import { editorTextbox, pressChord, typeAtEditorEnd } from "../fixtures/keyboard.js";

/**
 * AT-0005: File management UI (FileTree CRUD).
 *
 * Covers the deterministic creation flows, the Esc cancel path, and the
 * context-menu Rename / Delete flows end to end (OPFS + editor):
 *  - Clicking "+File" opens an inline input; Enter creates a `.krs` file
 *  - A name without an extension gets `.krs` appended
 *  - Clicking "+Dir" creates a new directory
 *  - Esc cancels the inline input without creating anything
 *  - Rename moves the file in OPFS and re-selects the open file at its new path
 *  - Delete asks `window.confirm`: accept removes the file and clears the
 *    editor, dismiss leaves everything in place
 *  - Clicking the open file keeps an edit whose save has not committed (#3626)
 *  - A file left and opened again keeps such an edit too (#4057)
 *  - Creating or renaming onto a taken name is refused in place (#4058)
 *  - Renaming a folder into itself is refused in place (#4081)
 *  - The open file follows its folder's rename, and its delete clears the
 *    editor (#4082)
 *  - Open folders stay open when files in them are saved or renamed (#4084)
 *
 * Out of scope:
 *  - `.krs.style` extension preservation (unit: `useFileTreeOps.test.ts`).
 */

const INDEX_KRS = 'system "Index Content" {}\n';
const OTHER_KRS = 'system "Other Content" {}\n';

async function seedTwoFiles(opfs: OpfsFixture) {
  await opfs.seed({
    projects: [
      { id: "files", name: "Files", files: { "index.krs": INDEX_KRS, "other.krs": OTHER_KRS } },
    ],
    lastProjectId: "files",
  });
  await opfs.gotoApp();
}

/**
 * OPFS commits a write on close(), so holding close() keeps a save from
 * committing for as long as the test needs.
 */
async function holdableWrites(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { holdWrites: () => void; releaseWrites: () => void };
    let gate = Promise.resolve();
    w.holdWrites = () => {
      gate = new Promise((resolve) => {
        w.releaseWrites = resolve;
      });
    };
    const close = FileSystemWritableFileStream.prototype.close;
    FileSystemWritableFileStream.prototype.close = async function () {
      await gate;
      return close.call(this);
    };
  });
}
const holdWrites = (page: Page) =>
  page.evaluate(() => (window as unknown as { holdWrites: () => void }).holdWrites());
const releaseWrites = (page: Page) =>
  page.evaluate(() => (window as unknown as { releaseWrites: () => void }).releaseWrites());

test.describe("AT-0005 File management UI", () => {
  test("header +File button creates a new .krs file (AC-1)", async ({ page, opfs }) => {
    await opfs.reset();
    await opfs.gotoApp();

    await page.getByRole("button", { name: "+File" }).click();

    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await expect(input).toBeVisible();
    await input.fill("e2e-scratch");
    await input.press("Enter");

    // The extension-less name gets `.krs` appended and the file appears
    // in the tree.
    const newItem = page
      .locator(".file-tree-item", { has: page.locator("text=e2e-scratch.krs") })
      .first();
    await expect(newItem).toBeVisible();
  });

  test("header +Dir button creates a new directory (AC-1)", async ({ page, opfs }) => {
    await opfs.reset();
    await opfs.gotoApp();

    await page.getByRole("button", { name: "+Dir" }).click();

    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await expect(input).toBeVisible();
    await input.fill("e2e-scratch-dir");
    await input.press("Enter");

    const newItem = page
      .locator(".file-tree-item", { has: page.locator("text=e2e-scratch-dir") })
      .first();
    await expect(newItem).toBeVisible();
  });

  test("Esc cancels the inline input without creating an entry (AC-1)", async ({ page, opfs }) => {
    await opfs.reset();
    await opfs.gotoApp();

    await page.getByRole("button", { name: "+File" }).click();
    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await expect(input).toBeVisible();
    await input.fill("never-created");
    await input.press("Escape");

    await expect(input).toHaveCount(0);
    await expect(page.locator(".file-tree-item", { hasText: "never-created" })).toHaveCount(0);
  });

  test("context menu Rename moves the open file and re-selects it (AC-3 / AC-6)", async ({
    page,
    opfs,
  }) => {
    await seedTwoFiles(opfs);
    await expect(treeItem(page, "index.krs")).toHaveClass(/file-tree-item-selected/);

    await treeContextMenuAction(page, "index.krs", "Rename");
    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await expect(input).toHaveValue("index.krs");
    await input.fill("main.krs");
    await input.press("Enter");

    await expect(treeItem(page, "main.krs")).toHaveCount(1);
    await expect(treeItem(page, "index.krs")).toHaveCount(0);
    await expect.poll(() => opfs.read("/projects/files/main.krs")).toBe(INDEX_KRS);
    await expect.poll(() => opfs.read("/projects/files/index.krs")).toBeNull();

    // The renamed file was open, so the editor follows it to the new path.
    // Showing the same text is not enough (it showed it before the rename):
    // an edit must autosave to main.krs and must not resurrect index.krs.
    await expect(treeItem(page, "main.krs")).toHaveClass(/file-tree-item-selected/);
    await replaceEditorContent(page, 'system "Edited After Rename" {}\n');
    await expect
      .poll(() => opfs.read("/projects/files/main.krs"))
      .toContain('system "Edited After Rename"');
    expect(await opfs.read("/projects/files/index.krs")).toBeNull();
  });

  test("context menu Delete removes the file once the confirm is accepted (AC-4 / AC-6)", async ({
    page,
    opfs,
  }) => {
    await seedTwoFiles(opfs);
    const editor = page.locator(".monaco-editor");
    await expect(editor).toContainText("Index Content");

    let message = "";
    page.once("dialog", (d) => {
      message = d.message();
      void d.accept();
    });
    await treeContextMenuAction(page, "index.krs", "Delete");

    await expect(treeItem(page, "index.krs")).toHaveCount(0);
    await expect(treeItem(page, "other.krs")).toHaveCount(1);
    expect(message).toContain("index.krs");
    // The deleted file was open, so the editor is cleared.
    await expect(editor).not.toContainText("Index Content");

    await expect.poll(() => opfs.read("/projects/files/index.krs")).toBeNull();
    expect(await opfs.read("/projects/files/other.krs")).toBe(OTHER_KRS);
  });

  test("context menu Delete keeps the file when the confirm is dismissed (AC-4)", async ({
    page,
    opfs,
  }) => {
    await seedTwoFiles(opfs);

    let dialogSeen = false;
    page.once("dialog", (d) => {
      dialogSeen = true;
      void d.dismiss();
    });
    await treeContextMenuAction(page, "other.krs", "Delete");

    await expect.poll(() => dialogSeen).toBe(true);

    // "Still there" right after the dismiss would also hold for a delete that
    // runs a moment later. Accept a second delete and wait for it to finish
    // in the tree and in OPFS, which gives a stray delete of other.krs, started
    // earlier, a full round trip to land.
    page.once("dialog", (d) => void d.accept());
    await treeContextMenuAction(page, "index.krs", "Delete");
    await expect(treeItem(page, "index.krs")).toHaveCount(0);
    await expect.poll(() => opfs.read("/projects/files/index.krs")).toBeNull();

    await expect(treeItem(page, "other.krs")).toHaveCount(1);
    expect(await opfs.read("/projects/files/other.krs")).toBe(OTHER_KRS);
  });

  test("+File with a taken name keeps the file and the input (AC-8)", async ({ page, opfs }) => {
    await seedTwoFiles(opfs);
    const editor = page.locator(".monaco-editor .view-lines").first();
    await expect(editor).toContainText("Index Content");

    await page.getByRole("button", { name: "+File" }).click();
    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await input.fill("index");
    await input.press("Enter");

    const message = page.locator(".file-tree").getByRole("alert");
    await expect(message).toHaveText('"index.krs" already exists. Choose another name.');
    await expect(input).toHaveValue("index");
    expect(await opfs.read("/projects/files/index.krs")).toBe(INDEX_KRS);
    await expect(editor).toContainText("Index Content");

    // Leaving with the refused name closes the input, and the click lands on
    // the row it was on when pressed.
    await treeItem(page, "other.krs").click({ delay: 150 });
    await expect(input).toHaveCount(0);
    await expect(treeItem(page, "other.krs")).toHaveClass(/file-tree-item-selected/);
    await expect(editor).toContainText("Other Content");

    // Leaving submits too, and a refusal puts the visitor back in the input.
    await page.getByRole("button", { name: "+File" }).click();
    await input.fill("index");
    await page.locator(".preview-container").click();
    await expect(message).toBeVisible();
    await expect(input).toBeFocused();

    // Another name goes through, and by then a write to index.krs would have landed.
    await input.fill("index2");
    await input.press("Enter");
    await expect(input).toHaveCount(0);
    await expect(treeItem(page, "index2.krs")).toHaveClass(/file-tree-item-selected/);
    expect(await opfs.read("/projects/files/index2.krs")).toBe("");
    expect(await opfs.read("/projects/files/index.krs")).toBe(INDEX_KRS);
  });

  test("a name refused behind the command palette does not stay open (AC-8)", async ({
    page,
    opfs,
  }) => {
    await seedTwoFiles(opfs);
    await page.getByRole("button", { name: "+File" }).click();
    const input = page.locator(".file-tree-inline-input");
    await input.fill("index");
    // Opening the palette takes the focus, which submits the name, and its
    // focus trap keeps the refusal from taking the focus back.
    await pressChord(page, "Shift+P");
    await expect(page.getByRole("dialog", { name: "Command Palette" })).toBeVisible();
    await expect(input).toHaveCount(0);
    expect(await opfs.read("/projects/files/index.krs")).toBe(INDEX_KRS);
  });

  test.describe("with a touch screen", () => {
    test.use({ hasTouch: true });

    test("a tap that leaves a refused name opens the file it was on (AC-8)", async ({
      page,
      opfs,
    }) => {
      await seedTwoFiles(opfs);
      await page.getByRole("button", { name: "+File" }).click();
      const input = page.getByRole("textbox", { name: "Name", exact: true });
      await input.fill("index");
      await input.press("Enter");
      await expect(page.locator(".file-tree").getByRole("alert")).toBeVisible();

      await treeItem(page, "other.krs").tap();
      await expect(input).toHaveCount(0);
      await expect(treeItem(page, "other.krs")).toHaveClass(/file-tree-item-selected/);
    });
  });

  test("Rename onto a taken name keeps both files, and both folders (AC-8)", async ({
    page,
    opfs,
  }) => {
    const files = {
      "index.krs": INDEX_KRS,
      "other.krs": OTHER_KRS,
      "lib/a.krs": "// lib a",
      "src/a.krs": "// src a",
      "src/b.krs": "// src b",
    };
    await opfs.seed({
      projects: [{ id: "files", name: "Files", files }],
      lastProjectId: "files",
    });
    await opfs.gotoApp();

    const input = page.getByRole("textbox", { name: "Name", exact: true });
    const message = page.locator(".file-tree").getByRole("alert");
    for (const [from, to] of [
      ["other.krs", "index.krs"],
      ["src", "lib"],
    ]) {
      await treeContextMenuAction(page, from, "Rename");
      await expect(input).toHaveValue(from);
      await input.fill(to);
      await input.press("Enter");
      await expect(message).toHaveText(`"${to}" already exists. Choose another name.`);
      await input.press("Escape");
      await expect(input).toHaveCount(0);
      await expect(treeItem(page, from)).toHaveCount(1);
    }

    for (const [path, content] of Object.entries(files)) {
      expect(await opfs.read(`/projects/files/${path}`), path).toBe(content);
    }
    expect(await opfs.read("/projects/files/lib/b.krs")).toBeNull();
  });

  test("Rename of a folder into itself is refused, and its open file follows a rename (AC-9 / AC-10)", async ({
    page,
    opfs,
  }) => {
    await opfs.seed({
      projects: [
        {
          id: "files",
          name: "Files",
          files: { "index.krs": INDEX_KRS, "src/a.krs": OTHER_KRS, "src2/b.krs": "// src2 b" },
        },
      ],
      lastProjectId: "files",
    });
    await opfs.gotoApp();
    await treeItem(page, "src").click();
    await treeItem(page, "a.krs").click();
    const editor = page.locator(".monaco-editor .view-lines").first();
    await expect(editor).toContainText("Other Content");

    await treeContextMenuAction(page, "src", "Rename");
    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await input.fill("src/x");
    await input.press("Enter");
    await expect(page.locator(".file-tree").getByRole("alert")).toHaveText(
      '"src" cannot be moved into itself. Choose another name.',
    );

    await input.fill("lib");
    await input.press("Enter");
    await expect(treeItem(page, "lib")).toHaveCount(1);
    await expect(treeItem(page, "src")).toHaveCount(0);
    // The folder stays open under its new name, with the file still selected.
    await expect(treeItem(page, "a.krs")).toHaveClass(/file-tree-item-selected/);

    // An edit saves to the new path, does not bring `src` back, and closes
    // neither folder.
    await treeItem(page, "src2").click();
    await expect(treeItem(page, "b.krs")).toHaveCount(1);
    await replaceEditorContent(page, 'system "Edited After Rename" {}\n');
    await expect
      .poll(() => opfs.read("/projects/files/lib/a.krs"))
      .toContain('system "Edited After Rename"');
    expect(await opfs.read("/projects/files/src/a.krs")).toBeNull();
    await expect(treeItem(page, "src")).toHaveCount(0);
    await expect(treeItem(page, "a.krs")).toHaveCount(1);
    await expect(treeItem(page, "b.krs")).toHaveCount(1);
  });

  test("text typed while the folder is being renamed is kept and saved (AC-3)", async ({
    page,
    opfs,
  }) => {
    const files = { "index.krs": INDEX_KRS, "src/a.krs": "// a", "src/z.krs": OTHER_KRS };
    await opfs.seed({ projects: [{ id: "files", name: "Files", files }], lastProjectId: "files" });
    await opfs.gotoApp();
    // A rename copies first. Holding the copy of `z.krs` leaves the time to type
    // that a folder with many files gives.
    await page.evaluate(() => {
      const w = window as unknown as { copyAsked: boolean; releaseCopy: () => void };
      const getFileHandle = FileSystemDirectoryHandle.prototype.getFileHandle;
      FileSystemDirectoryHandle.prototype.getFileHandle = async function (name, options) {
        if (name === "z.krs" && options?.create) {
          await new Promise<void>((resolve) => {
            w.releaseCopy = resolve;
            w.copyAsked = true;
          });
        }
        return getFileHandle.call(this, name, options);
      };
    });
    await treeItem(page, "src").click();
    await treeItem(page, "a.krs").click();
    const editor = page.locator(".monaco-editor .view-lines").first();
    await expect(editor).toContainText("// a");

    await treeContextMenuAction(page, "src", "Rename");
    const input = page.getByRole("textbox", { name: "Name", exact: true });
    await input.fill("lib");
    await input.press("Enter");
    await page.waitForFunction(() => (window as unknown as { copyAsked: boolean }).copyAsked);
    expect(await opfs.read("/projects/files/lib/a.krs")).toBe("// a");

    // The rename ends while the keys are still coming.
    const typed = " typed while the folder moves".repeat(2);
    const typing = typeAtEditorEnd(page, typed, 30);
    await expect(editor).toContainText("// a typed wh");
    await page.evaluate(() => (window as unknown as { releaseCopy: () => void }).releaseCopy());
    await typing;

    await expect(treeItem(page, "src")).toHaveCount(0);
    await expect(editor).toContainText(`// a${typed}`);
    await expect.poll(() => opfs.read("/projects/files/lib/a.krs")).toBe(`// a${typed}`);
    expect(await opfs.read("/projects/files/src/a.krs")).toBeNull();
  });

  test("a store that fails says so, and keeps the name free for a retry (AC-11)", async ({
    page,
    opfs,
  }) => {
    await seedTwoFiles(opfs);
    await opfs.gotoApp();
    await expect(treeItem(page, "index.krs")).toHaveCount(1);
    await page.evaluate(() => {
      const getFileHandle = FileSystemDirectoryHandle.prototype.getFileHandle;
      let failed = false;
      FileSystemDirectoryHandle.prototype.getFileHandle = async function (name, options) {
        if (name === "fresh.krs" && !failed) {
          failed = true;
          throw new DOMException("the store failed", "InvalidStateError");
        }
        return getFileHandle.call(this, name, options);
      };
    });
    const input = page.getByRole("textbox", { name: "Name", exact: true });

    await page.getByRole("button", { name: "+File" }).click();
    await input.fill("fresh");
    await input.press("Enter");
    await expect(page.getByText('⚠ Failed to create "fresh": the store failed')).toBeVisible();
    await expect(input).toHaveCount(0);
    expect(await opfs.read("/projects/files/fresh.krs")).toBeNull();

    await page.getByRole("button", { name: "+File" }).click();
    await input.fill("fresh");
    await input.press("Enter");
    await expect(treeItem(page, "fresh.krs")).toHaveCount(1);
  });

  test("Delete of a folder clears the editor when the open file was in it (AC-4)", async ({
    page,
    opfs,
  }) => {
    await opfs.seed({
      projects: [
        {
          id: "files",
          name: "Files",
          files: { "index.krs": INDEX_KRS, "src/a.krs": OTHER_KRS, "src2/b.krs": OTHER_KRS },
        },
      ],
      lastProjectId: "files",
    });
    await opfs.gotoApp();
    const editor = page.locator(".monaco-editor .view-lines").first();

    // The folder next to it, whose name starts the same, takes nothing along.
    await treeItem(page, "src2").click();
    await treeItem(page, "b.krs").click();
    await expect(editor).toContainText("Other Content");
    page.once("dialog", (d) => void d.accept());
    await treeContextMenuAction(page, "src", "Delete");
    await expect(treeItem(page, "src")).toHaveCount(0);
    await expect(treeItem(page, "b.krs")).toHaveClass(/file-tree-item-selected/);
    await expect(editor).toContainText("Other Content");

    page.once("dialog", (d) => void d.accept());
    await treeContextMenuAction(page, "src2", "Delete");
    await expect(treeItem(page, "src2")).toHaveCount(0);
    await expect(editor).not.toContainText("Other Content");
    expect(await opfs.read("/projects/files/src2/b.krs")).toBeNull();
  });

  test("clicking the open file keeps an edit that is still being saved (AC-7)", async ({
    page,
    opfs,
  }) => {
    const indexKrs = `${INDEX_KRS}organization "Org" { team T {} }\n`;
    await opfs.seed({
      projects: [{ id: "files", name: "Files", files: { "index.krs": indexKrs } }],
      lastProjectId: "files",
    });
    await holdableWrites(page);
    await opfs.gotoApp();
    const editor = page.locator(".monaco-editor .view-lines").first();
    await expect(editor).toContainText("Index Content");

    await holdWrites(page);
    await replaceEditorContent(page, `${indexKrs}// first`);
    await expect(editor).toContainText("// first");
    expect(await opfs.read("/projects/files/index.krs")).toBe(indexKrs);

    // The click resets the view in the same update that used to put the older
    // content in the buffer, so the tab shows when the click has been handled.
    const orgTab = page.getByRole("tab", { name: /Org$/ });
    await orgTab.click();
    await expect(orgTab).toHaveAttribute("aria-selected", "true");
    await treeItem(page, "index.krs").click();
    await expect(page.getByRole("tab", { name: /System$/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(editor).toContainText("// first");

    // One more key, then let every save commit: the disk ends with both edits.
    const textbox = editorTextbox(page);
    await textbox.press("Control+End");
    await textbox.press("x");
    await expect(editor).toContainText("// firstx");
    await releaseWrites(page);
    await expect.poll(() => opfs.read("/projects/files/index.krs")).toContain("// firstx");
  });

  test("a file left a moment ago opens with the edit that is still being saved (AC-7)", async ({
    page,
    opfs,
  }) => {
    await holdableWrites(page);
    await seedTwoFiles(opfs);
    const editor = page.locator(".monaco-editor .view-lines").first();
    await expect(editor).toContainText("Index Content");

    await holdWrites(page);
    await replaceEditorContent(page, `${INDEX_KRS}// first`);
    await expect(editor).toContainText("// first");
    await treeItem(page, "other.krs").click();
    await expect(editor).toContainText("Other Content");
    expect(await opfs.read("/projects/files/index.krs")).toBe(INDEX_KRS);

    // Opening it again waits for the save, so the content from before the edit
    // never shows. Reading that content took a few milliseconds.
    await treeItem(page, "index.krs").click();
    await page.waitForTimeout(500);
    await expect(editor).toContainText("Other Content");
    await releaseWrites(page);
    await expect(editor).toContainText("// first");

    const textbox = editorTextbox(page);
    await textbox.press("Control+End");
    await textbox.press("x");
    await expect.poll(() => opfs.read("/projects/files/index.krs")).toContain("// firstx");
    expect(await opfs.read("/projects/files/other.krs")).toBe(OTHER_KRS);
  });
});
