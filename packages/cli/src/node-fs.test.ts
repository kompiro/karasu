import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { chmod, mkdir, mkdtemp, realpath, writeFile, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { NodeFileSystemProvider } from "./node-fs.js";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "karasu-node-fs-test-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("NodeFileSystemProvider", () => {
  it("reads and writes files, and reports existence", async () => {
    const fs = new NodeFileSystemProvider();
    const p = join(tmpDir, "a.txt");
    await fs.writeFile(p, "hello");
    expect(await fs.readFile(p)).toBe("hello");
    expect(await fs.exists(p)).toBe(true);
    expect(await fs.exists(join(tmpDir, "missing.txt"))).toBe(false);
  });

  it("lists directory entries with kind", async () => {
    const fs = new NodeFileSystemProvider();
    await writeFile(join(tmpDir, "file.krs"), "");
    const entries = await fs.readDir(tmpDir);
    const file = entries.find((e) => e.name === "file.krs");
    expect(file?.kind).toBe("file");
  });

  it("throws on unsupported mutations", async () => {
    const fs = new NodeFileSystemProvider();
    await expect(fs.delete()).rejects.toThrow("delete not supported");
    await expect(fs.mkdir()).rejects.toThrow("mkdir not supported");
  });

  describe("documentStatus (#4479)", () => {
    let project: string;
    let entry: string;
    const status = (path: string, fs = new NodeFileSystemProvider()) =>
      fs.documentStatus(join(project, path), entry);

    beforeEach(async () => {
      project = join(await realpath(tmpDir), "project");
      entry = join(project, "models/index.krs");
      await mkdir(join(project, "models"), { recursive: true });
      await mkdir(join(project, "notes/folder.md"), { recursive: true });
      await writeFile(entry, "");
      await writeFile(join(project, "notes/a.md"), "# A");
      await writeFile(join(project, "secret.txt"), "");
      await writeFile(join(project, "../outside.md"), "");
      await symlink(join(project, "../outside.md"), join(project, "notes/escape.md"));
      await symlink(join(project, "secret.txt"), join(project, "notes/disguised.md"));
    });

    afterEach(() => vi.restoreAllMocks());

    it("takes the working directory as the project", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(project);
      expect(await status("notes/a.md")).toBe("found");
      expect(await status("notes/none.md")).toBe("missing");
      expect(await status("notes/folder.md")).toBe("missing");
      expect(await status("../outside.md")).toBe("outside");
      expect(await status("../none.md")).toBe("outside");
    });

    it("judges a symlink by the file it leads to", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(project);
      expect(await status("notes/escape.md")).toBe("outside");
      expect(await status("notes/disguised.md")).toBe("missing");
      await symlink(join(project, ".."), join(project, "up"));
      expect(await status("up/none.md")).toBe("outside");
      expect(await status("up/project/none.md")).toBe("missing");
    });

    it("judges a symlink to nothing by where it leads, and stops in a circle", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(project);
      await symlink("../../gone.md", join(project, "notes/away.md"));
      await symlink("./gone.md", join(project, "notes/here.md"));
      await symlink("./round.md", join(project, "notes/round.md"));
      await symlink("./deep/x", join(project, "notes/deep"));
      await symlink("twice.md/../twice.md", join(project, "notes/twice.md"));
      // `..` after a symlink is of the folder it leads to: this one is no notes/a.md.
      await mkdir(join(project, "else/dir"), { recursive: true });
      await symlink("../else/dir", join(project, "notes/sub"));
      await symlink("sub/../a.md", join(project, "notes/through.md"));
      await symlink("gone/../a.md", join(project, "notes/absent.md"));
      expect(await status("notes/through.md")).toBe("missing");
      expect(await status("notes/absent.md")).toBe("missing");
      expect(await status("notes/away.md")).toBe("outside");
      expect(await status("notes/here.md")).toBe("missing");
      expect(await status("notes/round.md")).toBe("missing");
      expect(await status("notes/twice.md")).toBe("missing");
      expect(await status("notes/deep/a.md")).toBe("missing");
    });

    // Root reads everything.
    it.skipIf(process.getuid?.() === 0)("leaves open what it may not read", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(project);
      await chmod(join(project, "notes/a.md"), 0o000);
      expect(await status("notes/a.md")).toBeUndefined();
      await chmod(join(project, "notes/a.md"), 0o644);
      await chmod(join(project, "notes"), 0o000);
      try {
        expect(await status("notes/a.md")).toBeUndefined();
        expect(await status("notes/none.md")).toBeUndefined();
      } finally {
        await chmod(join(project, "notes"), 0o755);
      }
      expect(await status("notes/a.md")).toBe("found");
    });

    it("takes the folder of an entry outside the working directory", async () => {
      vi.spyOn(process, "cwd").mockReturnValue(join(project, "notes"));
      expect(await status("notes/a.md")).toBe("outside");
      await writeFile(join(project, "models/b.md"), "");
      expect(await status("models/b.md")).toBe("found");
    });

    it("does not look for the documents of text from stdin", async () => {
      expect(await status("notes/a.md", new NodeFileSystemProvider(entry))).toBeUndefined();
    });
  });
});
