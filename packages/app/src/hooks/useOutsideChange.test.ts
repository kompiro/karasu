// @vitest-environment jsdom
import { useReducer, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import type { editor } from "monaco-editor";
import { InMemoryFileSystemProvider } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { appReducer, initialState } from "../state/app-reducer.js";
import { useEdgeDirectionWriter } from "./useEdgeDirectionWriter.js";
import { useEditorDocument } from "./useEditorDocument.js";
import type { EditorSaves } from "./useEditorSaves.js";
import { useFileSelection } from "./useFileSelection.js";
import { useFileTreeOps } from "./useFileTreeOps.js";
import { useOpenFileTracking } from "./useOpenFileTracking.js";
import { useOutsideChange } from "./useOutsideChange.js";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Longer than any chain of reads and writes below. */
const settle = () => wait(80);
/** Past the time in which a press is ignored after the difference changed. */
const pastGuard = () => wait(520);

/** `given` resolves when `give` is called. */
const signal = () => {
  let give = () => {};
  const given = new Promise<void>((resolve) => (give = resolve));
  return { given, give };
};

/** Reads and writes take a while, as they do on OPFS. Another tab writes here directly. */
class SlowDisk extends InMemoryFileSystemProvider {
  failing: "readFile" | "writeFile" | null = null;
  override async readFile(target: string): Promise<string> {
    await wait(3);
    if (this.failing === "readFile") throw new Error("busy");
    return super.readFile(target);
  }
  override async writeFile(target: string, content: string): Promise<void> {
    await wait(3);
    if (this.failing === "writeFile") throw new Error("no space");
    await super.writeFile(target, content);
  }
}

const recompile = () => {};
const A = "/p/index.krs";
const B = "/p/other.krs";

/** The editor and the operations around it over one store, wired as in the app. */
async function setup(files: Record<string, string> = { [A]: "base", [B]: "b" }, open = A) {
  const disk = new SlowDisk();
  for (const [path, content] of Object.entries(files)) await disk.writeFile(path, content);
  const fs = new ObservableFileSystemProvider(disk);
  /** How many times the question was put. */
  let asked = 0;
  let asking = false;
  const failed: string[] = [];
  const onSaveFailed = (path: string) => void failed.push(path);
  const { result } = renderHook(() => {
    const [state, dispatch] = useReducer(appReducer, initialState);
    const { currentFilePath, fileContent, loadedFile } = state;
    const { selectFile, followFileChange, readAfterCopy } = useFileSelection(fs, dispatch);
    const savesRef = useRef<EditorSaves | null>(null);
    const doc = useEditorDocument({
      fs,
      currentFilePath,
      fileContent,
      loadedFile,
      dispatch,
      recompile,
      onSaveFailed,
      savesRef,
    });
    const tracking = useOpenFileTracking({
      currentFilePath,
      fileContent,
      dispatch,
      followFileChange,
      readAfterCopy,
      editorSavesRef: savesRef,
    });
    const ops = useFileTreeOps({
      fs,
      reload: async () => {},
      onFileDeleted: tracking.handleFileDeleted,
      onFileRenamed: tracking.handleFileRenamed,
      onFileRenameStart: tracking.handleFileRenameStart,
      settleSaves: async () => savesRef.current?.settle(),
      confirm: () => true,
    });
    const { onPickEdgeDirection } = useEdgeDirectionWriter({
      fs,
      currentFilePath,
      fileContent,
      handleEditorChange: doc.handleEditorChange,
      trackAfterSaves: doc.trackAfterSaves,
      onSaveFailed,
      recompile,
    });
    const { change } = doc.outsideChange;
    if (change && !asking) asked++;
    asking = change !== null;
    return { state, selectFile, doc, ops, pick: onPickEdgeDirection, change };
  });
  await result.current.selectFile(open);
  await settle();
  return {
    disk,
    fs,
    result,
    asked: () => asked,
    buffer: () => result.current.state.fileContent,
    change: () => result.current.change,
    type: (content: string) => result.current.doc.handleEditorChange(content),
    /** A press at once, whether or not the difference has been up for long enough. */
    press: (keep: "mine" | "outside") => result.current.doc.outsideChange.answer(keep),
    answer: async (keep: "mine" | "outside") => {
      await pastGuard();
      await result.current.doc.outsideChange.answer(keep);
    },
    /** What Monaco would call, once the editor is ready. */
    compose: () => {
      const listeners: Record<string, () => void> = {};
      const on = (name: string) => (listener: () => void) => void (listeners[name] = listener);
      result.current.doc.handleEditorReady({
        onDidCompositionStart: on("start"),
        onDidCompositionEnd: on("end"),
        onDidChangeModel: on("model"),
        onDidDispose: on("dispose"),
      } as unknown as editor.IStandaloneCodeEditor);
      return listeners;
    },
    failed,
    focus: async () => {
      window.dispatchEvent(new Event("focus"));
      await settle();
    },
    /** An edit that meets a change from another tab, up to the question. */
    collide: async () => {
      await disk.writeFile(open, "outside");
      const saved = result.current.doc.handleEditorChange("mine");
      await settle();
      expect(result.current.change).toMatchObject({ path: open, mine: "mine", outside: "outside" });
      return { saved };
    },
  };
}

describe("a file that another tab changed (#4075)", () => {
  // Inside act() React renders only when the callback ends. Here it renders as in the app.
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  let actEnvironment: boolean | undefined;
  beforeEach(() => {
    actEnvironment = env.IS_REACT_ACT_ENVIRONMENT;
    env.IS_REACT_ACT_ENVIRONMENT = false;
  });
  afterEach(() => {
    env.IS_REACT_ACT_ENVIRONMENT = actEnvironment;
    cleanup();
  });

  it("is loaded without a question when the window gets the focus", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "base + outside");
    await t.focus();
    expect(t.buffer()).toBe("base + outside");
    await t.type("base + outside + mine");
    expect(await t.disk.readFile(A)).toBe("base + outside + mine");
    expect(t.asked()).toBe(0);
  });

  it("is loaded when the tab is shown, which may come without a focus", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    document.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(t.buffer()).toBe("outside");
  });

  it.each(["mine", "outside"] as const)(
    "is asked about when an edit comes first, and %s ends up on the disk and in the editor",
    async (keep) => {
      const t = await setup();
      const { saved } = await t.collide();
      expect(await t.disk.readFile(A)).toBe("outside");
      await t.answer(keep);
      expect(await saved).toBe(keep === "mine" ? "saved" : "replaced");
      await settle();
      expect(t.change()).toBeNull();
      expect(t.buffer()).toBe(keep);
      expect(await t.disk.readFile(A)).toBe(keep);

      await t.type(`${keep}, and more`);
      expect(await t.disk.readFile(A)).toBe(`${keep}, and more`);
      expect(t.asked()).toBe(1);
    },
  );

  it("asks once for edits that follow each other, about the last one", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    const saves = ["m", "mi", "mine"].map((content) => t.type(content));
    await settle();
    expect(t.change()).toMatchObject({ mine: "mine", outside: "outside" });
    await t.answer("mine");
    expect(await Promise.all(saves)).toEqual(["saved", "saved", "saved"]);
    expect(await t.disk.readFile(A)).toBe("mine");
    expect(t.asked()).toBe(1);
  });

  it("is loaded without a question when what was typed is taken back", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    expect(await t.type("base")).toBe("replaced");
    await settle();
    expect(t.buffer()).toBe("outside");
    expect(t.asked()).toBe(0);
    await t.type("outside, and more");
    expect(await t.disk.readFile(A)).toBe("outside, and more");
    expect(t.asked()).toBe(0);
  });

  it("asks when more was typed after it was taken back", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    void t.type("base");
    void t.type("mine");
    await settle();
    expect(t.change()).toMatchObject({ mine: "mine", outside: "outside" });
    expect(await t.disk.readFile(A)).toBe("outside");
  });

  it("is asked about with the last text typed, though the save of that failed", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    const read = t.disk.readFile.bind(t.disk);
    vi.spyOn(t.disk, "readFile")
      .mockImplementationOnce(read)
      .mockRejectedValueOnce(new Error("busy"));
    void t.type("m");
    await expect(t.type("mi")).rejects.toThrow("busy");
    await settle();
    expect(t.change()).toMatchObject({ mine: "mi", outside: "outside" });
    await t.answer("mine");
    await settle();
    expect(t.buffer()).toBe("mi");
    expect(await t.disk.readFile(A)).toBe("mi");
  });

  it("asks at the next save, though the diagram has read the change before", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    await t.fs.readFile(A);
    void t.type("mine");
    await settle();
    expect(t.change()).toMatchObject({ outside: "outside" });
  });

  it("asks about an edit whose save had failed", async () => {
    const t = await setup();
    t.disk.failing = "writeFile";
    await expect(t.type("mine")).rejects.toThrow("no space");
    expect(t.failed).toEqual([A]);
    t.disk.failing = null;
    await t.disk.writeFile(A, "outside");
    await t.focus();
    expect(t.change()).toMatchObject({ mine: "mine", outside: "outside" });
    expect(t.buffer()).toBe("mine");
  });

  it("is not loaded while text is being composed", async () => {
    const t = await setup();
    const listeners = t.compose();
    await t.disk.writeFile(A, "outside");
    listeners.start();
    await t.focus();
    expect(t.buffer()).toBe("base");
    // The same key ends one composition and starts the next.
    listeners.end();
    listeners.start();
    await settle();
    await t.focus();
    expect(t.buffer()).toBe("base");
    listeners.end();
    await settle();
    await t.focus();
    expect(t.buffer()).toBe("outside");
  });

  describe("no question for what this tab does by itself", () => {
    it("types on while the saves take their time, and gets the focus in between", async () => {
      const t = await setup();
      let content = "base";
      const saves: Promise<unknown>[] = [];
      for (let i = 0; i < 20; i++) {
        content += i;
        saves.push(t.type(content));
        if (i % 5 === 0) window.dispatchEvent(new Event("focus"));
        await wait(2);
      }
      await Promise.all(saves);
      await settle();
      expect(t.buffer()).toBe(content);
      expect(await t.disk.readFile(A)).toBe(content);
      expect(t.asked()).toBe(0);
    });

    it("picks a direction in the open style file, and types after it", async () => {
      const style = "/p/index.krs.style";
      const t = await setup({ [style]: "" }, style);
      void t.type("/* typed */\n");
      await t.result.current.pick("a->b", "right");
      await settle();
      expect(t.buffer()).toContain("/* typed */");
      expect(t.buffer()).toContain("direction");
      await t.type(`${t.buffer()}/* more */`);
      expect(await t.disk.readFile(style)).toBe(t.buffer());
      expect(t.asked()).toBe(0);
    });
  });

  it("is not looked at by a read that an edit has overtaken", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    window.dispatchEvent(new Event("focus"));
    // The read is out, and this save waits behind it.
    void t.type("mine");
    await settle();
    expect(t.asked()).toBe(1);
    expect(t.buffer()).toBe("mine");
  });

  it("does not put a read of the file left into the next one", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    vi.spyOn(t.disk, "readFile").mockImplementationOnce(async () => {
      await wait(40);
      return "outside";
    });
    window.dispatchEvent(new Event("focus"));
    await t.result.current.selectFile(B);
    await settle();
    expect(t.result.current.state).toMatchObject({ currentFilePath: B, fileContent: "b" });
    expect(t.asked()).toBe(0);
  });

  it("reports a direction whose style file cannot be read, and leaves the file alone", async () => {
    const krs = '@import "look.krs.style"\nbase';
    const t = await setup({ [A]: krs, "/p/look.krs.style": "/* mine */" });
    t.disk.failing = "readFile";
    await expect(t.result.current.pick("a->b", "right")).rejects.toThrow("busy");
    t.disk.failing = null;
    expect(t.failed).toEqual(["/p/look.krs.style"]);
    expect(await t.disk.readFile("/p/look.krs.style")).toBe("/* mine */");
  });

  describe("what the disk has when a button is pressed", () => {
    it("is not decided by a press that was under way when the question came", async () => {
      const t = await setup();
      await t.collide();
      await t.press("mine");
      expect(t.change()).toMatchObject({ mine: "mine", outside: "outside" });
      expect(await t.disk.readFile(A)).toBe("outside");
    });

    it("gets the edit that joins while the answer is carried out", async () => {
      const t = await setup();
      const { saved } = await t.collide();
      await pastGuard();
      const late = t.type("mine and late");
      await t.press("mine");
      expect(await Promise.all([saved, late])).toEqual(["saved", "saved"]);
      await settle();
      expect(t.buffer()).toBe("mine and late");
      expect(await t.disk.readFile(A)).toBe("mine and late");
    });

    it("gets an edit made during the answer, though the save of its own fails", async () => {
      const t = await setup();
      await t.collide();
      await pastGuard();
      const write = t.disk.writeFile.bind(t.disk);
      let writes = 0;
      vi.spyOn(t.disk, "writeFile").mockImplementation(async (path, content) => {
        // The answer's own, the edit's, and the one the answer makes for the edit.
        if (++writes === 2) throw new Error("no space");
        await wait(20);
        await write(path, content);
      });
      const answered = t.press("mine");
      await wait(5);
      const late = t.type("mine and late");
      await expect(late).rejects.toThrow("no space");
      await answered;
      await settle();
      expect(t.buffer()).toBe("mine and late");
      expect(await t.disk.readFile(A)).toBe("mine and late");
    });

    it("does not replace an edit that joins while the other is being taken", async () => {
      const t = await setup();
      await t.collide();
      await pastGuard();
      const answered = t.press("outside");
      void t.type("mine and late");
      await answered;
      await settle();
      expect(t.change()).toMatchObject({ mine: "mine and late", outside: "outside" });
      expect(t.buffer()).toBe("mine and late");
    });

    it("is new: it is shown, and asked about again", async () => {
      const t = await setup();
      const { saved } = await t.collide();
      await t.disk.writeFile(A, "outside 2");
      await t.answer("mine");
      // The second press of a double click.
      await t.press("mine");
      await settle();
      expect(t.change()).toMatchObject({ outside: "outside 2", notice: "changed" });
      expect(await t.disk.readFile(A)).toBe("outside 2");
      await t.answer("outside");
      expect(await saved).toBe("replaced");
      await settle();
      expect(t.buffer()).toBe("outside 2");
    });

    it("takes the first of two presses that come together", async () => {
      const t = await setup();
      const { saved } = await t.collide();
      await pastGuard();
      await Promise.all([t.press("outside"), t.press("mine")]);
      expect(await saved).toBe("replaced");
      await settle();
      expect(t.buffer()).toBe("outside");
      expect(await t.disk.readFile(A)).toBe("outside");
    });

    it("is not replaced by the focus alone", async () => {
      const t = await setup();
      await t.collide();
      await t.disk.writeFile(A, "outside 2");
      await t.focus();
      expect(t.change()).toMatchObject({ outside: "outside", notice: null });
      expect(t.buffer()).toBe("mine");
    });

    it.each(["mine", "outside"] as const)("is mine by now, and %s was chosen", async (keep) => {
      const t = await setup();
      const { saved } = await t.collide();
      await t.disk.writeFile(A, "mine");
      await t.answer(keep);
      expect(await saved).toBe("saved");
      await settle();
      expect(t.change()).toBeNull();
      expect(t.buffer()).toBe("mine");
    });

    it.each(["mine", "outside"] as const)("is gone, and %s was chosen", async (keep) => {
      const t = await setup();
      const { saved } = await t.collide();
      await t.disk.delete(A);
      await t.answer(keep);
      expect(await saved).toBe("saved");
      await settle();
      expect(await t.disk.readFile(A)).toBe("mine");
      expect(t.buffer()).toBe("mine");
    });

    it.each([
      ["mine", "readFile"],
      ["outside", "readFile"],
      ["mine", "writeFile"],
    ] as const)("cannot be used: %s stays a question when %s fails", async (keep, method) => {
      const t = await setup();
      const { saved } = await t.collide();
      t.disk.failing = method;
      await t.answer(keep);
      await settle();
      expect(t.change()).toMatchObject({ mine: "mine", outside: "outside", notice: "failed" });
      t.disk.failing = null;
      expect(await t.disk.readFile(A)).toBe("outside");
      await t.answer(keep);
      expect(await saved).toBe(keep === "mine" ? "saved" : "replaced");
      expect(await t.disk.readFile(A)).toBe(keep);
    });
  });

  describe("an operation right after the edit", () => {
    it.each(["mine", "outside"] as const)("another file is opened, %s is kept", async (keep) => {
      const t = await setup();
      await t.disk.writeFile(A, "outside");
      const saved = t.type("mine");
      await t.result.current.selectFile(B);
      await settle();
      expect(t.change()).toMatchObject({ path: A });
      await t.answer(keep);
      await saved;
      await settle();
      expect(t.result.current.state).toMatchObject({ currentFilePath: B, fileContent: "b" });
      expect(await t.disk.readFile(A)).toBe(keep);
      expect(await t.disk.readFile(B)).toBe("b");
    });

    it("the file is deleted: nothing is asked", async () => {
      const t = await setup();
      await t.disk.writeFile(A, "outside");
      const saved = t.type("mine");
      await t.result.current.ops.deleteItem(A);
      expect(await saved).toBe("replaced");
      await settle();
      expect(t.asked()).toBe(0);
      expect(await t.disk.exists(A)).toBe(false);
    });

    it.each(["mine", "outside"] as const)("the file is renamed, %s is kept", async (keep) => {
      const t = await setup();
      await t.disk.writeFile(A, "outside");
      const saved = t.type("mine");
      const renamed = t.result.current.ops.renameItem(A, "new.krs", "file");
      await settle();
      expect(await t.disk.exists(A)).toBe(true);
      await t.answer(keep);
      await saved;
      await renamed;
      await settle();
      expect(t.result.current.state.currentFilePath).toBe("/p/new.krs");
      expect(t.buffer()).toBe(keep);
      expect(await t.disk.readFile("/p/new.krs")).toBe(keep);
      expect(await t.disk.exists(A)).toBe(false);
      expect(t.asked()).toBe(1);
    });

    it.each(["mine", "outside"] as const)("a direction is picked, %s is kept", async (keep) => {
      const t = await setup();
      await t.disk.writeFile(A, "outside");
      const saved = t.type("mine");
      await wait(0);
      const picked = t.result.current.pick("a->b", "right");
      await settle();
      expect(await t.disk.exists("/p/index.krs.style")).toBe(false);
      await t.answer(keep);
      await saved;
      await picked;
      await settle();
      expect(await t.disk.exists("/p/index.krs.style")).toBe(keep === "mine");
      expect(await t.disk.readFile(A)).toBe(
        keep === "mine" ? '@import "index.krs.style"\nmine' : "outside",
      );
    });
  });

  it("adds the import to the last text of a file left right after the pick", async () => {
    const t = await setup();
    const write = t.disk.writeFile.bind(t.disk);
    // Long enough to open the other file before the first save ends.
    vi.spyOn(t.disk, "writeFile").mockImplementation(async (path, content) => {
      await wait(40);
      await write(path, content);
    });
    void t.type("one");
    await wait(0);
    const picked = t.result.current.pick("a->b", "right");
    void t.type("one two");
    await wait(0);
    await t.result.current.selectFile(B);
    await picked;
    await settle();
    expect(await t.disk.readFile(A)).toBe('@import "index.krs.style"\none two');
    expect(t.buffer()).toBe("b");
    expect(t.asked()).toBe(0);
  });

  it("keeps a direction picked in one file when the edit of another is given up", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    const saved = t.type("mine");
    await t.result.current.selectFile(B);
    await settle();
    expect(t.change()).toMatchObject({ path: A });
    const picked = t.result.current.pick("a->b", "right");
    await t.answer("outside");
    expect(await saved).toBe("replaced");
    await picked;
    await settle();
    expect(await t.disk.readFile(A)).toBe("outside");
    expect(await t.disk.readFile(B)).toBe('@import "other.krs.style"\nb');
    expect(await t.disk.exists("/p/other.krs.style")).toBe(true);
  });

  // Wherever the pick is by then: reading, writing the import, or writing the rule.
  describe.each([0, 5, 10, 15, 20, 25])("%i ms after a pick in a file left", (ms) => {
    const pickAndLeave = async () => {
      const t = await setup();
      void t.type("typed");
      await wait(0);
      const picked = t.result.current.pick("a->b", "right");
      await t.result.current.selectFile(B);
      await wait(ms);
      return { t, picked };
    };

    it("a rename takes the import along", async () => {
      const { t, picked } = await pickAndLeave();
      await t.result.current.ops.renameItem(A, "new.krs", "file");
      await picked;
      await settle();
      expect(await t.disk.readFile("/p/new.krs")).toBe('@import "index.krs.style"\ntyped');
      expect(await t.disk.exists(A)).toBe(false);
      expect(t.failed).toEqual([]);
    });

    it("a deletion is not undone by the import", async () => {
      const { t, picked } = await pickAndLeave();
      await t.result.current.ops.deleteItem(A);
      await picked;
      await settle();
      expect(await t.disk.exists(A)).toBe(false);
      expect(t.failed).toEqual([]);
    });
  });

  it("leaves the newer text alone when the file is opened again during the pick", async () => {
    const t = await setup();
    const leftTheFile = signal();
    const oldRead = signal();
    const changed = signal();
    const write = t.disk.writeFile.bind(t.disk);
    vi.spyOn(t.disk, "writeFile").mockImplementationOnce(async (path, content) => {
      await leftTheFile.given;
      await write(path, content);
    });
    const read = t.disk.readFile.bind(t.disk);
    vi.spyOn(t.disk, "readFile").mockImplementation(async (path) => {
      const content = await read(path);
      if (content === "typed") {
        oldRead.give();
        await changed.given;
      }
      return content;
    });
    const saved = t.type("typed");
    await wait(0);
    const picked = t.result.current.pick("a->b", "right");
    await t.result.current.selectFile(B);
    await settle();
    leftTheFile.give();
    await saved;
    await oldRead.given;
    // The pick's read is out with the old text. The file changes and is opened again.
    await write(A, "newer");
    const opened = t.result.current.selectFile(A);
    changed.give();
    await opened;
    await picked;
    await settle();
    expect(await t.disk.readFile(A)).toBe('@import "index.krs.style"\nnewer');
  });

  it("goes along with a rename, also when it came after the copy", async () => {
    const t = await setup();
    const write = t.disk.writeFile.bind(t.disk);
    vi.spyOn(t.disk, "writeFile").mockImplementation(async (path, content) => {
      await write(path, content);
      if (path === "/p/new.krs" && content === "base") await write(A, "outside");
    });
    await t.result.current.ops.renameItem(A, "new.krs", "file");
    await settle();
    expect(t.buffer()).toBe("outside");
    expect(await t.disk.readFile("/p/new.krs")).toBe("outside");
  });

  it("lets a composition go on through a rename", async () => {
    const t = await setup();
    t.compose().start();
    await t.result.current.ops.renameItem(A, "new.krs", "file");
    expect(await t.disk.exists(A)).toBe(false);
    expect(await t.disk.readFile("/p/new.krs")).toBe("base");
  });

  it("holds a rename back for a composition in a file that changed meanwhile", async () => {
    const t = await setup();
    const write = t.disk.writeFile.bind(t.disk);
    vi.spyOn(t.disk, "writeFile").mockImplementation(async (path, content) => {
      await write(path, content);
      if (path === "/p/new.krs" && content === "base") await write(A, "outside");
    });
    const listeners = t.compose();
    listeners.start();
    const renamed = t.result.current.ops.renameItem(A, "new.krs", "file");
    await settle();
    expect(await t.disk.exists(A)).toBe(true);
    listeners.end();
    void t.type("composed");
    await settle();
    expect(t.change()).toMatchObject({ mine: "composed", outside: "outside" });
    await t.answer("mine");
    await renamed;
    await settle();
    expect(await t.disk.readFile("/p/new.krs")).toBe("composed");
  });

  it("is loaded into the editor before a rename moves the file", async () => {
    const t = await setup();
    await t.disk.writeFile(A, "outside");
    await t.result.current.ops.renameItem(A, "new.krs", "file");
    await settle();
    expect(t.buffer()).toBe("outside");
    expect(await t.disk.readFile("/p/new.krs")).toBe("outside");
  });

  it("is noticed under the new name after a rename", async () => {
    const t = await setup();
    await t.result.current.ops.renameItem(A, "new.krs", "file");
    await settle();
    await t.disk.writeFile("/p/new.krs", "outside");
    void t.type("mine");
    await settle();
    expect(t.change()).toMatchObject({ path: "/p/new.krs", outside: "outside" });
  });

  it("is replaced in the editor too when the file was opened again before the answer", async () => {
    const t = await setup();
    await t.collide();
    await t.result.current.selectFile(B);
    await t.result.current.selectFile(A);
    await settle();
    expect(t.buffer()).toBe("outside");
    await t.answer("mine");
    await settle();
    expect(t.buffer()).toBe("mine");
    expect(await t.disk.readFile(A)).toBe("mine");
  });

  it("holds the tab open until the answer", async () => {
    const t = await setup();
    const leave = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leave()).toBe(false);
    await t.collide();
    expect(leave()).toBe(true);
    await t.answer("mine");
    await settle();
    expect(leave()).toBe(false);
  });

  it("looks at the open file again once a question about another one is answered", async () => {
    const t = await setup();
    await t.collide();
    await t.result.current.selectFile(B);
    await t.disk.writeFile(B, "b from outside");
    await t.focus();
    expect(t.buffer()).toBe("b");
    await t.answer("mine");
    await settle();
    expect(t.buffer()).toBe("b from outside");
  });

  it("keeps the buffer while the question is open, whatever this tab writes", async () => {
    const t = await setup();
    await t.collide();
    await t.fs.update(A, (current) => `${current} + ours`);
    await settle();
    expect(t.buffer()).toBe("mine");
    await t.answer("mine");
    await settle();
    expect(t.change()).toMatchObject({ outside: "outside + ours", notice: "changed" });
  });

  it("does not ask about the copy that a rename made before the last keys", async () => {
    const t = await setup();
    const write = t.disk.writeFile.bind(t.disk);
    let typed: Promise<unknown> | undefined;
    vi.spyOn(t.disk, "writeFile").mockImplementation(async (path, content) => {
      if (path === "/p/new.krs") typed ??= t.type("typed meanwhile");
      return write(path, content);
    });
    await t.result.current.ops.renameItem(A, "new.krs", "file");
    await typed;
    await settle();
    expect(t.asked()).toBe(0);
    expect(await t.disk.readFile("/p/new.krs")).toBe("typed meanwhile");
  });

  it("gives up a direction for a style file that is there, with the edit", async () => {
    const krs = '@import "look.krs.style"\nbase';
    const t = await setup({ [A]: krs, "/p/look.krs.style": "" });
    await t.disk.writeFile(A, `${krs} + outside`);
    const saved = t.type(`${krs} + mine`);
    await settle();
    const picked = t.result.current.pick("a->b", "right");
    await settle();
    expect(await t.disk.readFile("/p/look.krs.style")).toBe("");
    await t.answer("outside");
    await saved;
    await picked;
    expect(await t.disk.readFile("/p/look.krs.style")).toBe("");
  });
});

// #4478
describe("a question whose file another tab renames", () => {
  const setupQuestion = async () => {
    const disk = new InMemoryFileSystemProvider();
    const fs = new ObservableFileSystemProvider(disk);
    const { result } = renderHook(() => useOutsideChange(fs, () => {}));
    return { disk, result };
  };
  afterEach(cleanup);

  it("does not leave another question at that name without an end", async () => {
    const { disk, result } = await setupQuestion();
    await disk.writeFile(B, "outside a");
    const ends: string[] = [];
    void result.current.ask(A, "mine a", "outside a").then((end) => ends.push(`a ${end}`));
    void result.current.ask(B, "mine b", "outside b").then((end) => ends.push(`b ${end}`));
    result.current.follow(A, B);
    await settle();
    expect(ends).toEqual(["b replaced"]);
    expect(result.current.question.change).toMatchObject({ path: B, mine: "mine a" });
    result.current.drop(B);
    await settle();
    expect(ends).toEqual(["b replaced", "a replaced"]);
  });

  it("is not settled by a read from before the last rename", async () => {
    const { disk, result } = await setupQuestion();
    await disk.writeFile(B, "mine");
    const held = signal();
    const read = disk.readFile.bind(disk);
    vi.spyOn(disk, "readFile").mockImplementationOnce(async (path) => {
      const content = await read(path);
      await held.given;
      return content;
    });
    void result.current.ask(A, "mine", "outside");
    result.current.follow(A, B);
    result.current.follow(B, A);
    await disk.writeFile(B, "newer");
    result.current.follow(A, B);
    held.give();
    await settle();
    expect(result.current.question.change).toMatchObject({ path: B, outside: "newer" });
  });
});
