import { describe, expect, it, vi } from "vitest";
import { InMemoryFileSystemProvider, type FsEvent } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "./observable-provider.js";

function setup() {
  const delegate = new InMemoryFileSystemProvider();
  const fs = new ObservableFileSystemProvider(delegate);
  const events: FsEvent[] = [];
  const dispose = fs.watch("/", (e) => events.push(e));
  return { delegate, fs, events, dispose };
}

describe("ObservableFileSystemProvider", () => {
  describe("writeFile", () => {
    it("emits `create` when the file does not exist yet", async () => {
      const { fs, events } = setup();
      await fs.writeFile("/a.krs", "hello");
      expect(events).toEqual([{ type: "create", path: "/a.krs" }]);
    });

    it("emits `change` when the file already exists", async () => {
      const { fs, events } = setup();
      await fs.writeFile("/a.krs", "first");
      events.length = 0;
      await fs.writeFile("/a.krs", "second");
      expect(events).toEqual([{ type: "change", path: "/a.krs" }]);
    });

    it("normalizes the emitted path", async () => {
      const { fs, events } = setup();
      await fs.writeFile("/dir/./nested/../a.krs", "x");
      expect(events[0].path).toBe("/dir/a.krs");
    });
  });

  describe("delete and mkdir", () => {
    it("emits `delete` after a successful delete", async () => {
      const { fs, events } = setup();
      await fs.writeFile("/a.krs", "x");
      events.length = 0;
      await fs.delete("/a.krs");
      expect(events).toEqual([{ type: "delete", path: "/a.krs" }]);
    });

    it("emits `create` for mkdir", async () => {
      const { fs, events } = setup();
      await fs.mkdir("/sub");
      expect(events).toEqual([{ type: "create", path: "/sub" }]);
    });
  });

  // Per-keystroke saves: OPFS commits on close(), so a shorter write could
  // otherwise overtake an older one and leave its content on disk (#1535).
  it("commits writes to one path in the order they were asked for, one at a time", async () => {
    const { fs, delegate } = setup();
    const committed: string[] = [];
    let active = 0;
    let delay = 12;
    vi.spyOn(delegate, "writeFile").mockImplementation(async (_path, content) => {
      expect(++active).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, (delay -= 4)));
      committed.push(content);
      active--;
    });
    await Promise.all(["v1", "v2", "v3"].map((content) => fs.writeFile("/a.krs", content)));
    expect(committed).toEqual(["v1", "v2", "v3"]);
  });

  describe("update (serialized read-modify-write)", () => {
    it("reads current content, applies transform, and writes it back", async () => {
      const { fs } = setup();
      await fs.writeFile("/a.krs.style", "edge { color: red; }\n");
      await fs.update("/a.krs.style", (current) => current + "service { shape: box; }\n");
      expect(await fs.readFile("/a.krs.style")).toBe(
        "edge { color: red; }\nservice { shape: box; }\n",
      );
    });

    it("treats a missing file as empty and emits `create`", async () => {
      const { fs, events } = setup();
      await fs.update("/new.krs.style", (current) => current + "edge { color: red; }\n");
      expect(await fs.readFile("/new.krs.style")).toBe("edge { color: red; }\n");
      expect(events).toEqual([{ type: "create", path: "/new.krs.style" }]);
    });

    // #1563 (TPL-1535): a read-modify-write must be atomic per path so a
    // concurrent writer can't clobber it. Two appends fired together must BOTH
    // land — without serialization they'd both read the same base and the later
    // write would drop the earlier append (a lost update).
    it("serializes concurrent updates to the same path (no lost update)", async () => {
      const { fs } = setup();
      await fs.writeFile("/a.krs.style", "");
      await Promise.all([
        fs.update("/a.krs.style", (c) => c + "X\n"),
        fs.update("/a.krs.style", (c) => c + "Y\n"),
      ]);
      const result = await fs.readFile("/a.krs.style");
      expect(result).toContain("X\n");
      expect(result).toContain("Y\n");
      expect(result.length).toBe(4); // both 2-char lines present; neither clobbered
    });

    // A plain writeFile fired alongside an update must not interleave between
    // the update's read and write: the editor's auto-save (writeFile) and the
    // GUI append (update) on the same open .krs.style file (#1563).
    it("serializes a writeFile against an update on the same path", async () => {
      const { fs } = setup();
      await fs.writeFile("/a.krs.style", "base\n");
      await Promise.all([
        fs.writeFile("/a.krs.style", "editor-save\n"),
        fs.update("/a.krs.style", (c) => c + "appended\n"),
      ]);
      const result = await fs.readFile("/a.krs.style");
      // Either order is a valid serial outcome; the buggy lost-update result
      // ("appended\n" built on the pre-save base, dropping the editor save) must
      // NOT occur.
      expect(["editor-save\nappended\n", "editor-save\n"]).toContain(result);
    });

    it("does not serialize updates to different paths", async () => {
      const { fs } = setup();
      await Promise.all([
        fs.update("/a.krs.style", () => "a\n"),
        fs.update("/b.krs.style", () => "b\n"),
      ]);
      expect(await fs.readFile("/a.krs.style")).toBe("a\n");
      expect(await fs.readFile("/b.krs.style")).toBe("b\n");
    });
  });

  describe("readFile waits for the writes asked for before it (#4057)", () => {
    it("reads what a queued write, update or delete leaves", async () => {
      const { fs } = setup();
      await fs.writeFile("/a.krs", "old");

      void fs.writeFile("/a.krs", "new");
      expect(await fs.readFile("/a.krs")).toBe("new");

      void fs.update("/a.krs", (current) => `${current}+more`);
      expect(await fs.readFile("/a.krs")).toBe("new+more");

      void fs.delete("/a.krs");
      await expect(fs.readFile("/a.krs")).rejects.toThrow("ENOENT");
    });

    it("does not wait for a later write, nor for one to another file", async () => {
      const { fs, delegate } = setup();
      await fs.writeFile("/a.krs", "a");
      await fs.writeFile("/b.krs", "b");

      const before = fs.readFile("/a.krs");
      const later = fs.writeFile("/a.krs", "later");
      expect(await before).toBe("a");
      await later;

      vi.spyOn(delegate, "writeFile").mockImplementation(() => new Promise(() => {}));
      void fs.writeFile("/b.krs", "never lands");
      expect(await fs.readFile("/a.krs")).toBe("later");
    });

    // The file's first read: no write to it was asked for before.
    it("holds a write back until a read asked for before it has returned", async () => {
      const { fs, delegate } = setup();
      await delegate.writeFile("/a.krs", "old");
      const steps: string[] = [];
      vi.spyOn(delegate, "readFile").mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        steps.push("read");
        return "old";
      });
      vi.spyOn(delegate, "writeFile").mockImplementation(async () => {
        steps.push("write");
      });
      const read = fs.readFile("/a.krs");
      await fs.writeFile("/a.krs", "new");
      expect(await read).toBe("old");
      expect(steps).toEqual(["read", "write"]);
    });

    it("reads the content on disk after a write that failed", async () => {
      const { fs, delegate } = setup();
      await fs.writeFile("/a.krs", "kept");
      vi.spyOn(delegate, "writeFile").mockRejectedValueOnce(new Error("quota"));
      const failed = fs.writeFile("/a.krs", "lost");
      expect(await fs.readFile("/a.krs")).toBe("kept");
      await expect(failed).rejects.toThrow("quota");
    });
  });

  // Another tab writes to the delegate: this provider hears nothing of it.
  describe("content in step with the editor (#4075)", () => {
    const path = "/a.krs";
    async function edited() {
      const env = setup();
      await env.delegate.writeFile(path, "base");
      env.fs.setInStep(path, "base");
      return { ...env, disk: () => env.delegate.readFile(path) };
    }

    it("saves over the content the editor had, and compares the next save with that", async () => {
      const { fs, disk } = await edited();
      const saves = [fs.save(path, "one"), fs.save(path, "two")];
      expect(await Promise.all(saves)).toEqual(["saved", "saved"]);
      expect(await disk()).toBe("two");
    });

    it("writes nothing over a change from another tab, however often it is asked", async () => {
      const { delegate, fs, events, disk } = await edited();
      await delegate.writeFile(path, "other");
      expect(await fs.save(path, "mine")).toEqual({ conflict: "other" });
      expect(await fs.save(path, "mine 2")).toEqual({ conflict: "other" });
      expect(await disk()).toBe("other");
      expect(events).toEqual([]);
    });

    it("does not take a read as seen by the editor", async () => {
      const { delegate, fs } = await edited();
      await delegate.writeFile(path, "other");
      await fs.readFile(path);
      expect(await fs.save(path, "mine")).toEqual({ conflict: "other" });
    });

    it("agrees with another tab that wrote the same content", async () => {
      const { delegate, fs } = await edited();
      await delegate.writeFile(path, "mine");
      expect(await fs.save(path, "mine")).toBe("saved");
      expect(fs.contentInStep(path)).toBe("mine");
    });

    it("creates a file that is gone, and one it has no content for", async () => {
      const { delegate, fs, disk } = await edited();
      await delegate.delete(path);
      expect(await fs.save(path, "mine")).toBe("saved");
      expect(await disk()).toBe("mine");
      expect(await fs.save("/new.krs", "new")).toBe("saved");
      expect(fs.contentInStep("/new.krs")).toBe("new");
    });

    it("writes nothing when the file is there and cannot be read", async () => {
      const { delegate, fs, disk } = await edited();
      const read = vi.spyOn(delegate, "readFile").mockRejectedValue(new Error("busy"));
      await expect(fs.save(path, "mine")).rejects.toThrow("busy");
      await expect(fs.update(path, (current) => `${current}+`)).rejects.toThrow("busy");
      read.mockRestore();
      expect(await disk()).toBe("base");
    });

    it.each(["update", "writeFile"] as const)("moves along with a %s from this tab", async (by) => {
      const { fs } = await edited();
      await (by === "update" ? fs.update(path, () => "ours") : fs.writeFile(path, "ours"));
      expect(await fs.save(path, "mine")).toBe("saved");
    });

    it("still finds a change from another tab after an update was added to it", async () => {
      const { delegate, fs, disk } = await edited();
      await delegate.writeFile(path, "other");
      await fs.update(path, (current) => `${current}+ours`);
      expect(await disk()).toBe("other+ours");
      expect(await fs.save(path, "mine")).toEqual({ conflict: "other+ours" });
    });

    it("takes the outside content only while it is what was shown", async () => {
      const { delegate, fs, disk } = await edited();
      await delegate.writeFile(path, "other");
      expect(await fs.takeOutside(path, "other", "mine")).toBe("unchanged");
      expect(await fs.takeOutside(path, "older", "mine")).toEqual({ conflict: "other" });
      expect(await fs.takeOutside(path, "older", "other")).toBe("saved");
      await delegate.delete(path);
      expect(await fs.takeOutside(path, "other", "mine")).toBe("saved");
      expect(await disk()).toBe("mine");
    });

    it("follows a folder that moves, and forgets one that is deleted", async () => {
      const { fs } = setup();
      fs.setInStep("/src/a.krs", "a");
      fs.setInStep("/src2/b.krs", "b");
      fs.moveInStep("/src", "/lib");
      expect(fs.contentInStep("/src/a.krs")).toBeUndefined();
      expect(fs.contentInStep("/lib/a.krs")).toBe("a");
      await fs.mkdir("/lib");
      await fs.delete("/lib");
      expect(fs.contentInStep("/lib/a.krs")).toBeUndefined();
      expect(fs.contentInStep("/src2/b.krs")).toBe("b");
    });
  });

  describe("read ops pass through without emitting", () => {
    it("readFile / readDir / exists are silent", async () => {
      const { fs, events } = setup();
      await fs.writeFile("/a.krs", "x");
      events.length = 0;
      await fs.readFile("/a.krs");
      await fs.readDir("/");
      await fs.exists("/a.krs");
      expect(events).toEqual([]);
    });
  });

  describe("watch", () => {
    it("filters events by rootPath prefix", async () => {
      const delegate = new InMemoryFileSystemProvider();
      const fs = new ObservableFileSystemProvider(delegate);
      const projectEvents: FsEvent[] = [];
      const otherEvents: FsEvent[] = [];
      fs.watch("/project", (e) => projectEvents.push(e));
      fs.watch("/other", (e) => otherEvents.push(e));
      await fs.writeFile("/project/a.krs", "x");
      await fs.writeFile("/other/b.krs", "y");
      expect(projectEvents).toHaveLength(1);
      expect(projectEvents[0].path).toBe("/project/a.krs");
      expect(otherEvents).toHaveLength(1);
      expect(otherEvents[0].path).toBe("/other/b.krs");
    });

    it("treats `/` as ancestor of every path", async () => {
      const delegate = new InMemoryFileSystemProvider();
      const fs = new ObservableFileSystemProvider(delegate);
      const events: FsEvent[] = [];
      fs.watch("/", (e) => events.push(e));
      await fs.writeFile("/deeply/nested/a.krs", "x");
      expect(events).toHaveLength(1);
    });

    it("does not fire a sibling subscription for a non-prefix path", async () => {
      const delegate = new InMemoryFileSystemProvider();
      const fs = new ObservableFileSystemProvider(delegate);
      const events: FsEvent[] = [];
      fs.watch("/foo", (e) => events.push(e));
      // /foobar is not a descendant of /foo even though the string prefix matches
      await fs.writeFile("/foobar/a.krs", "x");
      expect(events).toEqual([]);
    });

    it("dispose removes the subscription", async () => {
      const { fs, events, dispose } = setup();
      dispose.dispose();
      await fs.writeFile("/a.krs", "x");
      expect(events).toEqual([]);
    });

    it("supports multiple concurrent subscribers on the same root", async () => {
      const delegate = new InMemoryFileSystemProvider();
      const fs = new ObservableFileSystemProvider(delegate);
      const a = vi.fn<(event: FsEvent) => void>();
      const b = vi.fn<(event: FsEvent) => void>();
      fs.watch("/", a);
      fs.watch("/", b);
      await fs.writeFile("/a.krs", "x");
      expect(a).toHaveBeenCalledTimes(1);
      expect(b).toHaveBeenCalledTimes(1);
    });
  });

  describe("error handling", () => {
    it("does not emit when the delegate write throws", async () => {
      const { events } = setup();
      const failing: typeof InMemoryFileSystemProvider.prototype = Object.assign(
        new InMemoryFileSystemProvider(),
        {
          writeFile: () => Promise.reject(new Error("boom")),
        },
      );
      const fs = new ObservableFileSystemProvider(failing);
      fs.watch("/", (e) => events.push(e));
      await expect(fs.writeFile("/a.krs", "x")).rejects.toThrow("boom");
      expect(events).toEqual([]);
    });

    it("treats an `exists` failure as `create` (does not block the write)", async () => {
      const delegate = new InMemoryFileSystemProvider();
      // Replace exists with a thrower; writeFile must still succeed and emit `create`.
      delegate.exists = () => Promise.reject(new Error("exists failed"));
      const fs = new ObservableFileSystemProvider(delegate);
      const events: FsEvent[] = [];
      fs.watch("/", (e) => events.push(e));
      await fs.writeFile("/a.krs", "x");
      expect(events).toEqual([{ type: "create", path: "/a.krs" }]);
    });
  });
});
