import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FrameLocator } from "@playwright/test";
import { test as base } from "./network.js";

export { expect } from "./expect.js";

const VIEW = fileURLToPath(new URL("../../app/dist-mcp/view.html", import.meta.url));
const HOST_URL = "http://mcp-host.test/";

/**
 * A page that shows the MCP server's diagram the way a chat host does (#4331):
 * the HTML in a `srcdoc` frame with an opaque origin, spoken to over
 * `postMessage`. It answers the MCP Apps handshake and sends the arguments of
 * one `show` call; whether a real host agrees is not something it can tell.
 */
export interface McpHostFixture {
  /** Opens the page and returns the frame the diagram is drawn in. */
  show(args: { krs: string; parts?: unknown }): Promise<FrameLocator>;
  /** Tells the view what changed around it, as when the reader switches the theme. */
  changeContext(change: { theme?: "light" | "dark"; locale?: string }): Promise<void>;
  /** Presses the mouse's Back or Forward button over the diagram. */
  press(button: "back" | "forward"): Promise<void>;
  /** The text of the file the view handed to the host, or null. */
  savedFile(): Promise<string | null>;
}

// Runs in the page. `boot` is what `show` was called with, and the view's HTML.
function host(boot: { html: string; args: unknown }): void {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-scripts allow-forms");
  frame.style.cssText = "width:100%;height:640px;border:0";
  const post = (message: object) =>
    frame.contentWindow!.postMessage({ jsonrpc: "2.0", ...message }, "*");
  const display = (displayMode: string) => ({
    displayMode,
    availableDisplayModes: ["inline", "fullscreen"],
  });
  addEventListener("message", ({ source, data }) => {
    if (source !== frame.contentWindow || data?.jsonrpc !== "2.0") return;
    if (data.method === "ui/initialize") {
      post({
        id: data.id,
        result: {
          protocolVersion: data.params.protocolVersion,
          hostInfo: { name: "e2e-host", version: "0" },
          hostCapabilities: { openLinks: {}, downloadFile: {} },
          hostContext: { theme: "light", locale: "en-US", ...display("inline") },
        },
      });
    } else if (data.method === "ui/notifications/initialized") {
      post({ method: "ui/notifications/tool-input", params: { arguments: boot.args } });
    } else if (data.method === "ui/request-display-mode") {
      const { mode } = data.params;
      frame.style.height = mode === "fullscreen" ? "100vh" : "640px";
      // No `host-context-changed` after it: a host may leave it at the answer.
      post({ id: data.id, result: { mode } });
    } else if (data.method === "ui/download-file") {
      document.body.dataset.saved = data.params.contents[0].resource.text;
      post({ id: data.id, result: {} });
    } else if (data.id !== undefined && data.method) {
      post({ id: data.id, result: {} });
    }
  });
  frame.srcdoc = boot.html;
  document.body.append(frame);
}

export const test = base.extend<{ mcpHost: McpHostFixture }>({
  mcpHost: async ({ page }, use) => {
    await use({
      async show(args) {
        if (!existsSync(VIEW)) {
          throw new Error(`${VIEW} is missing: pnpm --filter @karasu-tools/app run build:mcp-view`);
        }
        await page.route(HOST_URL, (route) =>
          route.fulfill({ contentType: "text/html", body: "<!doctype html><title>host</title>" }),
        );
        // An entry before the chat, so one Back too many has somewhere to go.
        await page.goto(`${HOST_URL}#home`);
        await page.goto(`${HOST_URL}#chat`);
        await page.evaluate(host, { html: readFileSync(VIEW, "utf8"), args });
        return page.frameLocator("iframe");
      },
      changeContext: (change) =>
        page.evaluate((params) => {
          const method = "ui/notifications/host-context-changed";
          const frame = document.querySelector("iframe");
          frame?.contentWindow?.postMessage({ jsonrpc: "2.0", method, params }, "*");
        }, change),
      async press(button) {
        const box = await page.locator("iframe").boundingBox();
        if (!box) throw new Error("the host shows no frame");
        const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        // `page.mouse` has no Back or Forward button.
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at, button });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button });
        await cdp.detach();
      },
      savedFile: () => page.evaluate(() => document.body.dataset.saved ?? null),
    });
  },
});
