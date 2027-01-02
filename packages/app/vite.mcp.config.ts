// The MCP server's diagram (#4331): the viewer as one HTML document, because a
// host puts the text of the `ui://` resource in a sandbox that may load
// nothing. `src/viewer/mcp/build-config.test.ts` guards this file.
import { readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, mergeConfig, type Plugin, type UserConfig } from "vite";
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

interface SingleHtmlOptions {
  pageCss?: string;
  /** Rewrites each script before it goes into the page. */
  script?: (js: string) => string;
  /** More of the head, from the scripts as they are in the page. */
  head?: (scripts: readonly string[]) => string;
  /** More of the body, between the root and the script. */
  body?: string;
}

/** Puts the build's one script and one stylesheet into the page itself. */
export function singleHtml({
  pageCss = PAGE_CSS,
  script = (text) => text,
  head,
  body,
}: SingleHtmlOptions = {}): Plugin {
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
      js = script(js.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--"));
      css = css.replaceAll("</style", "<\\/style");
      const shim = script(storageShim());
      const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
${head ? `${head([shim, js])}\n` : ""}<title>karasu</title>
<script>${shim}</script>
<style>${css}</style>
<style>${pageCss}</style>
</head>
<body>
<div id="root"></div>
${body ? `${body}\n` : ""}<script type="module">${js}</script>
</body>
</html>
`;
      this.emitFile({ type: "asset", fileName: VIEW_FILE, source: html });
    },
  };
}

/** A build of one entry into one page that `singleHtml` writes, in `outDir`. */
export function oneDocument(outDir: string, entry: string): UserConfig {
  return {
    base: "./",
    publicDir: false,
    plugins: [rejectMonaco("the one-page view build")],
    build: {
      outDir,
      emptyOutDir: true,
      minify: true,
      sourcemap: false,
      modulePreload: false,
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      rollupOptions: { input: entry, output: { codeSplitting: false } },
    },
  };
}

export default mergeConfig(
  base,
  mergeConfig(
    defineConfig(oneDocument("dist-mcp", "src/viewer/mcp/main.tsx")),
    defineConfig({ plugins: [singleHtml()] }),
  ),
);
