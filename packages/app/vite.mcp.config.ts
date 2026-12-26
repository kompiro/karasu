// The MCP server's diagram (#4331): the viewer as one HTML document, because a
// host puts the text of the `ui://` resource in a sandbox that may load
// nothing. `src/viewer/mcp/build-config.test.ts` guards this file.
import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "./vite.config";
import { rejectMonaco } from "./vite.serve.config";

const VIEW_FILE = "view.html";

// Inline, the host sizes the frame to the document, so the diagram needs a
// height of its own. Full screen, it takes the frame's.
const PAGE_CSS = `html,body{margin:0}
#root{height:560px}
[data-display-mode="fullscreen"] #root{height:100vh}`;

/** `viewer.html`'s in-memory storage: a host may give the view an opaque origin. */
function storageShim(): string {
  const html = readFileSync(path.resolve(__dirname, "viewer.html"), "utf8");
  const shim = /<script data-storage-shim>([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (!shim) throw new Error("viewer.html has no <script data-storage-shim>");
  return shim;
}

/** Puts the build's one script and one stylesheet into the page itself. */
export function singleHtml(): Plugin {
  return {
    name: "karasu-mcp-single-html",
    apply: "build",
    enforce: "post",
    generateBundle(_, bundle) {
      let js = "";
      let css = "";
      for (const [name, item] of Object.entries(bundle)) {
        if (item.type === "chunk") js += item.code;
        else if (name.endsWith(".css")) css += String(item.source);
        else this.error(`unexpected asset ${name}: the view must be one document`);
        delete bundle[name];
      }
      // `</script` and `<!--` would end or change the inline script.
      js = js.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--");
      css = css.replaceAll("</style", "<\\/style");
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>karasu</title>
<script>${storageShim()}</script>
<style>${css}</style>
<style>${PAGE_CSS}</style>
</head>
<body>
<div id="root"></div>
<script type="module">${js}</script>
</body>
</html>
`;
      this.emitFile({ type: "asset", fileName: VIEW_FILE, source: html });
    },
  };
}

export default mergeConfig(
  base,
  defineConfig({
    base: "./",
    publicDir: false,
    plugins: [rejectMonaco("the MCP view build"), singleHtml()],
    build: {
      outDir: "dist-mcp",
      emptyOutDir: true,
      minify: true,
      sourcemap: false,
      modulePreload: false,
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      rollupOptions: {
        input: "src/viewer/mcp/main.tsx",
        output: { codeSplitting: false },
      },
    },
  }),
);
