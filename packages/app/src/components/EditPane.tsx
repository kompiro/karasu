import { useState } from "react";
import type { editor } from "monaco-editor";
import type { DisplayMode } from "@karasu-tools/core";
import { EditorPane } from "./EditorPane.js";
import { EditTabBar, type EditTab } from "./EditTabBar.js";
import { EditTabShortcuts } from "./EditTabShortcuts.js";
import { EditPaneToolbar } from "./EditPaneToolbar.js";
import type { OutsideChangeQuestion } from "../hooks/useOutsideChange.js";
import { OutsideChangeDialog } from "./OutsideChangeDialog.js";
import { SettingsPane } from "./SettingsPane.js";

interface EditPaneProps {
  /** Names the document in the editor (`AppState.documentKey`). */
  documentKey: string;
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
  /** About a file that changed outside this tab, open or left a moment ago (#4075). */
  outsideChange: OutsideChangeQuestion;
  focusEditor: () => void;
}

export function EditPane({
  documentKey,
  value,
  onChange,
  onEditorReady,
  onFormat,
  onTidyStyle,
  hasParseErrors,
  displayMode,
  onDisplayModeChange,
  outsideChange,
  focusEditor,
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
          documentKey={documentKey}
          value={value}
          onChange={onChange}
          onEditorReady={onEditorReady}
          onFormat={onFormat}
        />
      )}
      {activeTab === "settings" && (
        <SettingsPane displayMode={displayMode} onDisplayModeChange={onDisplayModeChange} />
      )}
      <OutsideChangeDialog question={outsideChange} focusEditor={focusEditor} />
    </div>
  );
}
