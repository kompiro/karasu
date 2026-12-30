import { replaceEditorContent } from "../fixtures/editor.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4096: a service stays in the reader's set of expanded ones while the text is
 * edited. It is drawn open on a canvas of several systems too, with its frame, its
 * lines and the button that closes it.
 */

const SHOP = `system Shop {
  user U {}
  service Order { domain Cart {} }
  U -> Order "buys"
}
`;

for (const [what, second] of [
  ["a second system", "system Admin { service Console {} }"],
  ["a top-level service", "service Console {}"],
] as const) {
  test(`an expanded service stays open beside ${what}, and can be closed and opened there (AT-A, AT-B)`, async ({
    page,
    opfs,
  }) => {
    await opfs.seed({
      projects: [{ id: "p", name: "P", files: { "index.krs": SHOP } }],
      lastProjectId: "p",
    });
    await opfs.gotoApp("/");
    const diagram = page.locator(".preview-container svg");
    const card = (id: string) => diagram.locator(`[data-node-id="${id}"]`);
    const buys = diagram.locator('[data-edge-from="U"][data-edge-to="Order"]');
    const frame = diagram.locator('[data-container-id="__group_Order__"]');
    const button = diagram.locator('[data-expand-node="Order"]');

    await button.click();
    await expect(card("Cart")).toHaveCount(1);

    await replaceEditorContent(page, SHOP + second);
    await expect(card("Console")).toHaveCount(1);
    await expect(card("Cart")).toHaveCount(1);
    await expect(card("Order")).toHaveCount(0);
    await expect(frame).toHaveCount(1);
    await expect(buys).not.toHaveCount(0);

    await button.click();
    await expect(card("Order")).toHaveCount(1);
    await expect(card("Cart")).toHaveCount(0);
    await expect(frame).toHaveCount(0);
    await expect(buys).not.toHaveCount(0);

    await button.click();
    await expect(card("Cart")).toHaveCount(1);
    await expect(frame).toHaveCount(1);
  });
}
