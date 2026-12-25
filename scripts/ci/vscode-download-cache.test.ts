import { describe, expect, it } from "vitest";
import { asList, asMap, readWorkflow } from "./workflow-yaml";

// The extension host suite downloads VS Code into `.vscode-test/` of its own
// package. The cache step once named `~/.vscode-test`, which nothing writes, so
// no run ever saved the download and nothing failed (#3724).

const steps = asList(asMap(asMap(readWorkflow("vscode-e2e.yml").jobs)["vscode-e2e"]).steps).map(
  asMap,
);
const cache = steps.findIndex((step) => step.name === "Cache VS Code download");
const VERSION = "${{ steps.vscode-stable.outputs.version }}";

describe("the VS Code download cache of vscode-e2e.yml", () => {
  it("covers the folder vscode-test downloads into", () => {
    expect(asMap(steps[cache]?.with).path).toBe(
      `packages/vscode-e2e/.vscode-test/vscode-linux-x64-${VERSION}`,
    );
  });

  it("holds the version in its key and restores no other one", () => {
    expect(asMap(steps[cache]?.with).key).toBe(`\${{ runner.os }}-vscode-stable-${VERSION}`);
    expect(asMap(steps[cache]?.with)).not.toHaveProperty("restore-keys");
  });

  it("is skipped only when the version step wrote no version", () => {
    expect(steps[cache]?.if).toBe("steps.vscode-stable.outputs.version != ''");
    expect(steps.find((step) => step.id === "vscode-stable")?.run).toContain(
      'echo "version=$version" >> "$GITHUB_OUTPUT"',
    );
  });

  it("runs after the version is known and before the tests", () => {
    const at = (id: string) => steps.findIndex((step) => step.id === id);
    expect(at("vscode-stable")).toBeGreaterThanOrEqual(0);
    expect(at("vscode-stable")).toBeLessThan(cache);
    expect(cache).toBeLessThan(at("run-tests"));
  });
});
