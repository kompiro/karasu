import { describe, expect, it, vi } from "vitest";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "./observable-provider.js";
import type { TabChannel } from "./tab-channel.js";
import type { OutsideEvent } from "./tab-store.js";

/** Two providers over one store, as two tabs have them. */
function twoTabs() {
  const delegate = new InMemoryFileSystemProvider();
  const listeners = [new Set<(e: OutsideEvent) => void>(), new Set<(e: OutsideEvent) => void>()];
  const sent: OutsideEvent[] = [];
  const channel = (own: number): TabChannel => ({
    send: (event) => {
      if (own === 0) sent.push(event);
      for (const listener of listeners[1 - own]) listener(event);
    },
    listen: (callback) => {
      listeners[own].add(callback);
      return { dispose: () => listeners[own].delete(callback) };
    },
  });
  const here = new ObservableFileSystemProvider(delegate, channel(0));
  const other = new ObservableFileSystemProvider(delegate, channel(1));
  return { delegate, here, other, sent };
}

/** Has the next read of `path` wait. Resolves `begun` once it is under way. */
function holdRead(delegate: InMemoryFileSystemProvider, path: string) {
  const read = delegate.readFile.bind(delegate);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let begin = () => {};
  const begun = new Promise<void>((resolve) => (begin = resolve));
  let first = true;
  vi.spyOn(delegate, "readFile").mockImplementation(async (at) => {
    if (at === path && first) {
      first = false;
      begin();
      await held;
    }
    return read(at);
  });
  return { begun, release };
}

// #4478
describe("ObservableFileSystemProvider with other tabs", () => {
  it("tells the other tabs of a write, a deletion, and where a renamed file went", async () => {
    const { here, sent } = twoTabs();
    await here.writeFile("/p/a.krs", "1");
    await here.writeFile("/p/a.krs", "2");
    await here.deleteMoved("/p/a.krs", "/p/b.krs");
    await here.mkdir("/p/dir");
    await here.delete("/p/dir");
    expect(sent).toEqual([
      { type: "create", path: "/p/a.krs" },
      { type: "change", path: "/p/a.krs" },
      { type: "delete", path: "/p/a.krs", movedTo: "/p/b.krs" },
      { type: "create", path: "/p/dir" },
      { type: "delete", path: "/p/dir" },
    ]);
  });

  it("says nothing of what is below a dot-prefixed name", async () => {
    const { here, sent } = twoTabs();
    await here.writeFile("/p/.snapshots/1.json", "{}");
    await here.writeFile("/p/.karasu-paste-compare.krs", "");
    expect(sent).toEqual([]);
  });

  // TPL-1535: `watch` is for the writes of this tab, which replace the editor's buffer.
  it("hears of the other tab through `watchOutside` only, below the path asked for", async () => {
    const { here, other } = twoTabs();
    const own = vi.fn<(event: unknown) => void>();
    const outside = vi.fn<(event: unknown) => void>();
    here.watch("/", own);
    const listening = here.watchOutside("/p", outside);

    await other.writeFile("/p/a.krs", "");
    await other.writeFile("/pq/a.krs", "");
    expect(own).not.toHaveBeenCalled();
    expect(outside.mock.calls).toEqual([[{ type: "create", path: "/p/a.krs" }]]);

    await here.writeFile("/p/b.krs", "");
    expect(outside).toHaveBeenCalledTimes(1);
    listening.dispose();
    await other.writeFile("/p/a.krs", "x");
    expect(outside).toHaveBeenCalledTimes(1);
  });

  describe("followMove", () => {
    async function savedAt(path: string) {
      const tabs = twoTabs();
      await tabs.here.writeFile(path, "old");
      tabs.here.setInStep(path, "old");
      return tabs;
    }

    it("has saves that wait write under the new name, in order, before later ones", async () => {
      const { delegate, here, other } = await savedAt("/p/dir/a.krs");
      const { begun, release } = holdRead(delegate, "/p/dir/a.krs");
      const saves = [here.save("/p/dir/a.krs", "one"), here.save("/p/dir/a.krs", "two")];
      await begun;
      await other.writeFile("/p/lib/a.krs", "old");
      await other.deleteMoved("/p/dir", "/p/lib");

      here.followMove("/p/dir", "/p/lib");
      saves.push(here.save("/p/lib/a.krs", "three"));
      release();

      expect(await Promise.all(saves)).toEqual(["saved", "saved", "saved"]);
      expect(await delegate.readFile("/p/lib/a.krs")).toBe("three");
      expect(await delegate.exists("/p/dir/a.krs")).toBe(false);
      expect(here.contentInStep("/p/lib/a.krs")).toBe("three");
      expect(here.contentInStep("/p/dir/a.krs")).toBeUndefined();
    });

    it("reports what the file has under the new name instead of writing over it", async () => {
      const { delegate, here } = await savedAt("/p/a.krs");
      const { begun, release } = holdRead(delegate, "/p/a.krs");
      const save = here.save("/p/a.krs", "mine");
      await begun;
      await delegate.writeFile("/p/b.krs", "theirs");
      await delegate.delete("/p/a.krs");
      here.followMove("/p/a.krs", "/p/b.krs");
      release();

      expect(await save).toEqual({ conflict: "theirs" });
      expect(await delegate.readFile("/p/b.krs")).toBe("theirs");
      expect(await delegate.exists("/p/a.krs")).toBe(false);
    });

    it("saves again under the new name what it was writing to the old one", async () => {
      const { delegate, here } = await savedAt("/p/a.krs");
      const write = delegate.writeFile.bind(delegate);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      const spy = vi.spyOn(delegate, "writeFile").mockImplementationOnce(async (path, content) => {
        await held;
        await write(path, content);
      });
      const save = here.save("/p/a.krs", "typed");
      await vi.waitFor(() => expect(spy).toHaveBeenCalled());
      await write("/p/b.krs", "old");
      await delegate.delete("/p/a.krs");
      here.followMove("/p/a.krs", "/p/b.krs");
      release();

      expect(await save).toBe("saved");
      expect(await delegate.readFile("/p/b.krs")).toBe("typed");
      expect(here.contentInStep("/p/b.krs")).toBe("typed");
    });

    it("looks for the outside content under the new name", async () => {
      const { delegate, here } = await savedAt("/p/a.krs");
      const { begun, release } = holdRead(delegate, "/p/a.krs");
      const taken = here.takeOutside("/p/a.krs", "old", "mine");
      await begun;
      await delegate.writeFile("/p/b.krs", "old");
      await delegate.delete("/p/a.krs");
      here.followMove("/p/a.krs", "/p/b.krs");
      release();

      expect(await taken).toBe("unchanged");
      expect(await delegate.exists("/p/a.krs")).toBe(false);
    });

    it("leaves a save of another file, and one that has ended, alone", async () => {
      const { delegate, here } = await savedAt("/p/a.krs");
      await here.save("/p/a.krs", "ended");
      const other = here.save("/p/ab.krs", "other");
      here.followMove("/p/a", "/p/z");
      here.followMove("/p/a.krs", "/p/z.krs");
      expect(await other).toBe("saved");
      expect(await delegate.readFile("/p/ab.krs")).toBe("other");
      expect(await delegate.exists("/p/z.krs")).toBe(false);
    });
  });
});
