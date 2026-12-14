import { describe, it, expect } from "vitest";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { loadDir, loadTree, copyDirRecursive } from "./file-tree-fs.js";

async function setupFs() {
  const fs = new InMemoryFileSystemProvider();
  await fs.mkdir("/project");
  await fs.writeFile("/project/index.krs", "system A {}");
  await fs.mkdir("/project/sub");
  await fs.writeFile("/project/sub/b.krs", "system B {}");
  return fs;
}

describe("loadDir", () => {
  it("returns one collapsed node per entry", async () => {
    const fs = await setupFs();
    const nodes = await loadDir("/project", fs);
    const sorted = [...nodes].sort((a, b) => a.name.localeCompare(b.name));
    expect(sorted).toEqual([
      { name: "index.krs", path: "/project/index.krs", kind: "file", expanded: false },
      { name: "sub", path: "/project/sub", kind: "directory", expanded: false },
    ]);
  });

  it("returns [] on read error (e.g. missing path)", async () => {
    const fs = new InMemoryFileSystemProvider();
    const nodes = await loadDir("/nope", fs);
    expect(nodes).toEqual([]);
  });

  it("filters hidden .karasu-* entries (Issue #739 paste-compare temp file)", async () => {
    const fs = await setupFs();
    await fs.writeFile("/project/.karasu-paste-compare.krs", "system P {}");
    const nodes = await loadDir("/project", fs);
    expect(nodes.map((n) => n.name).sort()).toEqual(["index.krs", "sub"]);
  });
});

// #4084
describe("loadTree", () => {
  it("reads the open folders at any depth, and only those", async () => {
    const fs = await setupFs();
    await fs.writeFile("/project/sub/deep/c.krs", "");
    await fs.writeFile("/project/closed/d.krs", "");

    const nodes = await loadTree(
      "/project",
      fs,
      new Set(["/project/sub", "/project/sub/deep", "/project/gone"]),
    );

    expect(nodes.map((n) => [n.name, n.expanded])).toEqual([
      ["closed", false],
      ["index.krs", false],
      ["sub", true],
    ]);
    expect(nodes[0].children).toBeUndefined();
    const sub = nodes[2].children ?? [];
    expect(sub.map((n) => [n.name, n.expanded])).toEqual([
      ["b.krs", false],
      ["deep", true],
    ]);
    expect(sub[1].children?.map((n) => n.path)).toEqual(["/project/sub/deep/c.krs"]);
  });
});

describe("copyDirRecursive", () => {
  it("copies files and nested directories to the destination", async () => {
    const fs = await setupFs();
    await copyDirRecursive(fs, "/project", "/copy");

    expect(await fs.readFile("/copy/index.krs")).toBe("system A {}");
    expect(await fs.readFile("/copy/sub/b.krs")).toBe("system B {}");
  });

  it("preserves the source tree", async () => {
    const fs = await setupFs();
    await copyDirRecursive(fs, "/project", "/copy");

    expect(await fs.readFile("/project/index.krs")).toBe("system A {}");
    expect(await fs.readFile("/project/sub/b.krs")).toBe("system B {}");
  });
});
