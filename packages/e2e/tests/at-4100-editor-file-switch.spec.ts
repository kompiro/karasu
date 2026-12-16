import type { Page } from "@playwright/test";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";
import { treeContextMenuAction, treeItem } from "../fixtures/file-tree.js";
import { focusEditor, typeAtEditorEnd } from "../fixtures/keyboard.js";

/**
 * AT-4100: what the editor holds for one file never reaches another one.
 *
 * Runs against the real Monaco, because both losses came from what it keeps
 * between files: the undo stack (#4100) and an IME composition (#4101).
 * `EditorPane.test.tsx` covers the same wiring with Monaco mocked.
 */

const INDEX = 'system "Index Content" {}';
const OTHER = 'system "Other Content" {}';
const INDEX_PATH = "/projects/files/index.krs";
const OTHER_PATH = "/projects/files/other.krs";

const viewLines = (page: Page) => page.locator(".monaco-editor .view-lines").first();

async function openIndex(page: Page, opfs: OpfsFixture) {
  await opfs.seed({
    projects: [{ id: "files", name: "Files", files: { "index.krs": INDEX, "other.krs": OTHER } }],
    lastProjectId: "files",
  });
  await opfs.gotoApp();
  await expect(viewLines(page)).toContainText("Index Content");
}

async function openFile(page: Page, name: string, shows: string) {
  await treeItem(page, name).click();
  await expect(viewLines(page)).toContainText(shows);
}

/**
 * Undo `times` times, then type `mark` at the end. The mark is there to wait on:
 * an undo that does nothing shows nothing, and once the mark is on disk, a save
 * the undo asked for before it is there too.
 */
async function undoThenType(page: Page, times: number, mark: string) {
  await focusEditor(page);
  for (let i = 0; i < times; i++) await page.keyboard.press("ControlOrMeta+Z");
  await typeAtEditorEnd(page, mark, 0);
}

/** Composes in index.krs while other.krs opens, then types in other.krs: each file gets its own. */
async function composeWhileNextFileOpens(page: Page, opfs: OpfsFixture) {
  // Holds the read of other.krs, so that typing goes on in index.krs meanwhile.
  await page.addInitScript(() => {
    const w = window as unknown as { releaseRead: () => void };
    const gate = new Promise<void>((resolve) => {
      w.releaseRead = resolve;
    });
    const getFile = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      if (this.name === "other.krs") await gate;
      return getFile.call(this);
    };
  });
  await openIndex(page, opfs);
  await treeItem(page, "other.krs").click();
  await focusEditor(page);
  await page.keyboard.press("ControlOrMeta+End");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "に", selectionStart: 1, selectionEnd: 1 });
  await expect(viewLines(page)).toContainText("に");
  await page.evaluate(() => (window as unknown as { releaseRead: () => void }).releaseRead());
  await expect(viewLines(page)).toContainText("Other Content");

  // Typing goes on in the file now open, and is saved there.
  await typeAtEditorEnd(page, "1", 0);
  await expect.poll(() => opfs.read(OTHER_PATH)).toBe(`${OTHER}1`);
  await expect.poll(() => opfs.read(INDEX_PATH)).toBe(`${INDEX}に`);
}

/** Renames other.krs while it is being composed in: the text stays, and is saved to the new name. */
async function composeWhileFileIsRenamed(page: Page, opfs: OpfsFixture) {
  await openIndex(page, opfs);
  await openFile(page, "other.krs", "Other Content");
  // Holds the write under the new name, so that typing goes on meanwhile.
  await page.evaluate(() => {
    const w = window as unknown as { renameAsked: boolean; releaseRename: () => void };
    const getFileHandle = FileSystemDirectoryHandle.prototype.getFileHandle;
    FileSystemDirectoryHandle.prototype.getFileHandle = async function (name, options) {
      if (name === "moved.krs" && options?.create && !w.renameAsked) {
        await new Promise<void>((resolve) => {
          w.releaseRename = resolve;
          w.renameAsked = true;
        });
      }
      return getFileHandle.call(this, name, options);
    };
  });
  await treeContextMenuAction(page, "other.krs", "Rename");
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  await name.fill("moved.krs");
  await name.press("Enter");
  await page.waitForFunction(() => (window as unknown as { renameAsked: boolean }).renameAsked);

  await focusEditor(page);
  await page.keyboard.press("ControlOrMeta+End");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "に", selectionStart: 1, selectionEnd: 1 });
  await expect(viewLines(page)).toContainText("に");
  await page.evaluate(() => (window as unknown as { releaseRename: () => void }).releaseRename());
  await expect(treeItem(page, "moved.krs")).toHaveClass(/file-tree-item-selected/);
  await expect(treeItem(page, "other.krs")).toHaveCount(0);

  await cdp.send("Input.insertText", { text: "に" });
  await typeAtEditorEnd(page, "1", 0);
  await expect(viewLines(page)).toContainText(`${OTHER}に1`);
  await expect.poll(() => opfs.read("/projects/files/moved.krs")).toBe(`${OTHER}に1`);
  expect(await opfs.read(OTHER_PATH)).toBeNull();
}

test.describe("AT-4100 switching files in the editor", () => {
  test("undo after opening a file reaches neither the last file's content nor its edits (AT-A, AT-B)", async ({
    page,
    opfs,
  }) => {
    await openIndex(page, opfs);
    await typeAtEditorEnd(page, "1", 0);
    await expect.poll(() => opfs.read(INDEX_PATH)).toBe(`${INDEX}1`);

    await openFile(page, "other.krs", "Other Content");
    await undoThenType(page, 3, "2");
    await expect.poll(() => opfs.read(OTHER_PATH)).toBe(`${OTHER}2`);

    // Back to the first file: undo takes back what was typed in it, and stops there.
    await openFile(page, "index.krs", "Index Content");
    await undoThenType(page, 3, "3");
    await expect.poll(() => opfs.read(INDEX_PATH)).toBe(`${INDEX}3`);
    expect(await opfs.read(OTHER_PATH)).toBe(`${OTHER}2`);
  });

  test("undo does not bring back the content a renamed or deleted file had (AT-C, AT-D)", async ({
    page,
    opfs,
  }) => {
    await openIndex(page, opfs);
    await openFile(page, "other.krs", "Other Content");
    const name = page.getByRole("textbox", { name: "Name", exact: true });
    const createOther = async () => {
      await page.getByRole("button", { name: "+File" }).click();
      await name.fill("other.krs");
      await name.press("Enter");
      await expect(treeItem(page, "other.krs")).toHaveClass(/file-tree-item-selected/);
      await expect(viewLines(page)).toHaveText("");
    };

    // Renamed: undo takes back what was typed before the rename, and stops there.
    await typeAtEditorEnd(page, "0", 0);
    await expect.poll(() => opfs.read(OTHER_PATH)).toBe(`${OTHER}0`);
    await treeContextMenuAction(page, "other.krs", "Rename");
    await name.fill("moved.krs");
    await name.press("Enter");
    await expect(treeItem(page, "moved.krs")).toHaveClass(/file-tree-item-selected/);
    await undoThenType(page, 3, "1");
    await expect.poll(() => opfs.read("/projects/files/moved.krs")).toBe(`${OTHER}1`);
    // The name is free again, and a new file takes it.
    await createOther();
    await undoThenType(page, 3, "2");
    await expect.poll(() => opfs.read(OTHER_PATH)).toBe("2");

    // Deleted while open, then created again.
    page.once("dialog", (d) => void d.accept());
    await treeContextMenuAction(page, "other.krs", "Delete");
    await expect(treeItem(page, "other.krs")).toHaveCount(0);
    await createOther();
    await undoThenType(page, 3, "3");
    await expect.poll(() => opfs.read(OTHER_PATH)).toBe("3");
  });

  test("a composition open while the next file opens stays in the file it was typed in (AT-E, AT-F)", async ({
    page,
    opfs,
  }) => {
    await composeWhileNextFileOpens(page, opfs);
  });

  test("a composition stays in its file where Monaco types into a textarea (AT-E, AT-F)", async ({
    page,
    opfs,
  }) => {
    // Firefox and Safari have no EditContext, and Monaco then uses a textarea.
    await page.addInitScript(() => Reflect.deleteProperty(window, "EditContext"));
    await composeWhileNextFileOpens(page, opfs);
    await expect(page.locator(".monaco-editor textarea.inputarea")).toHaveCount(1);
  });

  test("a composition goes on while its file is renamed, and is saved to the new name (AT-H)", async ({
    page,
    opfs,
  }) => {
    await composeWhileFileIsRenamed(page, opfs);
  });

  test("a composition goes on through a rename where Monaco types into a textarea (AT-H)", async ({
    page,
    opfs,
  }) => {
    await page.addInitScript(() => Reflect.deleteProperty(window, "EditContext"));
    await composeWhileFileIsRenamed(page, opfs);
    await expect(page.locator(".monaco-editor textarea.inputarea")).toHaveCount(1);
  });
});
