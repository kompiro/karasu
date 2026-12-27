import type { FrameLocator } from "@playwright/test";
import { expect, test } from "../fixtures/mcp-host.js";

/**
 * AT-4331: the diagram an MCP host shows in the conversation. The host puts it
 * in a `srcdoc` frame, where the browser's own history either refuses the
 * view's moves or empties the frame on Back.
 */

const OUTLINE = `system Library {
  service Desk {
    label "Desk"
    domain Lending { label "Lending" }
  }
  service Archive { label "Archive" }
}
`;

const LENDING = `domain Lending {
  label "Lending"
  usecase Borrow { label "Borrow" }
}`;

const node = (view: FrameLocator, id: string) =>
  view.locator(`.preview-container svg [data-node-id="${id}"]`).first();

test("Back and Forward step through the drill and never empty the frame", async ({
  mcpHost,
  page,
}) => {
  const view = await mcpHost.show({ krs: OUTLINE, parts: [LENDING] });
  await expect(node(view, "Desk")).toBeVisible();
  await node(view, "Desk").click();
  await expect(node(view, "Lending")).toBeVisible();
  await node(view, "Lending").click();
  await expect(node(view, "Borrow")).toBeVisible();

  await mcpHost.press("back");
  await expect(node(view, "Lending")).toBeVisible();
  await expect(node(view, "Borrow")).toHaveCount(0);
  await mcpHost.press("back");
  await expect(node(view, "Archive")).toBeVisible();

  // At the first level, one more press stays in the chat.
  await mcpHost.press("back");
  await expect(node(view, "Archive")).toBeVisible();
  expect(new URL(page.url()).hash).toBe("#chat");

  await mcpHost.press("forward");
  await expect(node(view, "Lending")).toBeVisible();
  await expect(node(view, "Archive")).toHaveCount(0);
});

test("Full screen fills the frame, and the same button leaves it", async ({ mcpHost }) => {
  const view = await mcpHost.show({ krs: OUTLINE, parts: [LENDING] });
  await expect(node(view, "Desk")).toBeVisible();
  const button = view.getByRole("button", { name: "Full screen" });
  const pane = view.locator("#root");
  const inFrame = () =>
    pane.evaluate((el) => el.getBoundingClientRect().height / window.innerHeight);

  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await inFrame()).toBeLessThan(1);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(inFrame).toBe(1);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
});

for (const [what, parts] of [
  ["a part for no domain", ["domain Billing {}"]],
  ["parts that are not a list", LENDING],
] as const) {
  test(`${what} says so instead of leaving a blank box or half a model`, async ({ mcpHost }) => {
    const view = await mcpHost.show({ krs: OUTLINE, parts });
    await expect(view.getByRole("alert")).toHaveText(/could not be put together/);
  });
}

test("the message for a model that was not drawn follows the host's language and theme", async ({
  mcpHost,
}) => {
  const view = await mcpHost.show({ krs: OUTLINE, parts: ["domain Billing {}"] });
  await expect(view.getByRole("alert")).toHaveText(/could not be put together/);
  await expect(view.locator("html")).toHaveAttribute("data-theme", "light");

  // A screen reader reads an alert out again when its text is written again.
  const alert = view.getByRole("alert");
  await alert.evaluate((el) => {
    new MutationObserver(() => (el.dataset.rewritten = "yes")).observe(el, { childList: true });
  });
  await mcpHost.changeContext({ theme: "dark" });
  await expect(view.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(alert).not.toHaveAttribute("data-rewritten");

  await mcpHost.changeContext({ locale: "ja-JP" });
  await expect(alert).toHaveText(/[ぁ-ん]/);
  await expect(alert).toHaveAttribute("lang", "ja");
});

test("Save .krs hands the host the assembled model", async ({ mcpHost }) => {
  const view = await mcpHost.show({ krs: OUTLINE, parts: [LENDING] });
  await expect(node(view, "Desk")).toBeVisible();
  await view.getByRole("button", { name: "Save .krs" }).click();
  await expect.poll(() => mcpHost.savedFile()).toContain("usecase Borrow");
  expect(await mcpHost.savedFile()).toContain("service Archive");
});
