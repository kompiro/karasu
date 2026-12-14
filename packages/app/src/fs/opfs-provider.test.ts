import { afterEach, describe, expect, it, vi } from "vitest";
import { OpfsFileSystemProvider } from "./opfs-provider.js";
import { ProjectManager } from "./project-manager.js";

afterEach(() => vi.unstubAllGlobals());

const domError = (name: string) => new DOMException(name, name);

/**
 * An OPFS directory that answers as the File System spec says: a missing name
 * is `NotFoundError`, and a name of the other kind is `TypeMismatchError`.
 */
class FakeDirectory {
  readonly kind = "directory";
  readonly entries = new Map<string, FakeDirectory | FakeFile>();

  async getDirectoryHandle(name: string, { create = false } = {}): Promise<FakeDirectory> {
    const entry = this.entries.get(name) ?? (create ? new FakeDirectory() : undefined);
    if (!entry) throw domError("NotFoundError");
    if (!(entry instanceof FakeDirectory)) throw domError("TypeMismatchError");
    this.entries.set(name, entry);
    return entry;
  }

  async getFileHandle(name: string, { create = false } = {}): Promise<FakeFile> {
    const entry = this.entries.get(name) ?? (create ? new FakeFile() : undefined);
    if (!entry) throw domError("NotFoundError");
    if (!(entry instanceof FakeFile)) throw domError("TypeMismatchError");
    this.entries.set(name, entry);
    return entry;
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.entries.delete(name)) throw domError("NotFoundError");
  }
}

class FakeFile {
  readonly kind = "file";
  private content = "";

  async getFile() {
    return { text: async () => this.content };
  }

  async createWritable() {
    let next = "";
    return {
      write: async (text: string) => void (next += text),
      close: async () => void (this.content = next),
    };
  }
}

async function setup() {
  const root = new FakeDirectory();
  const getDirectory = vi.fn<() => Promise<FakeDirectory>>(async () => root);
  vi.stubGlobal("navigator", { storage: { getDirectory } });
  const fs = new OpfsFileSystemProvider();
  return { root, getDirectory, fs };
}

describe("OpfsFileSystemProvider.exists", () => {
  it.each([
    ["/", true],
    ["", true],
    ["/p", true],
    ["/p/src", true],
    ["/p/src/a.krs", true],
    ["/q", false],
    ["/p/b.krs", false],
    ["/q/src/a.krs", false],
    // Below a file, which has nothing below it.
    ["/p/src/a.krs/x", false],
  ])("answers for %j: %s", async (path, expected) => {
    const { fs } = await setup();
    await fs.writeFile("/p/src/a.krs", "a");
    expect(await fs.exists(path)).toBe(expected);
  });

  // #4091: callers write when the answer is `false`.
  it("throws when the store fails, instead of answering that nothing is there", async () => {
    const { root, fs } = await setup();
    await fs.writeFile("/p/a.krs", "a");
    const p = await root.getDirectoryHandle("p");
    const failure = domError("InvalidStateError");

    vi.spyOn(p, "getFileHandle").mockRejectedValueOnce(failure);
    await expect(fs.exists("/p/a.krs")).rejects.toBe(failure);

    vi.spyOn(root, "getDirectoryHandle").mockRejectedValueOnce(failure);
    await expect(fs.exists("/p/a.krs")).rejects.toBe(failure);

    expect(await fs.exists("/p/a.krs")).toBe(true);
  });

  it("throws when the root cannot be opened", async () => {
    const { getDirectory, fs } = await setup();
    const failure = domError("SecurityError");
    getDirectory.mockRejectedValue(failure);

    await expect(fs.exists("/p/a.krs")).rejects.toBe(failure);
  });

  it("opens the root again after it could not be opened once", async () => {
    const { getDirectory, fs } = await setup();
    getDirectory.mockRejectedValueOnce(domError("InvalidStateError"));

    await expect(fs.exists("/p/a.krs")).rejects.toThrow("InvalidStateError");
    expect(await fs.exists("/p/a.krs")).toBe(false);
    expect(await fs.exists("/")).toBe(true);
    await fs.writeFile("/p/a.krs", "a");
    expect(getDirectory).toHaveBeenCalledTimes(2);
  });
});

// Renaming a folder while its open file is being edited reads it during a save.
describe("OpfsFileSystemProvider.readFile", () => {
  it.each(["NotReadableError", "NotFoundError"])(
    "reads again when a save replaced the file during the read (%s)",
    async (name) => {
      const { root, fs } = await setup();
      await fs.writeFile("/a.krs", "a");
      const file = await root.getFileHandle("a.krs");
      const text = async () => Promise.reject(domError(name));
      const getFile = vi.spyOn(file, "getFile").mockResolvedValueOnce({ text });

      expect(await fs.readFile("/a.krs")).toBe("a");

      getFile.mockResolvedValue({ text });
      await expect(fs.readFile("/a.krs")).rejects.toThrow(name);
      await expect(fs.readFile("/b.krs")).rejects.toThrow("NotFoundError");
    },
  );
});

// #4091: the failure is transient, so the write that used to follow it landed.
describe("ProjectManager on an OPFS that fails once", () => {
  it.each(["getDirectoryHandle", "getFileHandle"] as const)(
    "keeps the project index when %s fails while a project is created",
    async (method) => {
      const { root, fs } = await setup();
      const pm = new ProjectManager(fs);
      const first = await pm.createProject("First");
      const second = await pm.createProject("Second");

      // Only the look at the index fails, not the writes of the new project.
      const index = method === "getFileHandle" ? await root.getDirectoryHandle("meta") : root;
      const original = index[method].bind(index) as (...args: unknown[]) => Promise<never>;
      let failed = false;
      vi.spyOn(index, method).mockImplementation(async (name: string, options?: object) => {
        if (!failed && (name === "meta" || name === "projects.json")) {
          failed = true;
          throw domError("InvalidStateError");
        }
        return original(name, options);
      });

      await expect(pm.createProject("Third")).rejects.toThrow("InvalidStateError");
      expect(failed).toBe(true);
      expect((await pm.listProjects()).map((p) => p.id)).toEqual([first.id, second.id]);
      // Nor does the refused project leave its files behind.
      const projects = await root.getDirectoryHandle("projects");
      expect([...projects.entries.keys()]).toEqual([first.id, second.id]);
    },
  );
});
