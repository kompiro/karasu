import * as vscode from "vscode";
import { isDocumentPath, isKarasuSourcePath, isShapePath } from "./host-files.js";

/** Whether a file is of a kind the preview reads: a model, a style, a document or a shape. */
function isPreviewedUri(uri: vscode.Uri): boolean {
  if (uri.scheme !== "file") return false;
  const path = uri.fsPath;
  return isKarasuSourcePath(path) || isDocumentPath(path) || isShapePath(path);
}

/**
 * Reports an edit in an editor, saved or not, and an editor that closed: unsaved edits are
 * gone then, and the file on disk is in force again (TPL-2996). This is of every file the
 * preview reads, not only the entry; the viewer debounces the compile.
 */
export function watchEditors(onChange: (path: string) => void): vscode.Disposable {
  const report = ({ uri }: vscode.TextDocument) => {
    if (isPreviewedUri(uri)) onChange(uri.fsPath);
  };
  return vscode.Disposable.from(
    vscode.workspace.onDidChangeTextDocument((event) => report(event.document)),
    vscode.workspace.onDidCloseTextDocument(report),
  );
}

/** Reports what changes directly in a folder, which can lie outside the workspace. */
export function watchFolder(folder: string, onChange: (path: string) => void): vscode.Disposable {
  const pattern = new vscode.RelativePattern(vscode.Uri.file(folder), "*");
  const watcher = vscode.workspace.createFileSystemWatcher(pattern);
  const report = (uri: vscode.Uri) => onChange(uri.fsPath);
  watcher.onDidChange(report);
  watcher.onDidCreate(report);
  watcher.onDidDelete(report);
  return watcher;
}

/** Reports a change on disk that no editor made: a pull, a generator, another tool. */
export function watchDisk(onChange: (path: string) => void): vscode.Disposable {
  const report = (uri: vscode.Uri) => {
    if (uri.scheme === "file") onChange(uri.fsPath);
  };
  const files = vscode.workspace.createFileSystemWatcher("**/*.{krs,krs.style,md,[sS][vV][gG]}");
  files.onDidChange(report);
  files.onDidCreate(report);
  files.onDidDelete(report);
  // A folder that comes or goes is one event, without its files' names.
  const folders = vscode.workspace.createFileSystemWatcher("**", false, true, false);
  const reportFolder = (uri: vscode.Uri) => {
    if (!isPreviewedUri(uri)) report(uri);
  };
  folders.onDidCreate(reportFolder);
  folders.onDidDelete(reportFolder);
  return vscode.Disposable.from(files, folders);
}
