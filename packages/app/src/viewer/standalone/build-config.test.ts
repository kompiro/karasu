import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import standaloneConfig, {
  contentSecurityPolicy,
  escapeRawCharacters,
} from "../../../vite.standalone.config";

const APP_ROOT = path.resolve(__dirname, "../../..");
const REPO_ROOT = path.resolve(APP_ROOT, "../..");

// The page that the sandbox skill hands over (#4569). The built page itself is
// opened in a browser by `packages/sandbox-skill/pack/`.
describe("one-file viewer build", () => {
  it("writes each raw character as the escape that means the same", () => {
    const js = 'const a="\u0007\ufffd\u200b",b=`\\\\\u2028`,c=/[\u0080-\u009f]/;';
    const escaped = escapeRawCharacters(js);
    expect(escaped).toBe('const a="\\u0007\\ufffd\\u200b",b=`\\\\\\u2028`,c=/[\\u0080-\\u009f]/;');
  });

  it("fails on a raw character after a backslash, where an escape means something else", () => {
    for (const count of [1, 17]) {
      const js = `"${"\\".repeat(count)}\u200b"`;
      expect(() => escapeRawCharacters(js)).toThrow(/\\u200b/);
    }
  });

  it("allows the page's own scripts by their hash, and no address", () => {
    const hash = createHash("sha256").update("run()").digest("base64");
    const policy = contentSecurityPolicy(["run()"]);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain(`script-src 'sha256-${hash}';`);
    expect(policy).not.toMatch(/https?:|script-src[^;]*unsafe/);
  });

  it("fails the build when Monaco is bundled, and does not copy the app's public/", () => {
    const names = ((standaloneConfig.plugins ?? []) as { name: string }[])
      .flat()
      .map((plugin) => plugin?.name);
    expect(names).toContain("karasu-serve-reject-monaco");
    expect(standaloneConfig.publicDir).toBe(false);
  });

  it("the build output is outside dist/, gitignored and skipped by oxlint", () => {
    const outDir = standaloneConfig.build?.outDir;
    expect(outDir).toBe("dist-standalone");
    const gitignore = readFileSync(path.join(REPO_ROOT, ".gitignore"), "utf8").split("\n");
    expect(gitignore).toContain(`${outDir}/`);
    const oxlint = JSON.parse(readFileSync(path.join(REPO_ROOT, ".oxlintrc.json"), "utf8")) as {
      ignorePatterns: string[];
    };
    expect(oxlint.ignorePatterns).toContain(outDir);
  });

  it("the entry does not import web-fonts.css", () => {
    const entry = readFileSync(path.join(APP_ROOT, "src/viewer/standalone/main.tsx"), "utf8");
    expect(entry).not.toContain("web-fonts.css");
  });
});
