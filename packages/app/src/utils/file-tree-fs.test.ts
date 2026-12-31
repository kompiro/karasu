import { describe, it, expect, vi } from "vitest";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import {
  copyDirRecursive,
  copyForRename,
  loadDir,
  loadTree,
  RenameConflictError,
} from "./file-tree-fs.js";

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

// #4082: a name that a failed rename left behind would be refused on the retry.
describe("copyForRename", () => {
  it.each([
    ["/project/sub", "/project/lib", "directory"],
    ["/project/index.krs", "/project/main.krs", "file"],
  ] as const)("leaves %s, and nothing at %s, when the copy fails", async (from, to, kind) => {
    const fs = await setupFs();
    const failed = kind === "file" ? "writeFile" : "readFile";
    vi.spyOn(fs, failed).mockRejectedValueOnce(new Error("store failed"));

    const moveEditor = vi.fn<() => Promise<null>>(async () => null);
    await expect(copyForRename(fs, from, to, kind, moveEditor)).rejects.toThrow("store failed");

    expect(moveEditor).not.toHaveBeenCalled();
    expect(await fs.exists(to)).toBe(false);
    expect(await fs.exists(from)).toBe(true);
    await copyForRename(fs, from, to, kind, moveEditor);
    expect(await fs.exists(to)).toBe(true);
  });

  it("does not bring back a file deleted meanwhile", async () => {
    const fs = new ObservableFileSystemProvider(await setupFs());
    await copyForRename(fs, "/project/sub", "/project/lib", "directory", async () => {
      await fs.delete("/project/sub/b.krs");
      return null;
    });

    expect(await fs.exists("/project/lib")).toBe(true);
    expect(await fs.exists("/project/lib/b.krs")).toBe(false);
  });

  it("copies again what was saved meanwhile, but not over what the editor saved", async () => {
    const fs = new ObservableFileSystemProvider(await setupFs());
    await fs.writeFile("/project/sub/open.krs", "old");
    await copyForRename(fs, "/project/sub", "/project/lib", "directory", async () => {
      await fs.writeFile("/project/sub/b.krs", "saved late");
      await fs.writeFile("/project/sub/open.krs", "saved late");
      await fs.writeFile("/project/lib/open.krs", "saved by the editor");
      return { path: "/project/lib/open.krs", inStep: "saved late" };
    });

    expect(await fs.readFile("/project/lib/b.krs")).toBe("saved late");
    expect(await fs.readFile("/project/lib/open.krs")).toBe("saved by the editor");
  });
});

// #4478: another tab may write to either name while the rename waits. The plain
// store stands for that: nothing is told of the writes.
describe("copyForRename, right before the old name is removed", () => {
  const OLD = "/project/sub";
  const NEW = "/project/lib";
  type Write = string | null | undefined;

  /** Renames `sub` to `lib`, and meanwhile writes (`null`: deletes) `b.krs` under both names. */
  async function renameWhile(atOld: Write, atNew: Write) {
    const fs = await setupFs();
    const put = async (path: string, content: Write) => {
      if (content === null) await fs.delete(path);
      else if (content !== undefined) await fs.writeFile(path, content);
    };
    const renamed = copyForRename(fs, OLD, NEW, "directory", async () => {
      await put(`${OLD}/b.krs`, atOld);
      await put(`${NEW}/b.krs`, atNew);
      return null;
    });
    const at = async (path: string) => ((await fs.exists(path)) ? fs.readFile(path) : null);
    return { renamed, now: async () => [await at(`${OLD}/b.krs`), await at(`${NEW}/b.krs`)] };
  }

  it.each([
    ["changed at the old name", "late", undefined, "late"],
    ["deleted at the old name", null, undefined, null],
    ["changed at the new name", undefined, "late", "late"],
    ["deleted at the new name", undefined, null, null],
    ["deleted at the old, changed at the new", null, "late", "late"],
    ["changed alike at both", "late", "late", "late"],
    ["deleted at both", null, null, null],
  ] as const)("a file %s", async (_what, atOld, atNew, result) => {
    const { renamed, now } = await renameWhile(atOld, atNew);
    await renamed;
    expect((await now())[1]).toBe(result);
  });

  it.each([
    ["changed", "theirs"],
    ["deleted", null],
  ] as const)("fails for a file changed at the old name and %s at the new", async (_w, atNew) => {
    const { renamed, now } = await renameWhile("late", atNew);
    await expect(renamed).rejects.toEqual(new RenameConflictError("b.krs"));
    expect(await now()).toEqual(["late", atNew]);
  });

  it("writes nothing when one of the files is in conflict", async () => {
    const fs = await setupFs();
    await fs.writeFile(`${OLD}/a.krs`, "old");
    const renamed = copyForRename(fs, OLD, NEW, "directory", async () => {
      await fs.writeFile(`${OLD}/a.krs`, "late");
      await fs.writeFile(`${OLD}/b.krs`, "mine");
      await fs.writeFile(`${NEW}/b.krs`, "theirs");
      return null;
    });
    await expect(renamed).rejects.toThrow(RenameConflictError);
    expect(await fs.readFile(`${NEW}/a.krs`)).toBe("old");
  });

  it.each([
    ["has another edit", "theirs", "saved by the editor"],
    ["is back at what was copied", "system B {}", "saved by the editor"],
    ["has another edit, and the editor's was taken back", "theirs", "system B {}"],
  ])("fails for the open file when the old one %s", async (_what, theirs, editors) => {
    const fs = await setupFs();
    const renamed = copyForRename(fs, OLD, NEW, "directory", async () => {
      await fs.writeFile(`${OLD}/b.krs`, theirs);
      await fs.writeFile(`${NEW}/b.krs`, editors);
      return { path: `${NEW}/b.krs`, inStep: "typed during the copy" };
    });
    await expect(renamed).rejects.toThrow(RenameConflictError);
    expect(await fs.readFile(`${OLD}/b.krs`)).toBe(theirs);
    expect(await fs.readFile(`${NEW}/b.krs`)).toBe(editors);
  });

  it("fails, with both names kept, when the old file cannot be read", async () => {
    const fs = await setupFs();
    const renamed = copyForRename(fs, OLD, NEW, "directory", async () => {
      const read = fs.readFile.bind(fs);
      vi.spyOn(fs, "readFile").mockImplementation(async (path) => {
        if (path === `${OLD}/b.krs`) throw new Error("locked");
        return read(path);
      });
      return null;
    });
    await expect(renamed).rejects.toThrow("locked");
    expect(await fs.exists(`${OLD}/b.krs`)).toBe(true);
    expect(await fs.readFile(`${NEW}/b.krs`)).toBe("system B {}");
  });

  it("brings over files and folders made meanwhile, and removes folders deleted", async () => {
    const fs = await setupFs();
    await fs.mkdir(`${OLD}/gone/inner`);
    await fs.mkdir(`${OLD}/kept`);
    await copyForRename(fs, OLD, NEW, "directory", async () => {
      await fs.delete(`${OLD}/gone`);
      await fs.delete(`${OLD}/kept`);
      await fs.writeFile(`${NEW}/kept/used.krs`, "used");
      await fs.mkdir(`${OLD}/empty`);
      await fs.mkdir(`${NEW}/made-there`);
      await fs.writeFile(`${OLD}/made/new.krs`, "new");
      return null;
    });
    expect(await fs.exists(`${NEW}/gone`)).toBe(false);
    expect(await fs.readFile(`${NEW}/kept/used.krs`)).toBe("used");
    expect(await fs.exists(`${NEW}/empty`)).toBe(true);
    expect(await fs.exists(`${NEW}/made-there`)).toBe(true);
    expect(await fs.readFile(`${NEW}/made/new.krs`)).toBe("new");
  });

  it("leaves no empty folder for one deleted under either name", async () => {
    const fs = await setupFs();
    await fs.writeFile(`${OLD}/inner/c.krs`, "");
    await copyForRename(fs, OLD, NEW, "directory", async () => {
      await fs.delete(`${NEW}/inner`);
      return null;
    });
    expect(await fs.exists(`${NEW}/inner`)).toBe(false);

    await copyForRename(fs, OLD, "/project/all", "directory", async () => {
      await fs.delete(OLD);
      return null;
    });
    expect(await fs.exists("/project/all")).toBe(false);
  });
});
