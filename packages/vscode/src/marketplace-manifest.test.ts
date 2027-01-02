import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Guards the VS Code Marketplace publish readiness for Issue #1316:
// discoverability metadata in the manifest, the .vsix file filter, and the
// publish-step secret guard. See docs/acceptance/1316-vscode-marketplace-publish.md
// and TPL-1024 (dev vs packaged mode parity) / TPL-1480 (guard
// must no-op without the secret).

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

const manifest = JSON.parse(read("../package.json"));
const vscodeignore = read("../.vscodeignore");
// Active glob lines only — drop comments and blanks so assertions about what is
// (not) ignored don't trip over the explanatory comment block.
const ignorePatterns = vscodeignore
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line.length > 0 && !line.startsWith("#"));
const releaseWorkflow = read("../../../.github/workflows/vscode-release.yml");
const rootReadme = read("../../../README.md");

describe("Marketplace manifest", () => {
  it("publishes under publisher `karasu-tools` (karasu was taken)", () => {
    expect(manifest.publisher).toBe("karasu-tools");
    // Extension id is `<publisher>.<name>` = karasu-tools.karasu-vscode
    expect(manifest.name).toBe("karasu-vscode");
  });

  it("carries discoverability keywords including the Acceptance search terms", () => {
    expect(manifest.keywords).toEqual(
      expect.arrayContaining(["karasu", "C4", "architecture diagram"]),
    );
  });

  it("declares Visualization alongside Programming Languages", () => {
    expect(manifest.categories).toEqual(
      expect.arrayContaining(["Programming Languages", "Visualization"]),
    );
  });

  it("links repository (with directory), homepage, and bugs", () => {
    expect(manifest.repository?.url).toContain("github.com/kompiro/karasu");
    expect(manifest.repository?.directory).toBe("packages/vscode");
    expect(manifest.homepage).toBeTruthy();
    expect(manifest.bugs?.url).toContain("/issues");
  });

  it("sets a gallery banner and ships an icon", () => {
    expect(manifest.galleryBanner?.color).toBeTruthy();
    expect(manifest.icon).toBe("icon.png");
  });

  it("exposes package/publish scripts that bundle (--no-dependencies)", () => {
    expect(manifest.scripts.package).toContain("vsce package");
    expect(manifest.scripts.package).toContain("--no-dependencies");
    expect(manifest.scripts.publish).toContain("vsce publish");
  });

  it("ships a LICENSE file so vsce stops warning and the Marketplace shows the license", () => {
    const license = fileURLToPath(new URL("../LICENSE", import.meta.url));
    expect(existsSync(license)).toBe(true);
    expect(readFileSync(license, "utf8")).toContain("Apache License");
  });
});

describe(".vscodeignore (packaged/installed parity — TPL-1024)", () => {
  it("excludes source and dev tooling from the .vsix", () => {
    expect(ignorePatterns).toContain("src/**");
    expect(ignorePatterns).toContain("**/*.test.*");
    expect(ignorePatterns).toContain("scripts/**");
  });

  it("does not exclude the runtime bundle, README, or assets", () => {
    // The bundled server/extension and the Marketplace README must ship.
    const ignoresRuntime = ignorePatterns.some((p) =>
      ["out/**", "out", "README.md", "icon.png", "images/**"].includes(p),
    );
    expect(ignoresRuntime).toBe(false);
  });

  // #3312: the preview is the app's viewer, staged into out/webview/ by the
  // build. A .vsix built without that step shows a blank panel once installed,
  // while the dev tree still works if an earlier build left the files behind.
  it("builds and stages the preview bundle, and fails the build without it", () => {
    expect(manifest.scripts.build).toContain(
      "pnpm --filter @karasu-tools/app run build:vscode-webview",
    );
    expect(manifest.scripts.build).toContain("tsx scripts/stage-webview.ts");
    expect(manifest.scripts.postbuild).toContain("node scripts/assert-webview-staged.mjs");
    expect(ignorePatterns.some((p) => p.startsWith("out/webview"))).toBe(false);
  });
});

describe("vscode-release workflow (TPL-1480)", () => {
  it("does not run on push (workflow_dispatch stays available)", () => {
    expect(releaseWorkflow).toContain("workflow_dispatch:");
    expect(releaseWorkflow).not.toMatch(/^\s*push:/m);
  });

  it("authenticates with Entra ID via OIDC (no PAT) and gates publish on it", () => {
    // Future-proof auth: Azure DevOps PATs retire 2026-12-01. Uses GitHub OIDC
    // (id-token: write) + azure/login + `vsce publish --azure-credential`.
    expect(releaseWorkflow).toMatch(/id-token:\s*write/);
    expect(releaseWorkflow).toContain("azure/login@");
    expect(releaseWorkflow).toContain("--azure-credential");
    expect(releaseWorkflow).not.toContain("VSCE_PAT");
  });

  it("gates the publish path on the AZURE_CLIENT_ID variable", () => {
    expect(releaseWorkflow).toContain("can_publish");
    expect(releaseWorkflow).toContain("vars.AZURE_CLIENT_ID");
    expect(releaseWorkflow).toMatch(/if:\s*steps\.prereqs\.outputs\.can_publish == 'true'/);
  });

  it("supports a pre-release channel input but defaults to stable", () => {
    expect(releaseWorkflow).toContain("pre_release");
    expect(releaseWorkflow).toContain("--pre-release");
    expect(releaseWorkflow).toMatch(/default:\s*false/);
  });
});

describe("root README cross-link", () => {
  it("links the Marketplace with the install command for the extension id", () => {
    expect(rootReadme).toContain("code --install-extension karasu-tools.karasu-vscode");
    expect(rootReadme).toContain("itemName=karasu-tools.karasu-vscode");
  });
});
