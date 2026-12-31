import type { Monaco } from "@monaco-editor/react";
import { KRS_MONARCH_LANGUAGE } from "./krs-monarch-language.js";

export const KRS_LANGUAGE_ID = "krs";

export function registerKrsLanguage(monaco: Monaco): void {
  if (monaco.languages.getLanguages().some((l: { id: string }) => l.id === KRS_LANGUAGE_ID)) {
    return;
  }

  monaco.languages.register({ id: KRS_LANGUAGE_ID });

  monaco.languages.setMonarchTokensProvider(KRS_LANGUAGE_ID, KRS_MONARCH_LANGUAGE);

  monaco.editor.defineTheme("karasu-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "7dd3fc", fontStyle: "bold" },
      { token: "annotation", foreground: "fbbf24" },
      { token: "string", foreground: "86efac" },
      { token: "comment", foreground: "64748b" },
      { token: "operator", foreground: "f472b6" },
      { token: "identifier", foreground: "e2e8f0" },
      { token: "delimiter.bracket", foreground: "94a3b8" },
      { token: "delimiter.curly", foreground: "94a3b8" },
    ],
    colors: {
      "editor.background": "#0f172a",
      "editor.foreground": "#e2e8f0",
      "editor.lineHighlightBackground": "#1e293b",
      "editorCursor.foreground": "#38bdf8",
      "editor.selectionBackground": "#334155",
    },
  });

  // Light counterpart of karasu-dark — selected when the app theme is
  // light (see EditorPane below). Syntax hues mirror karasu-dark but
  // darkened for contrast on a white editor background.
  monaco.editor.defineTheme("karasu-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "0369a1", fontStyle: "bold" },
      { token: "annotation", foreground: "b45309" },
      { token: "string", foreground: "15803d" },
      { token: "comment", foreground: "64748b" },
      { token: "operator", foreground: "db2777" },
      { token: "identifier", foreground: "1e293b" },
      { token: "delimiter.bracket", foreground: "64748b" },
      { token: "delimiter.curly", foreground: "64748b" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#1e293b",
      "editor.lineHighlightBackground": "#eef2f7",
      "editorCursor.foreground": "#2563eb",
      "editor.selectionBackground": "#cfe0ff",
    },
  });
}

/** The Monaco theme that goes with the app's. */
export function editorThemeFor(theme: "light" | "dark"): string {
  return theme === "light" ? "karasu-light" : "karasu-dark";
}
