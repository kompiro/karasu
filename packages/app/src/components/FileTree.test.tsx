// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { InMemoryFileSystemProvider, type FileSystemProvider } from "@karasu-tools/core";
import { ObservableFileSystemProvider } from "../fs/observable-provider.js";
import { FileTree } from "./FileTree.js";
import { LocaleProvider } from "../i18n/index.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * Component tests for the FileTree orchestration seam (AT-0005 AC-2..AC-6):
 * context-menu state, inline-input create/rename flows, and the
 * `useFileTreeOps` callbacks. `FileTreeView` (presentational) and
 * `useFileTreeOps` (FS mutations) have their own suites; these cases fence
 * the wiring in `FileTree.tsx` between them, which nothing else exercises
 * (Issue #1999, TPL-948).
 *
 * Deliberately not covered here: closing the context menu via Escape or an
 * outside click. Both ride document-level listeners that jsdom does not
 * model reliably (see `.claude/rules/testing.md`); they stay on the AT-0005
 * manual checklist.
 */

async function seedFs() {
  const fs = new InMemoryFileSystemProvider();
  await fs.mkdir("/project");
  await fs.writeFile("/project/existing.krs", "system Shop {}\n");
  await fs.mkdir("/project/sub");
  await fs.writeFile("/project/sub/inner.krs", "");
  return fs;
}

function renderTree(
  fs: FileSystemProvider,
  overrides: Partial<Parameters<typeof FileTree>[0]> = {},
) {
  const props: Parameters<typeof FileTree>[0] = {
    rootPath: "/project",
    fs,
    currentFilePath: null,
    onSelectFile: vi.fn<(path: string) => void>(),
    onFileCreated: vi.fn<(path: string) => void>(),
    onFileDeleted: vi.fn<(path: string) => void>(),
    onFileRenamed: vi.fn<(oldPath: string, newPath: string) => void>(),
    reportError: vi.fn<(message: string) => void>(),
    ...overrides,
  };
  // The inline name input reads its aria-label through useTranslation.
  return {
    ...render(
      <LocaleProvider initialLocale="en">
        <FileTree {...props} />
      </LocaleProvider>,
    ),
    props,
  };
}

// The context menu is our own component (`file-tree/ContextMenu`), rendered
// inline — not a Radix portal — so document-scoped queries see it either way.
const menuItems = () =>
  Array.from(document.querySelectorAll(".context-menu-item")).map((el) => el.textContent);

const inlineInput = () => {
  const input = document.querySelector<HTMLInputElement>(".file-tree-inline-input");
  expect(input).not.toBeNull();
  return input as HTMLInputElement;
};

/** Expand `/project/sub` so create-inputs targeting it have a place to render. */
async function expandSubDir() {
  await userEvent.click(await screen.findByText("sub"));
  await screen.findByText("inner.krs");
}

// #4058: a taken name is refused in place, so nothing typed or stored is lost.
describe("FileTree inline input with a name that exists (AT-0005 AC-8)", () => {
  const MESSAGE = '"existing.krs" already exists. Choose another name.';

  it("keeps the input open with a message, then takes another name", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    const { props } = renderTree(fs);
    await screen.findByText("existing.krs");

    await user.click(screen.getByText("+File"));
    const input = inlineInput();
    await user.type(input, "existing{Enter}");

    expect((await screen.findByRole("alert")).textContent).toBe(MESSAGE);
    expect(inlineInput()).toBe(input);
    expect(input.value).toBe("existing");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    expect(await fs.readFile("/project/existing.krs")).toBe("system Shop {}\n");
    expect(props.onFileCreated).not.toHaveBeenCalled();

    // The same name is refused again, and the input still answers.
    await user.type(input, "{Enter}");
    await user.type(input, "-2{Enter}");
    await waitFor(() => expect(document.querySelector(".file-tree-inline-input")).toBeNull());
    expect(await fs.readFile("/project/existing-2.krs")).toBe("");
    expect(props.onFileCreated).toHaveBeenCalledTimes(1);
  });

  it("keeps a rename open over another file, and Esc gives up on it", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    await fs.writeFile("/project/other.krs", "other");
    const { props } = renderTree(fs);

    fireEvent.contextMenu(await screen.findByText("other.krs"));
    await user.click(screen.getByText("Rename"));
    await user.clear(inlineInput());
    await user.type(inlineInput(), "existing.krs{Enter}");

    expect((await screen.findByRole("alert")).textContent).toBe(MESSAGE);
    await user.type(inlineInput(), "{Escape}");
    expect(document.querySelector(".file-tree-inline-input")).toBeNull();
    expect(screen.getByText("other.krs")).toBeTruthy();
    expect(await fs.readFile("/project/other.krs")).toBe("other");
    expect(await fs.readFile("/project/existing.krs")).toBe("system Shop {}\n");
    expect(props.onFileRenamed).not.toHaveBeenCalled();
  });

  it("closes when the visitor leaves it with the refused name, and their click still lands", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    const { props } = renderTree(fs);
    await screen.findByText("existing.krs");

    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "existing{Enter}");
    await screen.findByRole("alert");

    // The rows move when the input closes, so it stays until the release.
    const row = screen.getByText("existing.krs");
    await user.pointer({ keys: "[MouseLeft>]", target: row });
    expect(document.activeElement).not.toBe(inlineInput());
    await user.pointer({ keys: "[/MouseLeft]", target: row });
    expect(props.onSelectFile).toHaveBeenCalledWith("/project/existing.krs");
    await waitFor(() => expect(document.querySelector(".file-tree-inline-input")).toBeNull());
    expect(await fs.readFile("/project/existing.krs")).toBe("system Shop {}\n");
  });

  it("puts the visitor back in the input when leaving it submitted a taken name", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    renderTree(fs);
    await screen.findByText("existing.krs");

    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "existing");
    await user.click(document.body);
    expect((await screen.findByRole("alert")).textContent).toBe(MESSAGE);
    expect(document.activeElement).toBe(inlineInput());

    await user.click(document.body);
    await waitFor(() => expect(document.querySelector(".file-tree-inline-input")).toBeNull());
  });

  it("shows a second refusal that arrives after the visitor left", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    await fs.writeFile("/project/other.krs", "other");
    renderTree(fs);
    await screen.findByText("existing.krs");
    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "existing{Enter}");
    const first = await screen.findByRole("alert");

    let answer = (): void => {};
    const exists = fs.exists.bind(fs);
    vi.spyOn(fs, "exists").mockImplementation(async (path) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return exists(path);
    });
    await user.clear(inlineInput());
    await user.type(inlineInput(), "other{Enter}");
    await user.click(document.body);
    await act(async () => answer());

    const second = await screen.findByText('"other.krs" already exists. Choose another name.');
    // A new element, so the same message is announced again too.
    expect(second).not.toBe(first);
    expect(document.activeElement).toBe(inlineInput());
  });

  it("closes on Esc while the name is still being checked, and stays closed", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    renderTree(fs);
    await screen.findByText("existing.krs");
    let answer = (): void => {};
    vi.spyOn(fs, "exists").mockImplementation(async () => {
      await new Promise<void>((resolve) => (answer = resolve));
      return true;
    });
    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "existing{Enter}");
    expect(document.querySelector(".file-tree-inline-input")).not.toBeNull();

    await user.keyboard("{Escape}");
    expect(document.querySelector(".file-tree-inline-input")).toBeNull();
    await act(async () => answer());
    expect(document.querySelector(".file-tree-inline-input")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["exists", "writeFile"] as const)(
    "closes and reports it when the store fails at %s, and the next name still works",
    async (method) => {
      const user = userEvent.setup();
      const fs = await seedFs();
      const { props } = renderTree(fs);
      await screen.findByText("existing.krs");
      vi.spyOn(fs, method).mockRejectedValueOnce(new Error("store failed"));
      await user.click(screen.getByText("+File"));
      await user.type(inlineInput(), "fresh{Enter}");
      await waitFor(() => expect(document.querySelector(".file-tree-inline-input")).toBeNull());
      expect(props.reportError).toHaveBeenCalledWith('⚠ Failed to create "fresh": store failed');

      await user.click(screen.getByText("+File"));
      await user.type(inlineInput(), "fresh{Enter}");
      await waitFor(async () => expect(await fs.exists("/project/fresh.krs")).toBe(true));
      expect(props.reportError).toHaveBeenCalledTimes(1);
    },
  );

  it("shows what a failed operation left behind, as it takes the name", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    const { props } = renderTree(fs);
    await screen.findByText("existing.krs");
    const write = fs.writeFile.bind(fs);
    vi.spyOn(fs, "writeFile").mockImplementationOnce(async (path) => {
      await write(path, "");
      throw new Error("store failed");
    });
    vi.spyOn(fs, "delete").mockRejectedValueOnce(new Error("store failed"));
    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "fresh{Enter}");

    await screen.findByText("fresh.krs");
    expect(props.reportError).toHaveBeenCalledTimes(1);
  });

  it("reports a failed rename and a failed delete, and keeps the file", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    const { props } = renderTree(fs);
    vi.spyOn(window, "confirm").mockReturnValue(true);

    vi.spyOn(fs, "writeFile").mockRejectedValueOnce(new Error("store failed"));
    fireEvent.contextMenu(await screen.findByText("existing.krs"));
    await user.click(screen.getByText("Rename"));
    await user.clear(inlineInput());
    await user.type(inlineInput(), "renamed.krs{Enter}");
    await waitFor(() =>
      expect(props.reportError).toHaveBeenLastCalledWith(
        '⚠ Failed to rename "existing.krs": store failed',
      ),
    );

    vi.spyOn(fs, "delete").mockRejectedValueOnce(new Error("store failed"));
    fireEvent.contextMenu(await screen.findByText("existing.krs"));
    await user.click(screen.getByText("Delete"));
    await waitFor(() =>
      expect(props.reportError).toHaveBeenLastCalledWith(
        '⚠ Failed to delete "existing.krs": store failed',
      ),
    );
    expect(await fs.exists("/project/existing.krs")).toBe(true);
    expect(props.onFileRenamed).not.toHaveBeenCalled();
  });

  it("leaves the next input open when the release comes after it opened", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    renderTree(fs);
    const row = await screen.findByText("existing.krs");
    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "existing{Enter}");
    await screen.findByRole("alert");

    await user.pointer({ keys: "[MouseLeft>]", target: row });
    fireEvent.click(screen.getByText("+Dir"));
    await user.pointer({ keys: "[/MouseLeft]", target: row });
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
    expect(inlineInput().value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  // A native select sends no mouseup when its option is picked, and the click
  // that leaves the input may switch the project: the name must not wait.
  it("submits a name on the press that leaves the input, not on its release", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    renderTree(fs);
    const row = await screen.findByText("existing.krs");

    for (const [name, target] of [
      ["outside", document.body],
      ["on-a-row", row],
    ] as const) {
      await user.click(screen.getByText("+File"));
      await user.type(inlineInput(), name);
      fireEvent.mouseDown(target);
      act(() => inlineInput().blur());
      await waitFor(async () => expect(await fs.exists(`/project/${name}.krs`)).toBe(true));
      await waitFor(() => expect(document.querySelector(".file-tree-inline-input")).toBeNull());
    }
  });

  it("closes at once when a press outside the tree leaves the refused name", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    renderTree(fs);
    await screen.findByText("existing.krs");
    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "existing{Enter}");
    await screen.findByRole("alert");

    await user.pointer({ keys: "[MouseLeft>]", target: document.body });
    expect(document.querySelector(".file-tree-inline-input")).toBeNull();
  });

  // Clicking "+Dir" blurs the open input, which submits it: its refusal
  // arrives when the next input is already open.
  it("does not carry a refusal over to the input opened next", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    renderTree(fs);
    await screen.findByText("existing.krs");

    await user.click(screen.getByText("+File"));
    await user.type(inlineInput(), "existing");
    await user.click(screen.getByText("+Dir"));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));

    expect(inlineInput().value).toBe("");
    expect(document.activeElement).toBe(inlineInput());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(await fs.readFile("/project/existing.krs")).toBe("system Shop {}\n");
  });
});

// #4081
describe("FileTree rename into the folder itself (AT-0005 AC-9)", () => {
  it("keeps the input open with a message, then takes another name", async () => {
    const user = userEvent.setup();
    const fs = await seedFs();
    renderTree(fs);

    fireEvent.contextMenu(await screen.findByText("sub"));
    await user.click(screen.getByText("Rename"));
    await user.clear(inlineInput());
    await user.type(inlineInput(), "sub/x{Enter}");

    expect((await screen.findByRole("alert")).textContent).toBe(
      '"sub" cannot be moved into itself. Choose another name.',
    );
    expect(await fs.exists("/project/sub/x")).toBe(false);

    await user.clear(inlineInput());
    await user.type(inlineInput(), "lib/x{Enter}");
    await waitFor(() => expect(document.querySelector(".file-tree-inline-input")).toBeNull());
    expect(await fs.readFile("/project/lib/x/inner.krs")).toBe("");
    expect(await fs.exists("/project/sub")).toBe(false);
  });
});

// #4084: the tree reads itself again after every write (ADR-1148).
describe("FileTree keeps its folders open (AT-0005 AC-10)", () => {
  const names = () =>
    Array.from(document.querySelectorAll(".file-tree-name")).map((el) => el.textContent);
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));

  /** `sub` and `sub/deep` open, on the provider the app wraps its store in. */
  async function renderOpen(overrides: Parameters<typeof renderTree>[1] = {}) {
    const store = await seedFs();
    await store.writeFile("/project/sub/deep/leaf.krs", "");
    const fs = new ObservableFileSystemProvider(store);
    const { props } = renderTree(fs, overrides);
    await expandSubDir();
    await userEvent.click(screen.getByText("deep"));
    await screen.findByText("leaf.krs");
    expect(names()).toEqual(["existing.krs", "sub", "deep", "leaf.krs", "inner.krs"]);
    return { store, fs, props };
  }

  it("when a file in them is saved", async () => {
    const { fs } = await renderOpen();
    await act(() => fs.writeFile("/project/sub/inner.krs", "system A {}"));
    await settle();
    expect(names()).toEqual(["existing.krs", "sub", "deep", "leaf.krs", "inner.krs"]);
  });

  it("when a file is created, renamed or deleted in them", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { fs } = await renderOpen();

    await act(() => fs.writeFile("/project/sub/deep/new.krs", ""));
    await settle();
    expect(names()).toEqual(["existing.krs", "sub", "deep", "leaf.krs", "new.krs", "inner.krs"]);

    fireEvent.contextMenu(screen.getByText("new.krs"));
    await user.click(screen.getByText("Rename"));
    await user.clear(inlineInput());
    await user.type(inlineInput(), "z.krs{Enter}");
    await settle();
    expect(names()).toEqual(["existing.krs", "sub", "deep", "leaf.krs", "z.krs", "inner.krs"]);

    fireEvent.contextMenu(screen.getByText("z.krs"));
    await user.click(screen.getByText("Delete"));
    await settle();
    expect(names()).toEqual(["existing.krs", "sub", "deep", "leaf.krs", "inner.krs"]);
  });

  it("when one of them is renamed, under its new name", async () => {
    const user = userEvent.setup();
    const { fs } = await renderOpen();
    fireEvent.contextMenu(screen.getByText("sub"));
    await user.click(screen.getByText("Rename"));
    await user.clear(inlineInput());
    await user.type(inlineInput(), "lib{Enter}");
    await settle();
    expect(names()).toEqual(["existing.krs", "lib", "deep", "leaf.krs", "inner.krs"]);

    // The old name is not remembered as open.
    await act(() => fs.writeFile("/project/sub/back.krs", ""));
    await settle();
    expect(names()).toEqual(["existing.krs", "lib", "deep", "leaf.krs", "inner.krs", "sub"]);
  });

  it("and forgets one that was deleted", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { fs } = await renderOpen();
    fireEvent.contextMenu(screen.getByText("sub"));
    await user.click(screen.getByText("Delete"));
    await act(() => fs.writeFile("/project/sub/back.krs", ""));
    await settle();
    expect(names()).toEqual(["existing.krs", "sub"]);
  });

  it("keeps a name input open in them while a file is saved", async () => {
    const { fs } = await renderOpen();
    fireEvent.contextMenu(screen.getByText("deep"));
    await userEvent.click(screen.getByText("New File"));
    const input = inlineInput();
    await userEvent.type(input, "half");

    await act(() => fs.writeFile("/project/sub/inner.krs", "system A {}"));
    await settle();
    expect(inlineInput()).toBe(input);
    expect(input.value).toBe("half");
  });

  // A reload that started while the folder was open must not open it again.
  it("leaves a folder closed that was closed while the tree was being read", async () => {
    const { store, fs } = await renderOpen();
    const readDir = store.readDir.bind(store);
    let read = (): void => {};
    vi.spyOn(store, "readDir").mockImplementationOnce(async (path) => {
      await new Promise<void>((resolve) => (read = resolve));
      return readDir(path);
    });
    await act(() => fs.writeFile("/project/sub/inner.krs", "system A {}"));

    await userEvent.click(screen.getByText("sub"));
    expect(names()).toEqual(["existing.krs", "sub"]);
    await act(async () => read());
    await settle();
    expect(names()).toEqual(["existing.krs", "sub"]);

    // The folders below it closed with it.
    await userEvent.click(screen.getByText("sub"));
    await settle();
    expect(names()).toEqual(["existing.krs", "sub", "deep", "inner.krs"]);
  });

  // The operation's own reload belongs to the project the visitor left.
  it("shows the project switched to while an operation was still under way", async () => {
    const store = await seedFs();
    await store.writeFile("/other/other.krs", "");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const tree = (rootPath: string) => (
      <LocaleProvider initialLocale="en">
        <FileTree
          rootPath={rootPath}
          fs={store}
          currentFilePath={null}
          onSelectFile={() => {}}
          reportError={() => {}}
        />
      </LocaleProvider>
    );
    const { rerender } = render(tree("/project"));
    const remove = store.delete.bind(store);
    let finish = (): void => {};
    vi.spyOn(store, "delete").mockImplementationOnce(async (path) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return remove(path);
    });
    fireEvent.contextMenu(await screen.findByText("existing.krs"));
    await userEvent.click(screen.getByText("Delete"));

    rerender(tree("/other"));
    await screen.findByText("other.krs");
    await act(async () => finish());
    await settle();
    expect(names()).toEqual(["other.krs"]);
  });

  // The old names are in the tree until it is read again.
  it.each([
    { op: "Rename", opens: "/project/lib/inner.krs" },
    { op: "Delete", opens: null },
  ])("and opens no file on a path that a $op is removing", async ({ op, opens }) => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();
    const fs = await seedFs();
    const { props } = renderTree(fs);
    await expandSubDir();
    const remove = fs.delete.bind(fs);
    let finish = (): void => {};
    vi.spyOn(fs, "delete").mockImplementationOnce(async (path) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return remove(path);
    });
    fireEvent.contextMenu(screen.getByText("sub"));
    await user.click(screen.getByText(op));
    if (op === "Rename") {
      await user.clear(inlineInput());
      // Esc closes the input, which stands in for the folder; the rename goes on.
      await user.type(inlineInput(), "lib{Enter}{Escape}");
    }
    await waitFor(() => expect(fs.delete).toHaveBeenCalled());

    await user.click(screen.getByText("inner.krs"));
    expect(vi.mocked(props.onSelectFile).mock.calls).toEqual(opens ? [[opens]] : []);
    await user.click(screen.getByText("existing.krs"));
    expect(props.onSelectFile).toHaveBeenLastCalledWith("/project/existing.krs");

    await act(async () => finish());
    await settle();
    expect(names()).toEqual(opens ? ["existing.krs", "lib", "inner.krs"] : ["existing.krs"]);
  });

  it("until the project is switched, which starts with every folder closed", async () => {
    const store = await seedFs();
    const tree = (rootPath: string) => (
      <LocaleProvider initialLocale="en">
        <FileTree
          rootPath={rootPath}
          fs={store}
          currentFilePath={null}
          onSelectFile={() => {}}
          reportError={() => {}}
        />
      </LocaleProvider>
    );
    await store.writeFile("/other/other.krs", "");
    const { rerender } = render(tree("/project"));
    await expandSubDir();

    rerender(tree("/other"));
    await screen.findByText("other.krs");
    rerender(tree("/project"));
    await screen.findByText("existing.krs");
    await settle();
    expect(names()).toEqual(["existing.krs", "sub"]);
  });

  it("opens a closed folder for the name input of New File and New Folder", async () => {
    const user = userEvent.setup();
    renderTree(await seedFs());
    for (const action of ["New File", "New Folder"]) {
      fireEvent.contextMenu(await screen.findByText("sub"));
      await user.click(screen.getByText(action));
      await waitFor(() => expect(inlineInput()).toBeTruthy());
      expect(names()).toEqual(["existing.krs", "sub", "inner.krs"]);
      await user.type(inlineInput(), "{Escape}");
      await user.click(screen.getByText("sub"));
      await waitFor(() => expect(names()).toEqual(["existing.krs", "sub"]));
    }
  });
});

describe("FileTree context menu (AT-0005)", () => {
  it("file context menu offers only Rename/Delete", async () => {
    const fs = await seedFs();
    renderTree(fs);

    fireEvent.contextMenu(await screen.findByText("existing.krs"));

    expect(menuItems()).toEqual(["Rename", "Delete"]);
  });

  it("directory context menu offers New File/New Folder/Rename/Delete", async () => {
    const fs = await seedFs();
    renderTree(fs);

    fireEvent.contextMenu(await screen.findByText("sub"));

    expect(menuItems()).toEqual(["New File", "New Folder", "Rename", "Delete"]);
  });

  it("Rename flow renames the file and re-selects it", async () => {
    const fs = await seedFs();
    const { props } = renderTree(fs, { currentFilePath: "/project/existing.krs" });

    fireEvent.contextMenu(await screen.findByText("existing.krs"));
    await userEvent.click(screen.getByText("Rename"));

    // The row is replaced by an inline input pre-filled with the current name.
    const input = inlineInput();
    expect(input.value).toBe("existing.krs");

    fireEvent.change(input, { target: { value: "renamed.krs" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(async () => {
      expect(await fs.exists("/project/existing.krs")).toBe(false);
    });
    // Content is preserved across the rename.
    expect(await fs.readFile("/project/renamed.krs")).toBe("system Shop {}\n");
    // Re-selection contract: ProjectModeApp re-selects the open editor file
    // at the new path from this callback (AC-3 / AC-6).
    expect(props.onFileRenamed).toHaveBeenCalledWith(
      "/project/existing.krs",
      "/project/renamed.krs",
      expect.any(Promise),
    );
  });

  it("Delete confirms then removes and clears the editor", async () => {
    const fs = await seedFs();
    // FileTree does not inject a `confirm` hook into useFileTreeOps, so the
    // hook binds window.confirm — stub it before render.
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { props } = renderTree(fs, { currentFilePath: "/project/existing.krs" });

    fireEvent.contextMenu(await screen.findByText("existing.krs"));
    await userEvent.click(screen.getByText("Delete"));

    await waitFor(async () => {
      expect(await fs.exists("/project/existing.krs")).toBe(false);
    });
    expect(confirmSpy).toHaveBeenCalledWith('Delete "existing.krs"?');
    // Editor-clear contract: ProjectModeApp clears the editor for the open
    // file from this callback (AC-4 / AC-6).
    expect(props.onFileDeleted).toHaveBeenCalledWith("/project/existing.krs");
  });

  it("New File in a subdirectory creates the file there", async () => {
    const fs = await seedFs();
    const { props } = renderTree(fs);
    await expandSubDir();

    fireEvent.contextMenu(screen.getByText("sub"));
    await userEvent.click(screen.getByText("New File"));

    // Bare names default to `.krs` (AC-1); the file lands under /project/sub.
    fireEvent.change(inlineInput(), { target: { value: "nested" } });
    fireEvent.keyDown(inlineInput(), { key: "Enter" });

    await waitFor(async () => {
      expect(await fs.exists("/project/sub/nested.krs")).toBe(true);
    });
    expect(await fs.readFile("/project/sub/nested.krs")).toBe("");
    expect(props.onFileCreated).toHaveBeenCalledWith("/project/sub/nested.krs");
  });

  it("New Folder in a subdirectory creates the directory there", async () => {
    const fs = await seedFs();
    renderTree(fs);
    await expandSubDir();

    fireEvent.contextMenu(screen.getByText("sub"));
    await userEvent.click(screen.getByText("New Folder"));

    fireEvent.change(inlineInput(), { target: { value: "assets" } });
    fireEvent.keyDown(inlineInput(), { key: "Enter" });

    await waitFor(async () => {
      expect(await fs.exists("/project/sub/assets")).toBe(true);
    });
  });
});
