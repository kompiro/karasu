import { expect, test } from "../fixtures/opfs.js";
import { rightClickEdge } from "../fixtures/edges.js";
import { replaceEditorContent } from "../fixtures/editor.js";
import { treeItem } from "../fixtures/file-tree.js";
import { editorTextbox } from "../fixtures/keyboard.js";

/**
 * AT-1150: a write from outside the editor to the file it shows reaches the
 * buffer. The unit tests cover the watcher (`useEditorExternalRefresh.test.ts`,
 * `useEditorDocument.test.ts`); this spec covers the edge context menu writing
 * to the `.krs.style` open in the real editor.
 *
 * Coverage map (test name → AT bullet):
 *  - "directions picked in the diagram reach the open style file" → AT-H, AT-I
 */

const STYLE_PATH = "/projects/edges/index.krs.style";
const EDGE_ID = "OrderService->PaymentService";
const SYSTEM = `@import "index.krs.style"
system Shop {
  service OrderService {}
  service PaymentService {}

  OrderService -> PaymentService "pays"
}
`;
const rule = (direction: string) => `edge#${EDGE_ID} { direction: ${direction}; }`;

test.describe("AT-1150 editor refresh on writes from outside", () => {
  test("directions picked in the diagram reach the open style file, also one the editor wrote before (AT-H, AT-I)", async ({
    page,
    opfs,
  }) => {
    await opfs.seed({
      projects: [
        { id: "edges", name: "Edges", files: { "index.krs": SYSTEM, "index.krs.style": "" } },
      ],
      lastProjectId: "edges",
    });
    await opfs.gotoApp();
    await treeItem(page, "index.krs.style").click();
    const editor = page.locator(".monaco-editor .view-lines").first();
    await expect(editor).toHaveText("");

    await replaceEditorContent(page, rule("down"));
    await expect.poll(() => opfs.read(STYLE_PATH)).toBe(rule("down"));

    for (const [item, value] of [
      ["↑ Up", "up"],
      ["↓ Down", "down"],
    ] as const) {
      await rightClickEdge(page, EDGE_ID);
      await page.getByRole("menuitem", { name: item }).click();
      await expect.poll(() => opfs.read(STYLE_PATH)).toBe(rule(value));
      await expect(editor).toContainText(`direction: ${value};`);
    }

    // The next keystroke saves the buffer, so it must not undo the pick.
    const textbox = editorTextbox(page);
    await textbox.press("Control+End");
    await textbox.press("x");
    await expect.poll(() => opfs.read(STYLE_PATH)).toBe(`${rule("down")}x`);
  });
});
