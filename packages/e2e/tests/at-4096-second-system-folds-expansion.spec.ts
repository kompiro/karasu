import { replaceEditorContent } from "../fixtures/editor.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4096: a service stays in the reader's set of expanded ones while the text is
 * edited. A canvas of several systems has no in-place expansion, so the service is
 * drawn as its card there, with its lines, and opens again on a canvas of one system.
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
  test(`${what} folds an expanded service back to its card (AT-A, AT-C)`, async ({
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
    const collapseAll = page.getByRole("button", { name: "Collapse all" });

    await diagram.locator('[data-expand-node="Order"]').first().click();
    await expect(card("Cart")).toHaveCount(1);
    await expect(collapseAll).toBeVisible();

    await replaceEditorContent(page, SHOP + second);
    await expect(card("Console")).toHaveCount(1);
    await expect(card("Order")).toHaveCount(1);
    await expect(card("Cart")).toHaveCount(0);
    await expect(buys).not.toHaveCount(0);
    // Nothing is open here, so there is nothing to collapse.
    await expect(collapseAll).toHaveCount(0);

    await replaceEditorContent(page, SHOP);
    await expect(card("Console")).toHaveCount(0);
    await expect(card("Cart")).toHaveCount(1);
    await expect(collapseAll).toBeVisible();
  });
}
