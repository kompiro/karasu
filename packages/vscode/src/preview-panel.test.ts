import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What the panel needs of VS Code: folders that are watched, and editors that are open. */
const state = vi.hoisted(() => ({
  workspace: [] as string[],
  open: new Map<string, string>(),
  watchers: new Map<string, (path: string) => void>(),
}));

vi.mock("vscode", () => {
  const uri = (fsPath: string) => ({ scheme: "file", fsPath, toString: () => `file://${fsPath}` });
  return {
    Uri: { file: uri },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    env: { language: "en" },
    FileSystemError: class extends Error {},
    RelativePattern: class {
      constructor(readonly base: { fsPath: string }) {}
    },
    ViewColumn: { Beside: -2 },
    window: {
      activeColorTheme: { kind: 1 },
      onDidChangeActiveColorTheme: () => ({ dispose() {} }),
      createWebviewPanel: () => {
        throw new Error("replaced by each test");
      },
    },
    workspace: {
      get workspaceFolders() {
        return state.workspace.map((folder) => ({ uri: uri(folder) }));
      },
      get textDocuments() {
        return [...state.open].map(([path, text]) => ({ uri: uri(path), getText: () => text }));
      },
      fs: { readFile: async (file: { fsPath: string }) => fs.readFile(file.fsPath) },
      createFileSystemWatcher: ({ base }: { base: { fsPath: string } }) => {
        const listeners: ((file: unknown) => void)[] = [];
        const on = (listener: (file: unknown) => void) => void listeners.push(listener);
        state.watchers.set(base.fsPath, (path) => listeners[0](uri(path)));
        return {
          onDidChange: on,
          onDidCreate: on,
          onDidDelete: on,
          dispose: () => state.watchers.delete(base.fsPath),
        };
      },
    },
  };
});

const vscode = await import("vscode");
const { PreviewPanel } = await import("./preview-panel.js");

type Posted = { type: string; id?: number; ok?: boolean; value?: unknown; paths?: string[] };

describe("PreviewPanel, for files outside the workspace (#4481)", () => {
  let base: string;
  let posted: Posted[];
  let receive: (message: unknown) => void;
  let panel: ReturnType<typeof PreviewPanel.create>;
  const onRevealNode = vi.fn<(nodeId: string, filePath: string) => void>();
  const at = (path: string) => nodePath.join(base, path);
  const document = (path: string) =>
    ({ uri: vscode.Uri.file(at(path)) }) as unknown as Parameters<typeof PreviewPanel.create>[1];

  let lastId = 0;
  const ask = async (op: string, path: string) => {
    const id = ++lastId;
    receive({ type: "fs", id, op, path: at(path) });
    await expect.poll(() => posted.some((m) => m.id === id)).toBe(true);
    return posted.find((m) => m.id === id)!;
  };
  const changes = () => posted.filter((m) => m.type === "filesChanged").map((m) => m.paths);

  beforeEach(async () => {
    base = await fs.realpath(await fs.mkdtemp(nodePath.join(os.tmpdir(), "preview-panel-")));
    for (const folder of ["ws", "out/notes", "next"]) {
      await fs.mkdir(at(folder), { recursive: true });
    }
    await fs.writeFile(at("out/index.krs"), "system S {}");
    await fs.writeFile(at("out/notes/A.md"), "# A");
    await fs.writeFile(at("next/index.krs"), "system N {}");
    state.workspace = [at("ws")];
    state.open.clear();
    state.watchers.clear();
    posted = [];
    onRevealNode.mockClear();
    vi.spyOn(vscode.window, "createWebviewPanel").mockReturnValue({
      onDidDispose: () => ({ dispose() {} }),
      dispose() {},
      webview: {
        cspSource: "",
        asWebviewUri: (uri: unknown) => uri,
        onDidReceiveMessage: (listener: typeof receive) => {
          receive = listener;
          return { dispose() {} };
        },
        postMessage: async (message: Posted) => posted.push(message),
      },
    } as unknown as ReturnType<typeof vscode.window.createWebviewPanel>);
    const assets = { uri: (name: string) => name, path: (name: string) => name };
    panel = PreviewPanel.create(
      { assets, onRevealNode, onDispose() {} } as unknown as Parameters<
        typeof PreviewPanel.create
      >[0],
      document("out/index.krs"),
    );
    receive({ type: "ready" });
  });
  afterEach(async () => {
    panel.dispose();
    vi.restoreAllMocks();
    await fs.rm(base, { recursive: true, force: true });
  });

  it("reports a change on disk in a folder that it read from", async () => {
    await ask("readFile", "out/index.krs");
    expect((await ask("documentStatus", "out/notes/A.md")).value).toBe("found");
    expect([...state.watchers.keys()].sort()).toEqual([at("out"), at("out/notes")]);
    state.watchers.get(at("out/notes"))!(at("out/notes/A.md"));
    state.watchers.get(at("out/notes"))!(at("out/notes/other.md"));
    expect(changes()).toEqual([[at("out/notes/A.md")]]);
  });

  it("reads an SVG file, its unsaved edit first, and reports a change of it (#4501)", async () => {
    await fs.writeFile(at("out/pay.svg"), "disk");
    await fs.writeFile(at("ws/team.svg"), "team");
    await fs.writeFile(at("next/other.svg"), "other");
    expect((await ask("readFile", "out/pay.svg")).value).toBe("disk");
    state.open.set(at("out/pay.svg"), "unsaved");
    expect((await ask("readFile", "out/pay.svg")).value).toBe("unsaved");
    expect((await ask("readFile", "ws/team.svg")).value).toBe("team");
    expect(await ask("readFile", "next/other.svg")).toMatchObject({ ok: false, notFound: false });
    expect(await ask("readFile", "out/gone.svg")).toMatchObject({ ok: false, notFound: true });
    for (const name of ["pay.svg", "gone.svg", "unasked.svg"]) {
      state.watchers.get(at("out"))!(at(`out/${name}`));
    }
    expect(changes()).toEqual([[at("out/pay.svg")], [at("out/gone.svg")]]);
  });

  it("reports a file that comes after it was asked for, with its folder or without", async () => {
    await fs.mkdir(at("out/icons"));
    await ask("readFile", "out/icons/pay.svg");
    await ask("readFile", "out/later/deep/team.svg");
    await ask("readFile", "out/parts/api.krs");
    await ask("readFile", "next/parts/api.krs");
    expect([...state.watchers.keys()].sort()).toEqual([at("out"), at("out/icons")]);
    state.watchers.get(at("out/icons"))!(at("out/icons/pay.svg"));
    state.watchers.get(at("out"))!(at("out/later"));
    state.watchers.get(at("out"))!(at("out/parts"));
    expect(changes()).toEqual([
      [at("out/icons/pay.svg")],
      [at("out/later/deep/team.svg")],
      [at("out/parts/api.krs")],
    ]);
  });

  // TPL-168: what is created outside is not the preview's to know.
  it("watches no folder outside for a file that is missing", async () => {
    await fs.mkdir(at("private"));
    await fs.symlink(at("private"), at("out/link"));
    for (const path of ["out/link/a.krs", "out/link/b/a.krs", "out/link/a.svg", "next/a.krs"]) {
      await ask("readFile", path);
    }
    expect([...state.watchers.keys()]).toEqual([]);
    await fs.rm(at("out"), { recursive: true });
    await ask("readFile", "out/index.krs");
    expect([...state.watchers.keys()]).toEqual([at("out")]);
  });

  it("stops watching for another entry, and for what was asked before it", async () => {
    await ask("readFile", "out/index.krs");
    const late = ask("readFile", "out/index.krs");
    panel.showEntry(document("next/index.krs"));
    await late;
    expect([...state.watchers.keys()]).toEqual([]);
    await ask("readFile", "next/index.krs");
    expect([...state.watchers.keys()]).toEqual([at("next")]);
    panel.dispose();
    expect([...state.watchers.keys()]).toEqual([]);
  });

  it("does not report a file that it did not read", async () => {
    panel.showEntry(document("next/index.krs"));
    await fs.writeFile(at("out/secret.txt"), "");
    for (const path of ["out/secret.txt", "out/absent.txt", "out/private.md/x.krs"]) {
      expect((await ask("readFile", path)).ok).toBe(false);
    }
    await ask("readFile", "out/index.krs");
    for (const name of ["secret.txt", "absent.txt", "private.md"]) {
      state.watchers.get(at("out"))!(at(`out/${name}`));
    }
    expect(changes()).toEqual([]);
  });

  it("jumps to the editor that holds the file behind a symlink", async () => {
    await fs.symlink("new.krs", at("out/model.krs"));
    state.open.set(at("out/new.krs"), "system S {}");
    receive({ type: "revealNode", nodeId: "S", filePath: at("out/model.krs") });
    await expect.poll(() => onRevealNode.mock.calls.length).toBe(1);
    expect(onRevealNode.mock.calls[0].slice(0, 2)).toEqual(["S", at("out/new.krs")]);
  });
});
