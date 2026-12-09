import type { EditTab } from "./EditTabBar.js";
import { useCommand } from "../keyboard/use-command.js";

interface EditTabShortcutsProps {
  /** Activates an edit-pane tab (wired to `EditPane`'s `setActiveTab`). */
  onSelectTab: (tab: EditTab) => void;
}

/**
 * Registers the keyboard shortcut that switches the edit pane back to the
 * Editor tab: `mod+shift+1`. Renders nothing. (Issue #1462)
 *
 * Unlike the diagram-view shortcuts (`DiagramViewShortcuts`), it uses
 * `whenTextInputFocused: "allow"`: a text input outside the edit pane (the
 * project or file-tree rename field) may hold focus when you want the Editor
 * back, and a `"skip"` policy would make the shortcut dead there.
 * `mod+shift+1` is not browser-reserved and is a deliberate chord, so firing
 * it while typing is safe.
 *
 * Settings is intentionally left unbound: it is a configuration screen, not a
 * primary working tab. `mod+shift+2` selected the Chat tab until the Chat
 * panel was removed (#3978); it is not reassigned to Settings, so a user who
 * presses it out of habit does not land on an unexpected screen.
 *
 * Switching to the already-active tab is a harmless no-op.
 */
export function EditTabShortcuts({ onSelectTab }: EditTabShortcutsProps) {
  useCommand({
    id: "editView.showEditor",
    title: "Show Editor",
    keybinding: "mod+shift+1",
    whenTextInputFocused: "allow",
    run: () => onSelectTab("editor"),
  });
  return null;
}
