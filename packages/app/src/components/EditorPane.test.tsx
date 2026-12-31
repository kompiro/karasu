// @vitest-environment jsdom
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useEffect, useState } from "react";
import type { editor } from "monaco-editor";

afterEach(() => {
  cleanup();
  onModelSwitch = undefined;
  typedValue = undefined;
  undoStops = [];
});

type ChangeHandler = (value: string | undefined) => void;
type MountHandler = (editorInstance: editor.IStandaloneCodeEditor) => void;

interface MonacoMockProps {
  path?: string;
  value: string;
  onChange?: ChangeHandler;
  onMount?: MountHandler;
}

let lastPath: string | undefined;
/** The `value` KarasuEditor's effects last saw, which is what it writes into the buffer. */
let appliedValue: string | undefined;
let typedValue: string | undefined;
/** The buffer at each undo stop. */
let undoStops: (string | undefined)[] = [];
let lastChange: ChangeHandler | undefined;
let compositionStartListener: (() => void) | undefined;
let compositionEndListener: (() => void) | undefined;
/** Stands in for what Monaco does while KarasuEditor switches its model. */
let onModelSwitch: (() => void) | undefined;

const makeModel = () => ({
  dispose: vi.fn<() => void>(),
  getPositionAt: (offset: number) => ({
    lineNumber: 1,
    column: offset + 1,
    isBefore: (other: { column: number }) => offset + 1 < other.column,
  }),
});
let currentModel = makeModel();

const fakeEditor: editor.IStandaloneCodeEditor = {
  // biome-ignore lint/suspicious/noExplicitAny: minimal Monaco shim for tests
  getModel: (() => currentModel) as any,
  // What the visitor has typed is in the buffer before the app renders it.
  getValue: () => typedValue ?? appliedValue ?? "",
  pushUndoStop: () => {
    undoStops.push(fakeEditor.getValue());
    return true;
  },
  getSelections: () => null,
  saveViewState: () => null,
  executeEdits: (_source: string, [edit]: editor.IIdentifiedSingleEditOperation[]) => {
    const text = fakeEditor.getValue();
    const { startColumn, endColumn } = edit.range;
    typedValue = text.slice(0, startColumn - 1) + edit.text + text.slice(endColumn - 1);
    lastChange?.(typedValue);
    return true;
  },
  // biome-ignore lint/suspicious/noExplicitAny: minimal Monaco shim for tests
  addCommand: vi.fn<() => void>() as any,
  // biome-ignore lint/suspicious/noExplicitAny: minimal Monaco shim for tests
  onDidCompositionStart: ((cb: () => void) => {
    compositionStartListener = cb;
    return { dispose: () => {} };
  }) as any,
  // biome-ignore lint/suspicious/noExplicitAny: minimal Monaco shim for tests
  onDidCompositionEnd: ((cb: () => void) => {
    compositionEndListener = cb;
    return { dispose: () => {} };
  }) as any,
  // biome-ignore lint/suspicious/noExplicitAny: minimal Monaco shim for tests
} as any;

vi.mock("@monaco-editor/react", () => {
  return {
    default: ({ path, value, onChange, onMount }: MonacoMockProps) => {
      lastPath = path;
      lastChange = onChange;
      // Fire onMount once after commit so refs/listeners are wired before the
      // test interacts. Using useEffect keeps render side-effect-free.
      useEffect(() => {
        onMount?.(fakeEditor);
      }, [onMount]);
      useEffect(() => {
        onModelSwitch?.();
      }, [path]);
      useEffect(() => {
        appliedValue = value;
      }, [value]);
      return <div data-testid="mock-monaco" />;
    },
  };
});

import { EditorPane } from "./EditorPane.js";
import { ThemeProvider } from "../theme/index.js";

const pane = (onChange: (value: string) => void, documentKey = "/index.krs") => (
  <ThemeProvider initialTheme="dark">
    <EditorPane documentKey={documentKey} value="" onChange={onChange} />
  </ThemeProvider>
);

/** The text held back is passed on in a microtask. */
async function endComposition() {
  compositionEndListener?.();
  await Promise.resolve();
}

function renderEditor(onChange: (value: string) => void) {
  return render(pane(onChange));
}

describe("EditorPane IME composition gating", () => {
  it("propagates changes when not composing", () => {
    const onChange = vi.fn<(value: string) => void>();
    renderEditor(onChange);

    lastChange?.("hello");
    expect(onChange).toHaveBeenCalledWith("hello");
  });

  it("buffers changes during composition and flushes once on compositionEnd", async () => {
    const onChange = vi.fn<(value: string) => void>();
    renderEditor(onChange);

    compositionStartListener?.();
    lastChange?.("k");
    lastChange?.("ko");
    lastChange?.("kon");
    expect(onChange).not.toHaveBeenCalled();

    await endComposition();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("kon");
  });

  it("does not flush a stale value if composition ends without intermediate changes", async () => {
    const onChange = vi.fn<(value: string) => void>();
    renderEditor(onChange);

    compositionStartListener?.();
    await endComposition();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("resumes propagating after composition ends", async () => {
    const onChange = vi.fn<(value: string) => void>();
    renderEditor(onChange);

    compositionStartListener?.();
    lastChange?.("a");
    await endComposition();
    onChange.mockClear();

    lastChange?.("ab");
    expect(onChange).toHaveBeenCalledWith("ab");
  });

  it("hands a composition that another file cut short to the file it was typed in", async () => {
    const onIndexChange = vi.fn<(value: string) => void>();
    const onOtherChange = vi.fn<(value: string) => void>();
    const { rerender } = renderEditor(onIndexChange);

    compositionStartListener?.();
    lastChange?.("index に");
    // With EditContext, Monaco ends the composition as the model is switched.
    onModelSwitch = () => {
      currentModel = makeModel();
      compositionEndListener?.();
    };
    rerender(pane(onOtherChange, "/other.krs"));
    await Promise.resolve();

    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith("index に");
    expect(onOtherChange).not.toHaveBeenCalled();
  });

  it("saves a composition under the name the file got meanwhile", async () => {
    const onOldPathChange = vi.fn<(value: string) => void>();
    const onNewPathChange = vi.fn<(value: string) => void>();
    const { rerender } = renderEditor(onOldPathChange);

    compositionStartListener?.();
    lastChange?.("に");
    // A rename keeps the document, and with it the composition.
    rerender(pane(onNewPathChange));
    expect(onNewPathChange).not.toHaveBeenCalled();
    await endComposition();

    expect(onNewPathChange).toHaveBeenCalledExactlyOnceWith("に");
    expect(onOldPathChange).not.toHaveBeenCalled();
  });

  it("ends a composition that the switch dropped without an event", async () => {
    const onIndexChange = vi.fn<(value: string) => void>();
    const onOtherChange = vi.fn<(value: string) => void>();
    // React logs a flushSync called inside its own effects, and does not flush.
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => consoleError.mockRestore());
    const { rerender } = renderEditor(onIndexChange);

    compositionStartListener?.();
    lastChange?.("index に");
    currentModel = makeModel();
    rerender(pane(onOtherChange, "/other.krs"));
    await Promise.resolve();
    lastChange?.("other typed");

    expect(onIndexChange).toHaveBeenCalledExactlyOnceWith("index に");
    expect(onOtherChange).toHaveBeenCalledExactlyOnceWith("other typed");
    expect(consoleError).not.toHaveBeenCalled();
  });
});

describe("EditorPane keeps the value in step with the keys", () => {
  function Controlled() {
    const [value, setValue] = useState("");
    return <EditorPane documentKey="/index.krs" value={value} onChange={setValue} />;
  }

  it("has applied an edit before the next key can come", () => {
    render(
      <ThemeProvider initialTheme="dark">
        <Controlled />
      </ThemeProvider>,
    );
    lastChange?.("a");
    expect(appliedValue).toBe("a");
  });

  it("has applied a composition by the time its microtask ends", async () => {
    render(
      <ThemeProvider initialTheme="dark">
        <Controlled />
      </ThemeProvider>,
    );
    compositionStartListener?.();
    lastChange?.("に");
    await endComposition();
    expect(appliedValue).toBe("に");
  });
});

describe("EditorPane model per document", () => {
  it("disposes the model of the file it leaves, and only that one", () => {
    const onChange = vi.fn<(value: string) => void>();
    const indexModel = (currentModel = makeModel());
    const { rerender } = renderEditor(onChange);
    rerender(pane(vi.fn<(value: string) => void>()));
    expect(indexModel.dispose).not.toHaveBeenCalled();

    // KarasuEditor switches the model itself when the key changes.
    const otherModel = (currentModel = makeModel());
    rerender(pane(onChange, "/other.krs"));
    expect(indexModel.dispose).toHaveBeenCalledOnce();
    expect(otherModel.dispose).not.toHaveBeenCalled();
  });

  it("keeps apart two names that read the same as a URI", () => {
    const { rerender } = render(pane(vi.fn<(value: string) => void>(), "/a b.krs"));
    const spaced = decodeURIComponent(lastPath ?? "");
    rerender(pane(vi.fn<(value: string) => void>(), "/a%20b.krs"));
    expect(decodeURIComponent(lastPath ?? "")).not.toBe(spaced);
  });
});

describe("EditorPane undo (#4075)", () => {
  const onChange = vi.fn<(value: string) => void>();
  const withValue = (value: string) => (
    <ThemeProvider initialTheme="dark">
      <EditorPane documentKey="/index.krs" value={value} onChange={onChange} />
    </ThemeProvider>
  );

  it("puts content from outside in as one undo step, which is no edit", () => {
    const { rerender } = render(withValue("typed"));
    undoStops = [];
    rerender(withValue("from outside"));
    expect(undoStops).toEqual(["typed", "from outside"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves the document alone that another one replaces", () => {
    const { rerender } = render(withValue("the one left"));
    undoStops = [];
    rerender(
      <ThemeProvider initialTheme="dark">
        <EditorPane documentKey="/other.krs" value="the next one" onChange={onChange} />
      </ThemeProvider>,
    );
    expect(undoStops).toEqual([]);
    expect(typedValue).toBeUndefined();
  });

  it("does not split what is being typed", () => {
    const { rerender } = render(withValue("t"));
    undoStops = [];
    typedValue = "ty";
    rerender(withValue("ty"));
    expect(undoStops).toEqual([]);
  });
});
