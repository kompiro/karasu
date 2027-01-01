import * as vscode from "vscode";
import { promises as nodeFs } from "node:fs";
import * as nodePath from "node:path";
import type { DeclaredPath } from "@karasu-tools/core";
import { resolveLocaleTag } from "@karasu-tools/i18n";
import type {
  HostMessage,
  DeclaredAt,
  WebviewMessage,
} from "@karasu-tools/app/vscode-webview-protocol";
import { watchFolder } from "./disk-watcher.js";
import type { ExtensionAssets } from "./extension-assets.js";
import {
  ALLOWED_PLACES,
  allowedRoots,
  checkRequestedPath,
  decideExists,
  decideFileWrite,
  documentRoot,
  documentsIn,
  documentStatusOf,
  foldersOutside,
  isDocumentPath,
  isRealPathWithinRoots,
  isShapePath,
  isWithinRoots,
  readThroughBuffers,
  shapesIn,
  type ProjectFileDeps,
  type ProjectFiles,
  type ProjectReadDecision,
} from "./host-files.js";
import { isAllowedExternalUrl, parseWebviewMessage } from "./message-validation.js";
import { coalesce } from "./message-queue.js";
import type { PackagedAsset } from "./packaged-assets.js";
import { PreviewFiles, type JudgedFile } from "./preview-files.js";
import { minimalEdit } from "./text-edit.js";
import { diagramThemeFromColorTheme } from "./theme-mapping.js";
import { buildWebviewHtml, generateNonce } from "./webview-html.js";

type FsRequest = Extract<WebviewMessage, { type: "fs" }>;

/** What the panel needs from the extension that the panel itself does not own. */
export interface PreviewPanelHost {
  /** Where the preview bundle is (TPL-1024). */
  assets: ExtensionAssets;
  /** Jump the editor to `nodeId`, defined in `filePath` (already checked to be readable). */
  onRevealNode(nodeId: string, filePath: string, path?: DeclaredPath): void;
  onDispose(): void;
}

/**
 * The preview: the app's viewer running in a webview (#3312, slice B of #2996).
 *
 * The page is written once. The viewer compiles in the webview and asks this
 * panel for every file it reads; the panel answers from the open editor buffer
 * or from disk, inside the workspace only. Editor events reach the viewer as
 * messages (`setEntry`, `filesChanged`, `highlight`, `setTheme`), so a drill,
 * a view switch or an edit never reloads the page and the view is kept.
 */
export class PreviewPanel {
  static readonly viewType = "karasu.preview";

  private readonly _panel: vscode.WebviewPanel;
  private readonly _host: PreviewPanelHost;
  private _entryPath: string;
  private _theme: "light" | "dark";
  /** Messages posted before the webview's listener is up, sent once it says `ready`. */
  private _queue: HostMessage[] | null = [];
  private readonly _files = new PreviewFiles(HOST_FILE_DEPS);
  /** Watchers of the folders outside the workspace that files were read from. */
  private readonly _outside = new Map<string, vscode.Disposable>();
  private readonly _disposables: vscode.Disposable[] = [];
  private _disposed = false;

  private constructor(panel: vscode.WebviewPanel, host: PreviewPanelHost, entryPath: string) {
    this._panel = panel;
    this._host = host;
    this._entryPath = entryPath;
    this._theme = diagramThemeFromColorTheme(vscode.window.activeColorTheme.kind);

    this._panel.onDidDispose(() => this.dispose(), null, this._disposables);
    this._panel.webview.onDidReceiveMessage(
      (data: unknown) => this._receive(data),
      null,
      this._disposables,
    );
    vscode.window.onDidChangeActiveColorTheme(
      (colorTheme) => {
        const next = diagramThemeFromColorTheme(colorTheme.kind);
        if (next === this._theme) return;
        this._theme = next;
        this._post({ type: "setTheme", theme: next });
      },
      null,
      this._disposables,
    );

    const webview = this._panel.webview;
    const asset = (name: PackagedAsset) => webview.asWebviewUri(host.assets.uri(name)).toString();
    webview.html = buildWebviewHtml({
      cspSource: webview.cspSource,
      nonce: generateNonce(),
      scriptUri: asset("webviewScript"),
      styleUri: asset("webviewStylesheet"),
      init: {
        entryPath,
        theme: this._theme,
        // VS Code applies a language change only after a reload, so the
        // locale is read once, here (TPL-2536).
        locale: resolveLocaleTag(vscode.env.language),
      },
    });
  }

  static create(host: PreviewPanelHost, entry: vscode.TextDocument): PreviewPanel {
    const panel = vscode.window.createWebviewPanel(
      PreviewPanel.viewType,
      "karasu Preview",
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        // The page loads only the staged bundle (#2996 decision 2).
        localResourceRoots: [host.assets.uri("webviewDir")],
      },
    );
    return new PreviewPanel(panel, host, entry.uri.fsPath);
  }

  get entryPath(): string {
    return this._entryPath;
  }

  get isDisposed(): boolean {
    return this._disposed;
  }

  /**
   * Show `document`'s model. The view starts over when the file is a
   * different one; for the same file the preview reads everything again,
   * keeping the view, since a file outside the watched folders may have
   * changed unseen.
   */
  showEntry(document: vscode.TextDocument): void {
    const path = document.uri.fsPath;
    if (path === this._entryPath) {
      this._post({ type: "refresh" });
      return;
    }
    this._entryPath = path;
    this._files.clear();
    this._unwatchOutside();
    this._post({ type: "setEntry", path });
  }

  /** These files changed, or folders came or went: an edit, a closed buffer, or the disk. */
  filesChanged(paths: string[]): void {
    const read = [...new Set(paths.flatMap((path) => this._files.affectedBy(path)))];
    if (read.length > 0) this._post({ type: "filesChanged", paths: read });
  }

  /**
   * Light the element that stands for `nodeId`. `declaredAt` is where the editor
   * cursor found it, which tells it from others of its id (#2935). The id is the
   * source's own, so the message names no other id space (#2818).
   */
  highlight(nodeId: string | null, declaredAt?: DeclaredAt): void {
    this._post({ type: "highlight", nodeId, declaredAt });
  }

  /**
   * Where the preview may list directories (#3312): the workspace folders,
   * plus the entry's directory when the entry lies outside all of them. File
   * contents are not bound to these (`decideFileRead`).
   */
  listableRoots(): string[] {
    return allowedRoots(workspaceFolderPaths(), this._entryPath);
  }

  /** Whether the document at a checked path may be read, and from where (#4481). */
  private _judgeDocument(path: string) {
    return this._judgeProjectFile(
      path,
      documentsIn(documentRoot(workspaceFolderPaths(), this._entryPath)),
    );
  }

  private async _judgeProjectFile(path: string, files: ProjectFiles) {
    const entry = this._entryPath;
    const judged = await this._files.judgeProjectFile(path, files);
    await this._watchJudged(judged, files.roots, entry);
    return judged;
  }

  /** Whether the file at a checked path may be read, by the rule for its kind. */
  private _judgeRead(path: string) {
    if (isDocumentPath(path)) return this._judgeDocument(path);
    if (isShapePath(path)) return this._judgeProjectFile(path, shapesIn(this.listableRoots()));
    return this._judgeSource(path);
  }

  private async _judgeSource(path: string) {
    const entry = this._entryPath;
    const roots = this.listableRoots();
    const judged = await this._files.judgeSource(path, roots);
    await this._watchJudged(judged, roots, entry);
    return judged;
  }

  /** Watches for changes of a file, or for one inside `roots` to come, its folder with it. */
  private async _watchJudged(
    { decision, names, isInside }: JudgedFile<ProjectReadDecision>,
    roots: readonly string[],
    entry: string,
  ): Promise<void> {
    if (decision.kind === "read") this._watchOutside(names, entry);
    if (decision.kind !== "notFound" || !isInside) return;
    const inside = names.filter((name) => isWithinRoots(name, roots));
    this._watchOutside(await Promise.all(inside.map((name) => firstMissing(name, roots))), entry);
  }

  /** `entry` is the one that the names were asked for. */
  private _watchOutside(names: readonly string[], entry: string): void {
    if (this._disposed || entry !== this._entryPath) return;
    for (const folder of foldersOutside(names, workspaceFolderPaths())) {
      if (this._outside.has(folder)) continue;
      const watcher = watchFolder(folder, (path) => this.filesChanged([path]));
      this._outside.set(folder, watcher);
    }
  }

  private _unwatchOutside(): void {
    for (const watcher of this._outside.values()) watcher.dispose();
    this._outside.clear();
  }

  /**
   * The checked path of a `.krs` / `.krs.style` the preview may read, or
   * `null`, for a jump. It is the name an editor holds the file under, if one does.
   */
  async readableSourcePath(value: unknown): Promise<string | null> {
    const path = checkRequestedPath(value);
    if (!path) return null;
    const { decision, names } = await this._judgeSource(path);
    if (decision.kind !== "read") return null;
    return names.find((name) => openBuffer(name) !== undefined) ?? path;
  }

  reveal(): void {
    this._panel.reveal();
  }

  private _post(message: HostMessage): void {
    if (this._disposed) return;
    if (this._queue) {
      this._queue = coalesce(this._queue, message);
      return;
    }
    void this._panel.webview.postMessage(message);
  }

  private _receive(data: unknown): void {
    // The webview is a trust boundary: every message is parsed against the
    // protocol before it is acted on (TPL-168).
    const message = parseWebviewMessage(data);
    if (!message) return;
    switch (message.type) {
      case "ready": {
        // The page's start values were the entry and theme when it was
        // written. Restate the current ones, so a page VS Code recreated
        // later does not open a file the user has since left (the viewer
        // ignores a repeat of what it already shows), then send what queued.
        const queued = this._queue ?? [];
        this._queue = null;
        void this._panel.webview.postMessage({ type: "setEntry", path: this._entryPath });
        void this._panel.webview.postMessage({ type: "setTheme", theme: this._theme });
        for (const m of queued) void this._panel.webview.postMessage(m);
        break;
      }
      case "fs":
        void this._answer(message);
        break;
      case "revealNode":
        void this.readableSourcePath(message.filePath).then((path) => {
          if (path && !this._disposed) this._host.onRevealNode(message.nodeId, path, message.path);
        });
        break;
      case "openExternal":
        // Parsed already, but the scheme check is the gate that matters here.
        if (isAllowedExternalUrl(message.url)) {
          void vscode.env.openExternal(vscode.Uri.parse(message.url));
        }
        break;
    }
  }

  private async _answer(request: FsRequest): Promise<void> {
    const { id } = request;
    const reply = (value: string | boolean | DirEntryValue[]) =>
      this._post({ type: "fsResult", id, ok: true, value });
    const fail = (error: string, notFound = false) =>
      this._post({ type: "fsResult", id, ok: false, notFound, error });
    const path = checkRequestedPath(request.path);
    if (!path) return fail("Not a plain absolute path.");
    try {
      switch (request.op) {
        case "readFile": {
          const { decision, names } = await this._judgeRead(path);
          if (decision.kind === "notFound") return fail(`No such file: ${path}`, true);
          if (decision.kind !== "read") return fail(decision.reason);
          return reply(
            await readThroughBuffers(
              decision.path,
              () => firstOpenBuffer(names),
              () => readDisk(decision.diskPath),
            ),
          );
        }
        case "documentStatus": {
          const status = documentStatusOf((await this._judgeDocument(path)).decision);
          return status ? reply(status) : fail("The document cannot be read.");
        }
        case "exists":
          return reply(await decideExists(path, this.listableRoots(), HOST_FILE_DEPS));
        case "writeFile": {
          const decision = await decideFileWrite(path, this.listableRoots(), HOST_FILE_DEPS);
          if (decision.kind === "refused") return fail(decision.reason);
          await applyPreviewWrite(path, request.content, request.base, decision.exists);
          return reply(true);
        }
        case "readDir": {
          const roots = this.listableRoots();
          if (
            !isWithinRoots(path, roots) ||
            !(await isRealPathWithinRoots(path, roots, nodeFs.realpath))
          ) {
            return fail(`Directories are listed only inside ${ALLOWED_PLACES}.`);
          }
          await this._files.follow(path, roots);
          return reply(await listDirectory(path));
        }
      }
    } catch (err) {
      const notFound = err instanceof vscode.FileSystemError && err.code === "FileNotFound";
      fail(err instanceof Error ? err.message : String(err), notFound);
    }
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._host.onDispose();
    this._unwatchOutside();
    this._panel.dispose();
    for (const d of this._disposables) d.dispose();
    this._disposables.length = 0;
  }
}

type DirEntryValue = { name: string; kind: "file" | "directory" };

/** The text of an open editor for `path`, or `undefined` when it is not open (TPL-2996). */
function openBuffer(path: string): string | undefined {
  const target = nodePath.resolve(path);
  return vscode.workspace.textDocuments
    .find((doc) => doc.uri.scheme === "file" && nodePath.resolve(doc.uri.fsPath) === target)
    ?.getText();
}

/** An editor may hold a file under any of the names it goes by. */
function firstOpenBuffer(names: readonly string[]): string | undefined {
  return names.map(openBuffer).find((text) => text !== undefined);
}

function workspaceFolderPaths(): string[] {
  return (vscode.workspace.workspaceFolders ?? [])
    .filter((folder) => folder.uri.scheme === "file")
    .map((folder) => folder.uri.fsPath);
}

const HOST_FILE_DEPS: ProjectFileDeps = {
  realpath: (path) => nodeFs.realpath(path),
  hasBuffer: (path) => openBuffer(path) !== undefined,
  isFile: async (path) => {
    if (!(await nodeFs.stat(path)).isFile()) return false;
    await nodeFs.access(path, nodeFs.constants.R_OK);
    return true;
  },
  readlink: (path) => nodeFs.readlink(path),
};

/**
 * `path`, or the topmost folder above it that is not there: what is created first. Its
 * parent is to be watched, so that lies inside `roots` too.
 */
async function firstMissing(path: string, roots: readonly string[]): Promise<string> {
  const parent = nodePath.dirname(path);
  if (!isWithinRoots(nodePath.dirname(parent), roots)) return path;
  const isThere = await nodeFs.stat(parent).then(
    (stats) => stats.isDirectory(),
    () => false,
  );
  return isThere ? path : firstMissing(parent, roots);
}

async function readDisk(path: string): Promise<string> {
  const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(path));
  return Buffer.from(bytes).toString("utf-8");
}

/**
 * Apply a preview write to the editor's buffer as a `WorkspaceEdit` (#3313):
 * it is not saved, so the document turns dirty and the editor's undo takes it
 * back, and the text stays the one source of truth (TPL-1207). Only the span
 * that changed is replaced. When the buffer no longer holds the text the
 * viewer computed the write from (the user typed meanwhile), or the viewer
 * sent none for a file that now exists, nothing is written. A file that does
 * not exist yet (a new style sheet) is created.
 */
async function applyPreviewWrite(
  path: string,
  content: string,
  base: string | undefined,
  exists: boolean,
): Promise<void> {
  const uri = vscode.Uri.file(path);
  const edit = new vscode.WorkspaceEdit();
  if (!exists && openBuffer(path) === undefined) {
    // Not `ignoreIfExists`: a file that appeared since the check would get
    // the text inserted at its top; failing the edit is the safe outcome.
    edit.createFile(uri, { overwrite: false, ignoreIfExists: false });
    edit.insert(uri, new vscode.Position(0, 0), content);
  } else {
    const document = await vscode.workspace.openTextDocument(uri);
    const current = document.getText();
    // An existing document is written only against the text it was computed
    // from: a write without a base was computed from nothing (the viewer read
    // the file as missing), so it must not replace what is there now.
    if (base === undefined || current !== base) {
      throw new Error("The file changed since the preview read it; nothing was written.");
    }
    const span = minimalEdit(current, content);
    if (!span) return;
    edit.replace(
      uri,
      new vscode.Range(document.positionAt(span.start), document.positionAt(span.end)),
      span.text,
    );
  }
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error("VS Code did not apply the edit.");
  }
}

async function listDirectory(path: string): Promise<DirEntryValue[]> {
  const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(path));
  return entries.map(([name, type]) => ({
    name,
    kind: type === vscode.FileType.Directory ? ("directory" as const) : ("file" as const),
  }));
}
