import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import mcpConfig, { singleHtml } from "../../../vite.mcp.config";

const APP_ROOT = path.resolve(__dirname, "../../..");
const REPO_ROOT = path.resolve(APP_ROOT, "../..");

type Bundle = Record<string, { type: "chunk"; code: string } | { type: "asset"; source: string }>;

/** Runs the plugin over a bundle and returns the files it leaves. */
function emit(bundle: Bundle): Record<string, string> {
  const emitted: Record<string, string> = {};
  const hook = singleHtml().generateBundle as unknown as (
    this: { emitFile(file: { fileName: string; source: string }): void; error(m: string): never },
    options: unknown,
    bundle: Bundle,
  ) => void;
  hook.call(
    {
      emitFile: ({ fileName, source }) => void (emitted[fileName] = source),
      error: (message) => {
        throw new Error(message);
      },
    },
    {},
    bundle,
  );
  return emitted;
}

// An MCP host puts the text of one resource in a sandbox that may load nothing (#4331).
describe("MCP view build", () => {
  it("leaves one page that holds the script, the stylesheet and the storage shim", () => {
    const bundle: Bundle = {
      "main.js": { type: "chunk", code: 'run("</script><!--")' },
      "main.css": { type: "asset", source: "a{color:red}" },
    };
    const files = emit(bundle);
    expect(Object.keys(files)).toEqual(["view.html"]);
    expect(Object.keys(bundle)).toEqual([]);
    const html = files["view.html"];
    expect(html).toContain('run("<\\/script><\\!--")');
    expect(html).toContain("a{color:red}");
    // Before the bundle reads the storage an opaque origin refuses.
    expect(html.indexOf("memoryStorage")).toBeGreaterThan(-1);
    expect(html.indexOf("memoryStorage")).toBeLessThan(html.indexOf('type="module"'));
  });

  it("fails on a file the page would have to load", () => {
    expect(() => emit({ "font.woff2": { type: "asset", source: "" } })).toThrow(/font\.woff2/);
  });

  it("fails the build when Monaco is bundled, and does not copy the app's public/", () => {
    const names = ((mcpConfig.plugins ?? []) as { name: string }[]).flat().map((p) => p?.name);
    expect(names).toContain("karasu-serve-reject-monaco");
    expect(mcpConfig.publicDir).toBe(false);
  });

  it("the build output is outside dist/, gitignored and skipped by oxlint", () => {
    const outDir = mcpConfig.build?.outDir;
    expect(outDir).toBe("dist-mcp");
    const gitignore = readFileSync(path.join(REPO_ROOT, ".gitignore"), "utf8").split("\n");
    expect(gitignore).toContain(`${outDir}/`);
    const oxlint = JSON.parse(readFileSync(path.join(REPO_ROOT, ".oxlintrc.json"), "utf8")) as {
      ignorePatterns: string[];
    };
    expect(oxlint.ignorePatterns).toContain(outDir);
  });

  it("the entry does not import web-fonts.css", () => {
    const entry = readFileSync(path.join(APP_ROOT, "src/viewer/mcp/main.tsx"), "utf8");
    expect(entry).not.toContain("web-fonts.css");
  });
});
