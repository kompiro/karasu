import { useState } from "react";
import type { editor } from "monaco-editor";
import type { DisplayMode } from "@karasu-tools/core";
import { EditorPane } from "./EditorPane.js";
import { EditTabBar, type EditTab } from "./EditTabBar.js";
import { EditTabShortcuts } from "./EditTabShortcuts.js";
import { EditPaneToolbar } from "./EditPaneToolbar.js";
import { SettingsPane } from "./SettingsPane.js";

interface EditPaneProps {
  /** The open file, or `null` when none is. */
  path: string | null;
  value: string;
  onChange: (value: string) => void;
  onEditorReady?: (editor: editor.IStandaloneCodeEditor) => void;
  /** Called when the user clicks Format or presses Shift+Alt+F */
  onFormat?: () => void;
  /**
   * Called when the user clicks Tidy on a `.krs.style` file. Only shown
   * by `EditPaneToolbar` when the active file is a `.krs.style`.
   */
  onTidyStyle?: () => void;
  /** When true, the Format button is disabled (source has parse errors) */
  hasParseErrors?: boolean;
  /** Node display mode, surfaced by the Settings tab's Display section (#2376). */
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
}

export function EditPane({
  path,
  value,
  onChange,
  onEditorReady,
  onFormat,
  onTidyStyle,
  hasParseErrors,
  displayMode,
  onDisplayModeChange,
}: EditPaneProps) {
  const [activeTab, setActiveTab] = useState<EditTab>("editor");

  return (
    <div className="edit-pane">
      <EditTabShortcuts onSelectTab={setActiveTab} />
      <EditTabBar activeTab={activeTab} onTabChange={setActiveTab} />
      <EditPaneToolbar
        activeTab={activeTab}
        onFormat={onFormat}
        onTidyStyle={onTidyStyle}
        hasParseErrors={hasParseErrors}
      />
      {activeTab === "editor" && (
        <EditorPane
          path={path}
          value={value}
          onChange={onChange}
          onEditorReady={onEditorReady}
          onFormat={onFormat}
        />
      )}
      {activeTab === "settings" && (
        <SettingsPane displayMode={displayMode} onDisplayModeChange={onDisplayModeChange} />
      )}
    </div>
  );
}
