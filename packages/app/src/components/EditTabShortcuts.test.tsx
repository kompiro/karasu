// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import type { ReactElement } from "react";
import { EditTabShortcuts } from "./EditTabShortcuts.js";
import type { EditTab } from "./EditTabBar.js";
import { CommandProvider } from "../keyboard/command-context.js";
import { KeyboardShortcutDispatcher } from "../keyboard/KeyboardShortcutDispatcher.js";

afterEach(cleanup);

/** Wrap with the keyboard-shortcut infrastructure so the chords are live. */
function renderWithShortcuts(ui: ReactElement) {
  return render(
    <CommandProvider>
      <KeyboardShortcutDispatcher />
      {ui}
    </CommandProvider>,
  );
}

describe("EditTabShortcuts", () => {
  // `key` is the layout-dependent shifted character a real keyboard reports
  // for Ctrl+Shift+<digit> (`!` on a US layout); `code` is what the chord is
  // normalized from. See `chord.ts` `chordKey`.
  it('mod+shift+1 selects the "editor" tab', () => {
    const onSelectTab = vi.fn<(tab: EditTab) => void>();
    renderWithShortcuts(<EditTabShortcuts onSelectTab={onSelectTab} />);
    fireEvent.keyDown(document, { code: "Digit1", key: "!", ctrlKey: true, shiftKey: true });
    expect(onSelectTab).toHaveBeenCalledTimes(1);
    expect(onSelectTab).toHaveBeenCalledWith("editor");
  });

  it("mod+shift+2 selects nothing now that the Chat tab is gone (#3978)", () => {
    const onSelectTab = vi.fn<(tab: EditTab) => void>();
    renderWithShortcuts(<EditTabShortcuts onSelectTab={onSelectTab} />);
    fireEvent.keyDown(document, { code: "Digit2", key: "@", ctrlKey: true, shiftKey: true });
    expect(onSelectTab).not.toHaveBeenCalled();
  });

  it("fires the shortcuts even while a text input is focused (TPL-1419)", () => {
    // The command is `whenTextInputFocused: "allow"` — the tab you switch back
    // from usually holds focus in one of its inputs, so a `"skip"` policy
    // would make it dead exactly when it is needed.
    const onSelectTab = vi.fn<(tab: EditTab) => void>();
    renderWithShortcuts(<EditTabShortcuts onSelectTab={onSelectTab} />);
    const textarea = document.createElement("textarea");
    document.body.appendChild(textarea);
    textarea.focus();
    fireEvent.keyDown(document, { code: "Digit1", key: "!", ctrlKey: true, shiftKey: true });
    expect(onSelectTab).toHaveBeenCalledWith("editor");
    textarea.remove();
  });

  it("stops resolving the shortcuts after the component unmounts (TPL-1419)", () => {
    const onSelectTab = vi.fn<(tab: EditTab) => void>();
    const { unmount } = renderWithShortcuts(<EditTabShortcuts onSelectTab={onSelectTab} />);
    unmount();
    fireEvent.keyDown(document, { code: "Digit1", key: "!", ctrlKey: true, shiftKey: true });
    expect(onSelectTab).not.toHaveBeenCalled();
  });
});
