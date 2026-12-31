import type { Page } from "@playwright/test";
import { focusEditor, pasteAtEditorEnd, typeAtEditorEnd } from "../fixtures/keyboard.js";
import { expect, test, type OpfsFixture } from "../fixtures/opfs.js";

/**
 * AT-4075: a file edited in two tabs.
 *
 * Each keystroke saves the whole buffer, so a tab with an older buffer used to
 * take the other tab's edit back without a word. Playwright keeps every page
 * focused, so `comeBack` sends the event that a browser sends to a tab shown
 * again; an edit without it stands for a key pressed before that check is done.
 */

const FILE = "/projects/shop/index.krs";
const KRS = `system Shop {
${Array.from({ length: 60 }, (_, i) => `  service S${i} {}`).join("\n")}
}
`;

const dialog = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => dialog(page).getByRole("button", { name });
const editor = (page: Page) => page.getByRole("textbox", { name: "Editor content" });
const lines = (page: Page) => page.locator(".edit-pane .monaco-editor .view-lines").first();

/** The two tabs on the same file. Page errors of the first go to `errors`. */
async function openTwice(page: Page, opfs: OpfsFixture) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await opfs.seed({
    projects: [{ id: "shop", name: "Shop", files: { "index.krs": KRS } }],
    lastProjectId: "shop",
  });
  await opfs.gotoApp();
  await expect(lines(page)).toContainText("system Shop");
  const other = await page.context().newPage();
  await other.goto(page.url());
  await expect(lines(other)).toContainText("system Shop");
  return { other, errors };
}

async function typeAndSave(page: Page, opfs: OpfsFixture, text: string) {
  await typeAtEditorEnd(page, text, 0);
  await expect.poll(() => opfs.read(FILE)).toContain(text);
}

const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

/** The other tab saves `// other`, and `// mine` typed here meets it. */
async function collide(page: Page, opfs: OpfsFixture) {
  const tabs = await openTwice(page, opfs);
  await typeAndSave(tabs.other, opfs, "// other");
  await pasteAtEditorEnd(page, "// mine");
  await expect(dialog(page)).toContainText('"index.krs" was changed outside this tab');
  // A press in the first 500 ms is ignored: it was aimed at what was there before.
  await page.waitForTimeout(600);
  return tabs;
}

/** The text of one side; Monaco has a second `.view-lines` there, for deleted lines. */
const sideLines = (page: Page, which: "original" | "modified") =>
  dialog(page).locator(`.monaco-diff-editor .editor.${which} .view-lines:not(.line-delete)`);

/** What the difference shows on one side, spaces as plain ones. */
const side = (page: Page, which: "original" | "modified") =>
  sideLines(page, which).evaluate((el) => (el.textContent ?? "").replaceAll("\u00a0", " "));

test("the other tab's edit is there on coming back, and typing on keeps both (AT-A)", async ({
  page,
  opfs,
}) => {
  const { other } = await openTwice(page, opfs);
  await typeAndSave(other, opfs, "// other");

  await comeBack(page);
  await focusEditor(page);
  await page.keyboard.press("Control+End");
  await expect(lines(page)).toContainText("// other");
  await typeAndSave(page, opfs, " and mine");

  expect(await opfs.read(FILE)).toBe(`${KRS}// other and mine`);
  await expect(dialog(page)).toHaveCount(0);
});

test("the cursor stays where it was when the other tab's edit is loaded (AT-A)", async ({
  page,
  opfs,
}) => {
  const { other } = await openTwice(page, opfs);
  await focusEditor(page);
  await editor(page).press("Control+Home");
  await editor(page).press("End");
  await focusEditor(other);
  for (const key of ["Control+Home", "ArrowDown", "End", "z"]) await editor(other).press(key);
  await expect.poll(() => opfs.read(FILE)).toContain("service S0 {}z");

  await comeBack(page);
  await expect(lines(page)).toContainText("S0 {}z");
  await editor(page).press("x");

  await expect
    .poll(() => opfs.read(FILE))
    .toBe(KRS.replace("Shop {", "Shop {x").replace("S0 {}", "S0 {}z"));
});

test("the cursor stays also when the new line ends in another way (AT-A)", async ({
  page,
  opfs,
}) => {
  await openTwice(page, opfs);
  await focusEditor(page);
  await editor(page).press("Control+Home");
  await editor(page).press("End");
  // Something other than Monaco wrote it, with one line end that the file does not have.
  const mixed = KRS.replace("S0 {}\n", "S0 {}z\r\n");
  await page.evaluate(async (content) => {
    const root = await navigator.storage.getDirectory();
    const project = await (await root.getDirectoryHandle("projects")).getDirectoryHandle("shop");
    const file = await (await project.getFileHandle("index.krs")).createWritable();
    await file.write(content);
    await file.close();
  }, mixed);

  await comeBack(page);
  await expect(lines(page)).toContainText("S0 {}z");
  await editor(page).press("x");

  await expect
    .poll(() => opfs.read(FILE))
    .toBe(KRS.replace("Shop {", "Shop {x").replace("S0 {}", "S0 {}z"));

  // One undo for the key, and one for what the other wrote.
  await page.keyboard.press("Control+Z");
  await page.keyboard.press("Control+Z");
  await expect.poll(() => opfs.read(FILE)).toBe(KRS);
});

for (const [name, kept, lost] of [
  ["Overwrite with mine", "// mine", "// other"],
  ["Load the other", "// other", "// mine"],
] as const) {
  test(`an edit that meets the other tab's asks, and "${name}" decides (AT-B)`, async ({
    page,
    opfs,
  }) => {
    const { errors } = await collide(page, opfs);
    expect(await opfs.read(FILE)).toBe(`${KRS}// other`);

    await button(page, name).click();

    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => opfs.read(FILE)).toBe(`${KRS}${kept}`);
    await expect(lines(page)).toContainText(kept);
    await expect(lines(page)).not.toContainText(lost);
    // The focus is back in the editor: the next keys go there, and are saved.
    await expect(editor(page)).toBeFocused();
    await editor(page).press("Control+End");
    await editor(page).press("!");
    await expect.poll(() => opfs.read(FILE)).toBe(`${KRS}${kept}!`);
    expect(errors).toEqual([]);
  });
}

test("one undo after loading the other brings back what was typed here (AT-C)", async ({
  page,
  opfs,
}) => {
  await collide(page, opfs);
  await button(page, "Load the other").click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(lines(page)).toContainText("// other");

  await expect(editor(page)).toBeFocused();
  await page.keyboard.press("Control+Z");

  await expect.poll(() => opfs.read(FILE)).toBe(`${KRS}// mine`);
});

test("the dialog shows both contents, and a change of indentation only (AT-D)", async ({
  page,
  opfs,
}) => {
  const { other } = await openTwice(page, opfs);
  // One more space before the closing brace of the system.
  await focusEditor(other);
  await other.keyboard.press("Control+End");
  await other.keyboard.press("ArrowUp");
  await other.keyboard.press("Home");
  await other.keyboard.press("Space");
  const indented = KRS.replace(/\}\n$/, " }\n");
  await expect.poll(() => opfs.read(FILE)).toBe(indented);
  await pasteAtEditorEnd(page, "// mine");
  await expect(dialog(page)).toBeVisible();

  await expect.poll(() => side(page, "original")).toContain("// mine");
  await expect.poll(() => side(page, "modified")).not.toContain("// mine");
  // The brace line counts as changed on both sides.
  await expect(dialog(page).locator(".editor.original .line-delete")).toHaveCount(2);
  // The unchanged lines are folded.
  for (const which of ["original", "modified"] as const) {
    expect(await side(page, which)).not.toContain("service S20 ");
  }
});

test("no key answers, also from inside the difference (AT-E)", async ({ page, opfs }) => {
  await collide(page, opfs);
  await expect.poll(() => side(page, "modified")).toContain("// other");
  // The last one opens the command palette elsewhere.
  const keys = ["Enter", "Space", "Escape", "x", "Backspace", "Control+Shift+P"];
  for (const key of keys) await page.keyboard.press(key);
  await sideLines(page, "modified").click();
  for (const key of [...keys, "Control+Z", "Control+X"]) await page.keyboard.press(key);

  await expect(page.getByRole("combobox", { name: "Search commands" })).toHaveCount(0);
  await expect(dialog(page)).toBeVisible();
  expect(await side(page, "modified")).toContain("// other");
  expect(await opfs.read(FILE)).toBe(`${KRS}// other`);

  // Tab leads out of the difference, to the two buttons.
  await page.keyboard.press("Tab");
  await expect(button(page, "Overwrite with mine")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(page, "Load the other")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
});

for (const name of ["Overwrite with mine", "Load the other"]) {
  test(`"${name}" asks again when the other tab went on (AT-F)`, async ({ page, opfs }) => {
    const { other } = await collide(page, opfs);
    await expect.poll(() => side(page, "modified")).toContain("// other");
    await typeAndSave(other, opfs, " more");

    await button(page, name).dblclick();

    await expect(dialog(page)).toContainText("The other version changed again.");
    await expect.poll(() => side(page, "modified")).toContain("// other more");
    expect(await side(page, "modified")).not.toContain("service S20 ");
    expect(await opfs.read(FILE)).toBe(`${KRS}// other more`);

    // Presses right after the new difference are ignored, so this one is repeated.
    await expect(async () => {
      await button(page, name).click({ timeout: 500 });
      await expect(dialog(page)).toHaveCount(0, { timeout: 500 });
    }).toPass();
    await expect
      .poll(() => opfs.read(FILE))
      .toBe(`${KRS}${name === "Load the other" ? "// other more" : "// mine"}`);
  });
}

test("a failed write keeps the dialog, and what was typed can be copied (AT-G)", async ({
  page,
  opfs,
}) => {
  await collide(page, opfs);
  await page.evaluate(() => {
    FileSystemFileHandle.prototype.createWritable = () => Promise.reject(new Error("no space"));
  });
  await button(page, "Overwrite with mine").click();

  await expect(dialog(page)).toContainText('"index.krs" could not be read or saved.');
  await button(page, "Copy mine").click();
  await expect(button(page, "Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${KRS}// mine`);
});
