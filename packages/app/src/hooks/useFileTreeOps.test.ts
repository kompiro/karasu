// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { useFileTreeOps, type FileRenamedHandler } from "./useFileTreeOps.js";

afterEach(cleanup);

async function setupFs() {
  const fs = new InMemoryFileSystemProvider();
  await fs.mkdir("/project");
  await fs.writeFile("/project/existing.krs", "old");
  return fs;
}

function setup(args: {
  fs: InMemoryFileSystemProvider;
  reload?: () => Promise<void>;
  onFileCreated?: (p: string) => void;
  onFileDeleted?: (p: string) => void;
  onFileRenamed?: FileRenamedHandler;
  onFileRenameStart?: () => void;
  settleSaves?: () => Promise<void>;
  confirm?: (msg: string) => boolean;
}) {
  const reload = args.reload ?? vi.fn<() => Promise<void>>(async () => {});
  const confirm = args.confirm ?? (() => true);
  const { result } = renderHook(() =>
    useFileTreeOps({
      fs: args.fs,
      reload,
      onFileCreated: args.onFileCreated,
      onFileDeleted: args.onFileDeleted,
      onFileRenamed: args.onFileRenamed,
      onFileRenameStart: args.onFileRenameStart,
      settleSaves: args.settleSaves,
      confirm,
    }),
  );
  return { result, reload };
}

describe("useFileTreeOps.createFile", () => {
  it("appends .krs when no recognized extension is present", async () => {
    const fs = await setupFs();
    const onFileCreated = vi.fn<(p: string) => void>();
    const { result, reload } = setup({ fs, onFileCreated });

    await act(async () => {
      await result.current.createFile("/project", "foo");
    });

    expect(await fs.readFile("/project/foo.krs")).toBe("");
    expect(reload).toHaveBeenCalled();
    expect(onFileCreated).toHaveBeenCalledWith("/project/foo.krs");
  });

  it("keeps the name as-is when it ends with .krs or .krs.style", async () => {
    const fs = await setupFs();
    const { result } = setup({ fs });

    await act(async () => {
      await result.current.createFile("/project", "theme.krs.style");
    });

    expect(await fs.readFile("/project/theme.krs.style")).toBe("");
  });

  it("keeps the name of an SVG file, for a shape to name (#4501)", async () => {
    const fs = await setupFs();
    const { result } = setup({ fs });

    await act(async () => {
      await result.current.createFile("/project", "pay.svg");
    });

    expect(await fs.readFile("/project/pay.svg")).toBe("");
  });

  it("does nothing when the name is blank", async () => {
    const fs = await setupFs();
    const onFileCreated = vi.fn<(p: string) => void>();
    const { result, reload } = setup({ fs, onFileCreated });

    await act(async () => {
      await result.current.createFile("/project", "   ");
    });

    expect(reload).not.toHaveBeenCalled();
    expect(onFileCreated).not.toHaveBeenCalled();
  });
});

// #4058: a name that is taken is refused. Nothing on disk changes, and the
// caller learns which name it was so it can keep the input open.
describe("useFileTreeOps with a name that already exists (#4058)", () => {
  async function seeded() {
    const fs = await setupFs();
    await fs.writeFile("/project/other.krs", "other");
    await fs.writeFile("/project/src/a.krs", "src a");
    await fs.writeFile("/project/src/only-src.krs", "only src");
    await fs.writeFile("/project/lib/a.krs", "lib a");
    return fs;
  }

  it.each(["existing", "existing.krs", "  existing.krs  "])(
    "does not create a file over another one (typed as %j)",
    async (typed) => {
      const fs = await seeded();
      const onFileCreated = vi.fn<(p: string) => void>();
      const { result, reload } = setup({ fs, onFileCreated });

      const refused = await result.current.createFile("/project", typed);

      expect(await fs.readFile("/project/existing.krs")).toBe("old");
      expect(refused).toEqual({ takenName: "existing.krs" });
      expect(reload).not.toHaveBeenCalled();
      expect(onFileCreated).not.toHaveBeenCalled();
    },
  );

  it.each(["other.krs", "src"])("does not rename a file onto %s", async (name) => {
    const fs = await seeded();
    const onFileRenamed = vi.fn<(o: string, n: string) => void>();
    const { result, reload } = setup({ fs, onFileRenamed });

    const refused = await result.current.renameItem("/project/existing.krs", name, "file");

    expect(await fs.readFile("/project/other.krs")).toBe("other");
    expect(await fs.readFile("/project/existing.krs")).toBe("old");
    expect(refused).toEqual({ takenName: name });
    expect(reload).not.toHaveBeenCalled();
    expect(onFileRenamed).not.toHaveBeenCalled();
  });

  // Without the check the two folders merge, and a file they both have keeps
  // only the renamed folder's content.
  it.each(["lib", "other.krs"])("does not rename a folder onto %s", async (name) => {
    const fs = await seeded();
    const onFileRenamed = vi.fn<(o: string, n: string) => void>();
    const { result, reload } = setup({ fs, onFileRenamed });

    const refused = await result.current.renameItem("/project/src", name, "directory");

    expect(await fs.readFile("/project/lib/a.krs")).toBe("lib a");
    expect(await fs.exists("/project/lib/only-src.krs")).toBe(false);
    expect(await fs.readFile("/project/src/a.krs")).toBe("src a");
    expect(await fs.readFile("/project/src/only-src.krs")).toBe("only src");
    expect(refused).toEqual({ takenName: name });
    expect(reload).not.toHaveBeenCalled();
    expect(onFileRenamed).not.toHaveBeenCalled();
  });

  // A slow store leaves time to submit the next name before the first one is
  // written, so the second check has to wait for the first write.
  it("refuses a name that an operation still under way is about to take", async () => {
    const fs = await seeded();
    const { result } = setup({ fs });
    const readFile = fs.readFile.bind(fs);
    let read = (): void => {};
    vi.spyOn(fs, "readFile").mockImplementationOnce(async (path) => {
      await new Promise<void>((resolve) => (read = resolve));
      return readFile(path);
    });

    const rename = result.current.renameItem("/project/existing.krs", "fresh.krs", "file");
    const create = result.current.createFile("/project", "fresh");
    const createDir = result.current.createDir("/project", "fresh.krs");
    const renameDir = result.current.renameItem("/project/src", "fresh.krs", "directory");
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    read();

    expect(await rename).toBeNull();
    expect(await create).toEqual({ takenName: "fresh.krs" });
    expect(await createDir).toEqual({ takenName: "fresh.krs" });
    expect(await renameDir).toEqual({ takenName: "fresh.krs" });
    expect(await fs.readFile("/project/fresh.krs")).toBe("old");
    expect(await fs.readFile("/project/src/a.krs")).toBe("src a");
  });

  it.each(["existing.krs", "src"])("does not create a folder over %s", async (name) => {
    const fs = await seeded();
    const { result, reload } = setup({ fs });

    expect(await result.current.createDir("/project", name)).toEqual({ takenName: name });
    expect(reload).not.toHaveBeenCalled();
  });
});

// #4081: the copy would list its own output and never end.
describe("useFileTreeOps with a destination inside the item (#4081)", () => {
  async function seeded() {
    const fs = await setupFs();
    await fs.writeFile("/project/src/a.krs", "src a");
    return fs;
  }

  it.each([
    ["src", "src/x", "directory"],
    ["src", "src/x/y", "directory"],
    ["src", "/src//x", "directory"],
    ["src", "./src/x", "directory"],
    ["src", "../project/src/x", "directory"],
    ["existing.krs", "existing.krs/x.krs", "file"],
  ] as const)("does not rename %s to %s", async (name, typed, kind) => {
    const fs = await seeded();
    const mkdir = vi.spyOn(fs, "mkdir");
    const onFileRenamed = vi.fn<(o: string, n: string) => void>();
    const { result, reload } = setup({ fs, onFileRenamed });

    const refused = await result.current.renameItem(`/project/${name}`, typed, kind);

    expect(refused).toEqual({ movedName: name });
    expect(mkdir).not.toHaveBeenCalled();
    expect(await fs.readFile("/project/src/a.krs")).toBe("src a");
    expect(await fs.readFile("/project/existing.krs")).toBe("old");
    expect(reload).not.toHaveBeenCalled();
    expect(onFileRenamed).not.toHaveBeenCalled();
  });

  it.each(["src2", "src2/x", "lib/src", "lib/src/"])("still renames src to %s", async (typed) => {
    const fs = await seeded();
    const onFileRenamed = vi.fn<(o: string, n: string) => void>();
    const { result } = setup({ fs, onFileRenamed });

    expect(await result.current.renameItem("/project/src", typed, "directory")).toBeNull();

    const to = `/project/${typed.replace(/\/$/, "")}`;
    expect(await fs.readFile(`${to}/a.krs`)).toBe("src a");
    expect(await fs.exists("/project/src")).toBe(false);
    expect(onFileRenamed).toHaveBeenCalledWith("/project/src", to, expect.any(Map));
  });
});

// #4091
describe("useFileTreeOps when the store cannot say whether a name is taken", () => {
  it.each(["createFile", "createDir", "renameItem"] as const)(
    "%s fails without writing",
    async (op) => {
      const fs = await setupFs();
      await fs.writeFile("/project/other.krs", "other");
      const { result, reload } = setup({ fs });
      vi.spyOn(fs, "exists").mockRejectedValueOnce(new Error("store failed"));

      await expect(
        op === "renameItem"
          ? result.current.renameItem("/project/other.krs", "existing.krs", "file")
          : result.current[op]("/project", "existing.krs"),
      ).rejects.toThrow("store failed");

      expect(await fs.readFile("/project/existing.krs")).toBe("old");
      expect(await fs.readFile("/project/other.krs")).toBe("other");
      expect(reload).not.toHaveBeenCalled();
    },
  );
});

// #4082: until the open file has left the old path, a keystroke saves there.
describe("useFileTreeOps order of the callback and the reload", () => {
  it.each(["renameItem", "deleteItem"] as const)(
    "%s tells the caller before it reads the tree again",
    async (op) => {
      const fs = await setupFs();
      const order: string[] = [];
      const { result } = setup({
        fs,
        reload: async () => void order.push("reload"),
        onFileDeleted: () => void order.push("callback"),
        onFileRenamed: () => void order.push("callback"),
      });
      if (op === "renameItem") {
        await result.current.renameItem("/project/existing.krs", "b.krs", "file");
      } else {
        await result.current.deleteItem("/project/existing.krs");
      }
      expect(order).toEqual(["callback", "reload"]);
    },
  );

  // A key pressed while a large folder is being removed would save to it.
  it("deletes once the caller has left the path and its saves have ended", async () => {
    const fs = await setupFs();
    const order: string[] = [];
    const { result } = setup({
      fs,
      onFileDeleted: () => order.push("left"),
      settleSaves: async () => void order.push("settled"),
    });
    vi.spyOn(fs, "delete").mockImplementation(async () => void order.push("removed"));

    await result.current.deleteItem("/project/existing.krs");

    expect(order).toEqual(["left", "settled", "removed"]);
  });

  it("removes the old path once the caller has moved, and then starts the next rename", async () => {
    const fs = await setupFs();
    const order: string[] = [];
    const { result } = setup({
      fs,
      onFileRenameStart: () => order.push("start"),
      onFileRenamed: async (from, to) => {
        order.push("moving");
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
        expect(await fs.exists(from)).toBe(true);
        expect(await fs.exists(to)).toBe(true);
        order.push("moved");
        return null;
      },
    });
    const remove = vi
      .spyOn(fs, "delete")
      .mockImplementation(async () => void order.push("removed"));

    await Promise.all([
      result.current.renameItem("/project/existing.krs", "b.krs", "file"),
      result.current.renameItem("/project/existing.krs", "c.krs", "file"),
    ]);

    expect(remove).toHaveBeenCalledTimes(2);
    const one = ["start", "moving", "moved", "removed"];
    expect(order).toEqual([...one, ...one]);
  });
});

describe("useFileTreeOps.createFile on a store that fails", () => {
  it("leaves no entry behind, so the name is free for a retry", async () => {
    const fs = await setupFs();
    const { result } = setup({ fs });
    // OPFS makes the entry first, and then fails to write to it.
    const write = fs.writeFile.bind(fs);
    vi.spyOn(fs, "writeFile").mockImplementationOnce(async (path) => {
      await write(path, "");
      throw new Error("store failed");
    });

    await expect(result.current.createFile("/project", "fresh")).rejects.toThrow("store failed");
    expect(await fs.exists("/project/fresh.krs")).toBe(false);
    expect(await result.current.createFile("/project", "fresh")).toBeNull();
  });
});

describe("useFileTreeOps.createDir", () => {
  it("creates the directory and reloads", async () => {
    const fs = await setupFs();
    const { result, reload } = setup({ fs });

    await act(async () => {
      await result.current.createDir("/project", "sub");
    });

    expect(await fs.exists("/project/sub")).toBe(true);
    expect(reload).toHaveBeenCalled();
  });

  it("ignores blank names", async () => {
    const fs = await setupFs();
    const { result, reload } = setup({ fs });

    await act(async () => {
      await result.current.createDir("/project", "");
    });

    expect(reload).not.toHaveBeenCalled();
  });
});

describe("useFileTreeOps.renameItem", () => {
  it("renames a file: writes new path, deletes old, fires onFileRenamed", async () => {
    const fs = await setupFs();
    const onFileRenamed = vi.fn<(o: string, n: string) => void>();
    const { result } = setup({ fs, onFileRenamed });

    await act(async () => {
      await result.current.renameItem("/project/existing.krs", "renamed.krs", "file");
    });

    expect(await fs.exists("/project/existing.krs")).toBe(false);
    expect(await fs.readFile("/project/renamed.krs")).toBe("old");
    expect(onFileRenamed).toHaveBeenCalledWith(
      "/project/existing.krs",
      "/project/renamed.krs",
      expect.any(Map),
    );
  });

  it("renames a directory by copying recursively and deleting the source", async () => {
    const fs = await setupFs();
    await fs.mkdir("/project/src");
    await fs.writeFile("/project/src/a.krs", "hello");
    const { result } = setup({ fs });

    await act(async () => {
      await result.current.renameItem("/project/src", "lib", "directory");
    });

    expect(await fs.exists("/project/src")).toBe(false);
    expect(await fs.readFile("/project/lib/a.krs")).toBe("hello");
  });

  it("is a no-op when the new name equals the current name", async () => {
    const fs = await setupFs();
    const onFileRenamed = vi.fn<(o: string, n: string) => void>();
    const { result, reload } = setup({ fs, onFileRenamed });

    await act(async () => {
      await result.current.renameItem("/project/existing.krs", "existing.krs", "file");
    });

    expect(reload).not.toHaveBeenCalled();
    expect(onFileRenamed).not.toHaveBeenCalled();
  });
});

describe("useFileTreeOps.deleteItem", () => {
  it("deletes and fires onFileDeleted when confirmed", async () => {
    const fs = await setupFs();
    const onFileDeleted = vi.fn<(p: string) => void>();
    const { result } = setup({ fs, onFileDeleted, confirm: () => true });

    await act(async () => {
      await result.current.deleteItem("/project/existing.krs");
    });

    expect(await fs.exists("/project/existing.krs")).toBe(false);
    expect(onFileDeleted).toHaveBeenCalledWith("/project/existing.krs");
  });

  it("skips deletion when the confirm hook returns false", async () => {
    const fs = await setupFs();
    const onFileDeleted = vi.fn<(p: string) => void>();
    const { result, reload } = setup({ fs, onFileDeleted, confirm: () => false });

    await act(async () => {
      await result.current.deleteItem("/project/existing.krs");
    });

    expect(await fs.exists("/project/existing.krs")).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    expect(onFileDeleted).not.toHaveBeenCalled();
  });
});
