import { matchesGlob } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Listener = (event: unknown) => void;

const state = vi.hoisted(() => ({
  listeners: new Map<string, Listener>(),
  watchers: [] as { glob: string; change?: Listener }[],
}));

vi.mock("vscode", () => {
  const on = (name: string) => (listener: Listener) => {
    state.listeners.set(name, listener);
    return { dispose() {} };
  };
  return {
    Disposable: { from: () => ({ dispose() {} }) },
    workspace: {
      onDidChangeTextDocument: on("edit"),
      onDidCloseTextDocument: on("close"),
      createFileSystemWatcher: (glob: string) => {
        const watcher: (typeof state.watchers)[number] = { glob };
        state.watchers.push(watcher);
        return {
          onDidChange: (listener: Listener) => void (watcher.change = listener),
          onDidCreate() {},
          onDidDelete() {},
        };
      },
    },
  };
});

const { watchDisk, watchEditors } = await import("./disk-watcher.js");

const KINDS = ["/ws/a.krs", "/ws/a.krs.style", "/ws/a.md", "/ws/icons/a.svg", "/ws/icons/A.SVG"];

describe("what redraws the preview (TPL-2996)", () => {
  beforeEach(() => {
    state.listeners.clear();
    state.watchers.length = 0;
  });

  const document = (fsPath: string, scheme = "file") => ({ uri: { scheme, fsPath } });

  it("is an edit that is not saved, and an editor that closes, of every kind of file", () => {
    const changed: string[] = [];
    watchEditors((path) => changed.push(path));
    for (const path of [...KINDS, "/ws/a.ts"]) {
      state.listeners.get("edit")!({ document: document(path) });
    }
    expect(changed).toEqual(KINDS);
    state.listeners.get("close")!(document("/ws/icons/a.svg"));
    state.listeners.get("close")!(document("/ws/icons/a.svg", "git"));
    expect(changed).toEqual([...KINDS, "/ws/icons/a.svg"]);
  });

  it("is a change on disk of every kind of file", () => {
    const changed: string[] = [];
    watchDisk((path) => changed.push(path));
    for (const path of [...KINDS, "/ws/a.ts"]) {
      for (const { glob, change } of state.watchers) {
        if (change && matchesGlob(path, glob)) change({ scheme: "file", fsPath: path });
      }
    }
    expect(changed).toEqual(KINDS);
  });
});
