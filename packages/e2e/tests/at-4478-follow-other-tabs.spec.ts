import type { Page } from "@playwright/test";
import { treeContextMenuAction, treeItem } from "../fixtures/file-tree.js";
import { pasteAtEditorEnd, typeAtEditorEnd } from "../fixtures/keyboard.js";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";

/**
 * AT-4478: a tab follows what another tab writes.
 *
 * `page` is the tab that is looked at and `other` the one that writes. Nothing is
 * pressed in `page` before an assertion, unless the test says so: before #4478 one
 * key brought the diagram up to date, or made a deleted file again.
 */

const ROOT = "/projects/shop";
const INDEX = `import { Cart } from "./parts/cart.krs"
@import "index.krs.style"

system Shop {
  service Web {}
}
`;
const CART = "system Cart {\n  service Basket {}\n}\n";
const FILES: Record<string, string> = {
  "index.krs": INDEX,
  "index.krs.style": "",
  "old.krs": "system Shop {\n  service Web {}\n  service Gone {}\n}\n",
  // Nothing imports it, so the diagram of index.krs can be drawn without it.
  "extra/solo.krs": "system Solo {}\n",
  "parts/cart.krs": CART,
  "parts/pay.krs": "system Pay {}\n",
  "parts/tea.krs": "system Tea {}\n",
};
const SHOP = { id: "shop", name: "Shop", files: FILES };
const BLOG = { id: "blog", name: "Blog", files: { "index.krs": "system Blog {}\n" } };

const dialog = (page: Page) => page.getByRole("dialog");
const lines = (page: Page) => page.locator(".edit-pane .monaco-editor .view-lines").first();
const node = (page: Page, id: string) =>
  page.locator(`.preview-container svg [data-node-id="${id}"]`).first();
const projectSelect = (page: Page) => page.getByRole("combobox", { name: "Project", exact: true });
const nameInput = (page: Page) => page.locator(".file-tree-inline-input");

async function openTwice(page: Page, opfs: OpfsFixture, projects = [SHOP]) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await opfs.seed({ projects, lastProjectId: "shop" });
  await opfs.gotoApp();
  await expect(lines(page)).toContainText("system Shop");
  const other = await page.context().newPage();
  other.on("dialog", (confirm) => void confirm.accept());
  await other.goto(page.url());
  await expect(lines(other)).toContainText("system Shop");
  return { other, errors };
}

/** Opens a file of `parts`, or of the root. */
async function openFile(page: Page, name: string, text: string, folder?: string) {
  if (folder && (await treeItem(page, name).count()) === 0) await treeItem(page, folder).click();
  await treeItem(page, name).click();
  await expect(lines(page)).toContainText(text);
}

async function rename(page: Page, name: string, to: string) {
  await treeContextMenuAction(page, name, "Rename");
  await nameInput(page).fill(to);
  await nameInput(page).press("Enter");
}

/** Writes, or removes, without a word to any tab, as an older version of the app does. */
const inStore = (page: Page, path: string, content: string | null) =>
  page.evaluate(
    async ([target, text]) => {
      const names = target.split("/").filter(Boolean);
      const last = names.pop() as string;
      let dir = await navigator.storage.getDirectory();
      for (const name of names) dir = await dir.getDirectoryHandle(name, { create: true });
      if (text === null) {
        await dir.removeEntry(last, { recursive: true });
        return;
      }
      const file = await (await dir.getFileHandle(last, { create: true })).createWritable();
      await file.write(text);
      await file.close();
    },
    [path, content] as const,
  );

const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

/**
 * Has the rename that `other` starts next stop after it copied `parts/cart.krs`, with
 * `parts/pay.krs` still to come. Resolves to what lets it go on.
 */
async function holdRename(other: Page, to: string) {
  await other.evaluate(() => {
    const create = FileSystemFileHandle.prototype.createWritable;
    let calls = 0;
    const hold = window as unknown as { held?: boolean; goOn?: () => void };
    FileSystemFileHandle.prototype.createWritable = async function (...args) {
      if (++calls === 2) {
        await new Promise<void>((resolve) => {
          hold.goOn = resolve;
          hold.held = true;
        });
      }
      return create.apply(this, args);
    };
  });
  await rename(other, "parts", to);
  await other.waitForFunction(() => (window as unknown as { held?: boolean }).held);
  return () => other.evaluate(() => (window as unknown as { goOn: () => void }).goOn());
}

test("the tree shows a file made and deleted in the other tab (AT-A)", async ({ page, opfs }) => {
  const { other } = await openTwice(page, opfs);
  await other.getByTitle("New File").click();
  await nameInput(other).fill("fresh.krs");
  await nameInput(other).press("Enter");
  await expect(treeItem(page, "fresh.krs")).toBeVisible();
  // It is only shown: the open file stays.
  await expect(lines(page)).toContainText("system Shop");

  await treeContextMenuAction(other, "fresh.krs", "Delete");
  await expect(treeItem(page, "fresh.krs")).toHaveCount(0);
});

test("the diagram follows an imported file and a style sheet (AT-B)", async ({ page, opfs }) => {
  const { other } = await openTwice(page, opfs);
  await expect(node(page, "Web")).toBeVisible();
  await openFile(other, "index.krs.style", "");
  await pasteAtEditorEnd(other, "service { background-color: #123456; }\n");
  await expect(page.locator(".preview-container svg [fill='#123456']").first()).toBeVisible();

  await openFile(other, "cart.krs", "Basket", "parts");
  await pasteAtEditorEnd(other, "system Cart { service Added {} }\n");
  await expect(node(page, "Added")).toBeVisible();
});

for (const [what, target, to, moved] of [
  ["the open file", "cart.krs", "basket.krs", "parts/basket.krs"],
  ["its folder", "parts", "lib", "lib/cart.krs"],
] as const) {
  test(`the editor goes along when ${what} is renamed (AT-C)`, async ({ page, opfs }) => {
    const { other, errors } = await openTwice(page, opfs);
    await openFile(page, "cart.krs", "Basket", "parts");
    if (target === "cart.krs") await treeItem(other, "parts").click();
    await rename(other, target, to);
    await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();

    await typeAtEditorEnd(page, "// typed on", 0);

    await expect.poll(() => opfs.read(`${ROOT}/${moved}`)).toBe(`${CART}// typed on`);
    expect(await opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
    await expect(dialog(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("an edit right before the rename is loaded, not written over (AT-D)", async ({
  page,
  opfs,
}) => {
  const { other } = await openTwice(page, opfs);
  await openFile(page, "cart.krs", "Basket", "parts");
  await openFile(other, "cart.krs", "Basket", "parts");
  await pasteAtEditorEnd(other, "// other");
  await rename(other, "cart.krs", "basket.krs");
  await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();

  await expect(lines(page)).toContainText("// other");
  await typeAtEditorEnd(page, " and mine", 0);
  await expect.poll(() => opfs.read(`${ROOT}/parts/basket.krs`)).toBe(`${CART}// other and mine`);
  expect(await opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
});

/** `// mine` typed here meets `// other`, and the question is open. */
async function collide(page: Page, opfs: OpfsFixture, projects = [SHOP]) {
  const tabs = await openTwice(page, opfs, projects);
  await openFile(page, "cart.krs", "Basket", "parts");
  await inStore(tabs.other, `${ROOT}/parts/cart.krs`, `${CART}// other`);
  await pasteAtEditorEnd(page, "// mine");
  await expect(dialog(page)).toContainText('"cart.krs" was changed outside this tab');
  return tabs;
}

const answer = async (page: Page, name: string) => {
  // Presses right after a new difference are ignored.
  await expect(async () => {
    await dialog(page).getByRole("button", { name }).click({ timeout: 500 });
    await expect(dialog(page)).toHaveCount(0, { timeout: 500 });
  }).toPass();
};

test("an open question goes along with a rename (AT-E)", async ({ page, opfs }) => {
  const { other } = await collide(page, opfs);
  await treeItem(other, "parts").click();
  await inStore(other, `${ROOT}/parts/cart.krs`, `${CART}// newer`);
  await rename(other, "cart.krs", "basket.krs");

  await expect(dialog(page)).toContainText('"basket.krs" was changed outside this tab');
  await expect(dialog(page)).toContainText("// newer");
  await answer(page, "Overwrite with mine");

  await expect.poll(() => opfs.read(`${ROOT}/parts/basket.krs`)).toBe(`${CART}// mine`);
  expect(await opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
  await expect(lines(page)).toContainText("// mine");
});

for (const how of ["typed here", "written without a word"] as const) {
  test(`what is ${how} while the other tab renames the folder is kept (AT-F)`, async ({
    page,
    opfs,
  }) => {
    const { other } = await openTwice(page, opfs);
    await openFile(page, "cart.krs", "Basket", "parts");
    const goOn = await holdRename(other, "lib");
    const edited = `${CART}// late`;
    if (how === "typed here") await pasteAtEditorEnd(page, "// late");
    else await inStore(page, `${ROOT}/parts/cart.krs`, edited);
    await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBe(edited);
    await goOn();

    await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
    expect(await opfs.read(`${ROOT}/lib/cart.krs`)).toBe(edited);
    await expect(lines(page)).toContainText("// late");
    await expect(dialog(page)).toHaveCount(0);
  });
}

test("a file changed under both names stays under both (AT-G)", async ({ page, opfs }) => {
  const { other } = await openTwice(page, opfs);
  const goOn = await holdRename(other, "lib");
  await inStore(page, `${ROOT}/parts/cart.krs`, `${CART}// old name`);
  await inStore(page, `${ROOT}/lib/cart.krs`, `${CART}// new name`);
  await goOn();

  await expect(other.getByText('"cart.krs" was changed under both names')).toBeVisible();
  expect(await opfs.read(`${ROOT}/parts/cart.krs`)).toBe(`${CART}// old name`);
  expect(await opfs.read(`${ROOT}/lib/cart.krs`)).toBe(`${CART}// new name`);
});

/**
 * `other` renames `parts` to `lib`, and has a question about its open file, cart.krs,
 * open before it can remove the old folder.
 */
async function renameHeldByQuestion(page: Page, opfs: OpfsFixture) {
  const { other } = await openTwice(page, opfs);
  await openFile(page, "pay.krs", "Pay", "parts");
  await openFile(other, "cart.krs", "Basket", "parts");
  const goOn = await holdRename(other, "lib");
  await inStore(page, `${ROOT}/parts/cart.krs`, `${CART}// outside`);
  await pasteAtEditorEnd(other, "// mine");
  await expect(dialog(other)).toContainText('"cart.krs" was changed outside this tab');
  await goOn();
  // The copy is done: what is written from here on is not in it.
  await expect.poll(() => opfs.read(`${ROOT}/lib/tea.krs`)).toBe("system Tea {}\n");
  return other;
}

test("edits and deletions here while the rename waits for an answer (AT-F, AT-K)", async ({
  page,
  opfs,
}) => {
  const other = await renameHeldByQuestion(page, opfs);
  page.on("dialog", (confirm) => void confirm.accept());
  await treeContextMenuAction(page, "tea.krs", "Delete");
  await pasteAtEditorEnd(page, "// late");
  await expect.poll(() => opfs.read(`${ROOT}/parts/pay.krs`)).toBe("system Pay {}\n// late");
  expect(await opfs.read(`${ROOT}/parts/cart.krs`)).toBe(`${CART}// outside`);
  await answer(other, "Overwrite with mine");

  await expect.poll(() => opfs.read(`${ROOT}/parts/pay.krs`)).toBeNull();
  expect(await opfs.read(`${ROOT}/lib/pay.krs`)).toBe("system Pay {}\n// late");
  expect(await opfs.read(`${ROOT}/lib/cart.krs`)).toBe(`${CART}// mine`);
  expect(await opfs.read(`${ROOT}/lib/tea.krs`)).toBeNull();
  await expect(lines(page)).toContainText("// late");
});

test("a file changed under both names while the rename waits for an answer (AT-G)", async ({
  page,
  opfs,
}) => {
  const other = await renameHeldByQuestion(page, opfs);
  await inStore(page, `${ROOT}/parts/pay.krs`, "// old name");
  await inStore(page, `${ROOT}/lib/pay.krs`, "// new name");
  await answer(other, "Overwrite with mine");

  await expect(other.getByText('"pay.krs" was changed under both names')).toBeVisible();
  expect(await opfs.read(`${ROOT}/parts/pay.krs`)).toBe("// old name");
  expect(await opfs.read(`${ROOT}/lib/pay.krs`)).toBe("// new name");
});

for (const [what, target] of [
  ["the open file", "solo.krs"],
  ["its folder", "extra"],
] as const) {
  test(`the editor closes when ${what} is deleted (AT-H)`, async ({ page, opfs }) => {
    const { other } = await openTwice(page, opfs);
    await openFile(page, "solo.krs", "Solo", "extra");
    if (target === "solo.krs") await treeItem(other, "extra").click();
    await treeContextMenuAction(other, target, "Delete");

    await expect(lines(page)).not.toContainText("Solo");
    await expect(treeItem(page, target)).toHaveCount(0);
    // The diagram is that of index.krs again (AT-J).
    await expect(node(page, "Web")).toBeVisible();
    await page.waitForTimeout(500);
    expect(await opfs.read(`${ROOT}/extra/solo.krs`)).toBeNull();
  });
}

for (const [name, kept] of [
  ["Overwrite with mine", "// mine"],
  ["Load the other", "// mine"],
] as const) {
  test(`a deletion waits for an open question, "${name}" (AT-I)`, async ({ page, opfs }) => {
    const { other } = await collide(page, opfs);
    await treeItem(other, "parts").click();
    await treeContextMenuAction(other, "cart.krs", "Delete");
    await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
    await expect(dialog(page)).toBeVisible();
    await answer(page, name);

    // Gone, so there is no other content to load: what was typed here makes it again.
    await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBe(`${CART}${kept}`);
    await expect(lines(page)).toContainText(kept);
  });
}

test("the compared file is followed, and let go (AT-J)", async ({ page, opfs }) => {
  const { other } = await openTwice(page, opfs);
  await treeItem(page, "old.krs").click({ button: "right" });
  await page.getByRole("button", { name: "⇄ Compare with current" }).click();
  const banner = page.getByRole("status", { name: "Diff mode active" });
  await expect(banner).toContainText("old.krs");
  await expect(node(page, "Gone")).toBeVisible();

  await rename(other, "old.krs", "older.krs");
  await expect(banner).toContainText("older.krs");
  await expect(node(page, "Gone")).toBeVisible();

  await treeContextMenuAction(other, "older.krs", "Delete");
  await expect(banner).toHaveCount(0);
  await expect(node(page, "Gone")).toHaveCount(0);
});

test("the diagram stays on its file when that is renamed (AT-J)", async ({ page, opfs }) => {
  const { other } = await openTwice(page, opfs);
  await openFile(page, "cart.krs", "Basket", "parts");
  await expect(node(page, "Basket").or(node(page, "Cart"))).toBeVisible();
  // The style sheet in the editor, and the diagram of cart.krs beside it.
  await treeItem(page, "index.krs.style").click();
  await expect(lines(page)).not.toContainText("Basket");
  await treeItem(other, "parts").click();
  await rename(other, "cart.krs", "basket.krs");
  await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
  await openFile(other, "basket.krs", "Basket");
  await pasteAtEditorEnd(other, "system Cart { service Later {} }\n");

  await expect(node(page, "Later")).toBeVisible();
});

test("a file deleted here during the rename is gone under the new name too (AT-K)", async ({
  page,
  opfs,
}) => {
  const { other } = await openTwice(page, opfs);
  const goOn = await holdRename(other, "lib");
  page.on("dialog", (confirm) => void confirm.accept());
  await treeItem(page, "parts").click();
  await treeContextMenuAction(page, "cart.krs", "Delete");
  await expect.poll(() => opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
  await goOn();

  await expect(treeItem(page, "parts")).toHaveCount(0);
  await expect(treeItem(page, "lib")).toBeVisible();
  expect(await opfs.read(`${ROOT}/lib/cart.krs`)).toBeNull();
  expect(await opfs.read(`${ROOT}/lib/pay.krs`)).toBe("system Pay {}\n");
});

test("the project list follows (AT-L)", async ({ page, opfs }) => {
  const { other } = await openTwice(page, opfs);
  const options = projectSelect(page).locator("option");
  await other.getByTitle("Rename project").click();
  await other.getByPlaceholder("Project name").fill("Store");
  await other.getByRole("button", { name: "OK" }).click();
  await expect(options).toHaveText(["Store"]);
  await expect(lines(page)).toContainText("system Shop");

  await other.getByTitle("New project").click();
  await other.getByPlaceholder("Project name").fill("Second");
  await other.getByRole("button", { name: "OK" }).click();
  await expect(options).toHaveText(["Store", "Second"]);
  await expect(projectSelect(page)).toHaveValue("shop");

  await other.getByTitle("Delete project").click();
  await expect(options).toHaveText(["Store"]);
});

test("the open project is deleted: its question closes and the next one opens (AT-L)", async ({
  page,
  opfs,
}) => {
  const { other, errors } = await collide(page, opfs, [SHOP, BLOG]);
  await other.getByTitle("Delete project").click();

  await expect(projectSelect(page)).toHaveValue("blog");
  await expect(dialog(page)).toHaveCount(0);
  await expect(lines(page)).toContainText("system Blog");
  await typeAtEditorEnd(page, "// here", 0);
  await expect.poll(() => opfs.read("/projects/blog/index.krs")).toContain("// here");
  expect(await opfs.read(`${ROOT}/parts/cart.krs`)).toBeNull();
  expect(errors).toEqual([]);
});

test("the last project is deleted, and the next one made is opened (AT-L)", async ({
  page,
  opfs,
}) => {
  const { other } = await openTwice(page, opfs);
  await other.getByTitle("Delete project").click();
  await expect(page.getByText("Loading...")).toBeVisible();
  await expect.poll(() => opfs.read("/meta/projects.json")).toBe("[]");

  await inStore(page, "/projects/new/index.krs", "system New {}\n");
  const project = {
    id: "new",
    name: "New",
    rootPath: "/projects/new",
    createdAt: "",
    updatedAt: "",
  };
  await inStore(page, "/meta/projects.json", JSON.stringify([project]));
  await comeBack(page);
  await expect(lines(page)).toContainText("system New");
});

test("the document beside the diagram follows, and the editor keeps its file (AT-N)", async ({
  page,
  opfs,
}) => {
  const files = { ...FILES, "note.md": "# Note\n" };
  const { other, errors } = await openTwice(page, opfs, [{ ...SHOP, files }]);
  await treeItem(page, "note.md").click();
  const pane = page.getByRole("complementary", { name: "Document" });
  await expect(pane.getByRole("heading", { name: "Note" })).toBeVisible();

  await treeContextMenuAction(other, "note.md", "Delete");
  await expect(pane.getByRole("status")).toBeVisible();
  await expect(treeItem(page, "note.md")).toHaveCount(0);
  await expect(lines(page)).toContainText("system Shop");
  expect(errors).toEqual([]);
});

test("writes that no tab told of show on coming back (AT-M)", async ({ page, opfs }) => {
  await openTwice(page, opfs, [SHOP, BLOG]);
  await inStore(page, `${ROOT}/quiet.krs`, "system Quiet {}\n");
  await inStore(page, `${ROOT}/index.krs.style`, "service { background-color: #123456; }\n");
  const meta = JSON.parse((await opfs.read("/meta/projects.json")) ?? "[]") as { name: string }[];
  meta[1].name = "Diary";
  await inStore(page, "/meta/projects.json", JSON.stringify(meta));
  await expect(treeItem(page, "quiet.krs")).toHaveCount(0);

  await comeBack(page);
  await expect(treeItem(page, "quiet.krs")).toBeVisible();
  await expect(page.locator(".preview-container svg [fill='#123456']").first()).toBeVisible();
  await expect(projectSelect(page).locator("option")).toHaveText(["Shop", "Diary"]);
});
