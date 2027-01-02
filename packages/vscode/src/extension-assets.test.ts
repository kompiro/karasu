import * as path from "node:path";
import { describe, expect, it, vi } from "vitest";

// Only `Uri.joinPath` is reached; a plain object stands in for vscode.Uri.
vi.mock("vscode", () => ({
  Uri: {
    joinPath: (base: { path: string }, ...segments: string[]) => ({
      path: path.posix.join(base.path, ...segments),
    }),
  },
}));

const { extensionAssets } = await import("./extension-assets.js");

const ROOT = path.join(path.sep, "ext");
const context = {
  asAbsolutePath: (relative: string) => path.join(ROOT, relative),
  extensionUri: { path: "/ext" },
} as unknown as Parameters<typeof extensionAssets>[0];

describe("extensionAssets (TPL-1024)", () => {
  it("gives the same candidate as a path and as a URI", () => {
    const assets = extensionAssets(context, (p) => p.includes("lsp"), vi.fn());
    expect(assets.path("languageServer")).toBe(path.join(ROOT, "..", "lsp", "out", "server.js"));
    expect(assets.uri("languageServer")).toEqual({ path: "/lsp/out/server.js" });
  });

  it("splits a nested asset into URI segments", () => {
    const assets = extensionAssets(context, () => true, vi.fn());
    expect(assets.uri("webviewScript")).toEqual({ path: "/ext/out/webview/viewer.js" });
  });

  it("reports a missing asset once, however often it is resolved", () => {
    const onMissing = vi.fn<(tried: readonly string[]) => void>();
    const assets = extensionAssets(context, () => false, onMissing);
    assets.uri("webviewScript");
    assets.path("webviewScript");
    assets.uri("webviewStylesheet");
    expect(onMissing).toHaveBeenCalledTimes(2);
    expect(onMissing).toHaveBeenNthCalledWith(1, [path.join(ROOT, "out", "webview", "viewer.js")]);
  });
});
