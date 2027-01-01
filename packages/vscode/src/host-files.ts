/**
 * What the extension host checks and reads when the preview webview asks for
 * a file (#3312).
 *
 * The webview is a trust boundary (TPL-168): a path it posts is tainted. Every
 * request goes through `checkRequestedPath` (shape and encoding) and then one
 * of the decisions below, which judge the *real* path, after symlinks:
 *
 * - file contents and existence: any `.krs` / `.krs.style` on disk, wherever
 *   it lies, so a model that imports from outside the workspace folder still
 *   previews (the old preview and the LSP read them too). Only model files are
 *   exposed, and a symlink named `.krs` that points at another file is refused.
 * - documents (`.md`, #4481): inside the entry's own workspace folder only, or its
 *   directory when it lies in none. Any note on the disk is not the preview's to show.
 * - shapes (`.svg`, #4501): inside the workspace folders, plus the entry's directory when
 *   the entry lies outside them. A sheet of one folder may use the icons of another.
 * - directory listings (directory imports): inside the workspace folders only,
 *   plus the entry's directory when the entry lies outside them.
 *
 * Kept free of any `vscode` import so it can be unit-tested without the
 * extension host, like `message-validation.ts`.
 */
import * as nodePath from "node:path";
import type { DocumentStatus } from "@karasu-tools/core";

/** `allowedRoots` in the words of a refusal. */
export const ALLOWED_PLACES = "the workspace, or the folder of a .krs file opened from outside it";

/**
 * Where the preview may read: the workspace folders, plus the entry's own
 * directory when the entry lies in none of them (a `.krs` opened from outside
 * the workspace still previews, and only its neighbours become readable).
 */
export function allowedRoots(workspaceFolders: readonly string[], entryPath: string): string[] {
  const roots = workspaceFolders.map((folder) => nodePath.resolve(folder));
  if (!roots.some((root) => isWithinRoots(entryPath, [root]))) {
    roots.push(nodePath.dirname(nodePath.resolve(entryPath)));
  }
  return roots;
}

/**
 * The project whose documents the preview may read: the workspace folder that holds the
 * entry (the innermost, when folders nest), or the entry's directory.
 */
export function documentRoot(workspaceFolders: readonly string[], entryPath: string): string {
  const holding = workspaceFolders
    .map((folder) => nodePath.resolve(folder))
    .filter((folder) => isWithinRoots(entryPath, [folder]))
    .sort((a, b) => b.length - a.length);
  return holding[0] ?? nodePath.dirname(nodePath.resolve(entryPath));
}

/**
 * The normalized absolute path a request names, or `null` when it is not a
 * plain absolute path: not a string, empty, carrying a NUL, or spelling a
 * separator or a dot as a percent escape (a file system path is never
 * URL-encoded, so an escape can only be an attempt to slip past the checks).
 */
export function checkRequestedPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  if (value.includes("\0")) return null;
  if (/%(?:2f|5c|2e|00)/i.test(value)) return null;
  if (!nodePath.isAbsolute(value)) return null;
  return nodePath.resolve(value);
}

/** Whether `path` is one of `roots` or lies below one, compared after normalization. */
export function isWithinRoots(path: string, roots: readonly string[]): boolean {
  const target = nodePath.resolve(path);
  return roots.some((root) => {
    const relative = nodePath.relative(nodePath.resolve(root), target);
    const climbs = relative === ".." || relative.startsWith(`..${nodePath.sep}`);
    return !climbs && !nodePath.isAbsolute(relative);
  });
}

/**
 * Whether the file a checked path names really lies within the roots, after
 * symlinks are resolved on both sides (a workspace can itself sit under a
 * symlink). A path that does not exist cannot point anywhere, so it passes
 * and the read reports it missing.
 */
export async function isRealPathWithinRoots(
  path: string,
  roots: readonly string[],
  realpath: (p: string) => Promise<string>,
): Promise<boolean> {
  let real: string;
  try {
    real = await realpath(path);
  } catch {
    return true;
  }
  const realRoots = await Promise.all(roots.map((root) => realpath(root).catch(() => root)));
  return isWithinRoots(real, realRoots);
}

/**
 * A file's text as the user sees it: the open editor's buffer when the file is
 * open, so an unsaved edit reaches the preview, and the disk otherwise
 * (TPL-2996). This holds for every file a compile reads, not only the entry.
 */
export async function readThroughBuffers(
  path: string,
  openBuffer: (path: string) => string | undefined,
  readDisk: (path: string) => Promise<string>,
): Promise<string> {
  const buffer = openBuffer(path);
  return buffer !== undefined ? buffer : readDisk(path);
}

/**
 * Whether a path names a model or style file, the only files the preview has
 * reason to open. Case-insensitive where the file system is, so `.KRS` is a
 * model file on Windows and macOS (and a case trick cannot dodge the check).
 */
export function isKarasuSourcePath(
  path: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const name = comparableName(path, platform);
  return name.endsWith(".krs") || name.endsWith(".krs.style");
}

/** Whether a path names a Markdown file, which a `link` may lead to (#4481). */
export function isDocumentPath(
  path: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return comparableName(path, platform).endsWith(".md");
}

/**
 * Whether a path names an SVG file, which a `shape` may use (#4501). In any case on every
 * platform, as core reads the argument of `url()`.
 */
export function isShapePath(path: string): boolean {
  return /\.svg$/i.test(path);
}

function comparableName(path: string, platform: NodeJS.Platform): string {
  return platform === "win32" || platform === "darwin" ? path.toLowerCase() : path;
}

/** What the host needs to judge a request. `realpath` rejects for a missing path. */
export interface HostFileDeps {
  realpath: (path: string) => Promise<string>;
  /** Whether an editor holds the file at this path (its text may not be on disk yet). */
  hasBuffer: (path: string) => boolean;
  platform?: NodeJS.Platform;
}

/** What judging a document or a shape takes besides. Both reject for a path that is not there. */
export interface ProjectFileDeps extends HostFileDeps {
  /** Whether it is a file; rejects too for one that may not be read. */
  isFile: (path: string) => Promise<boolean>;
  /** Where the symlink at `path` leads, as written; rejects for anything else. */
  readlink: (path: string) => Promise<string>;
}

export type FileReadDecision =
  /** Read the buffer at `path` if one is open, else the disk at `diskPath`. */
  | { kind: "read"; path: string; diskPath: string }
  | { kind: "notFound" }
  | { kind: "refused"; reason: string };

/** `unreadable`: the file system does not say (no permission, a failed disk). */
export type ProjectReadDecision = FileReadDecision | { kind: "unreadable"; reason: string };

/** Nothing is at the path. `EINVAL` is `readlink` at a file that is no symlink. */
const ABSENT = new Set(["ENOENT", "ENOTDIR", "ELOOP", "ENAMETOOLONG", "EINVAL"]);

function isAbsent(error: unknown): boolean {
  return error instanceof Error && ABSENT.has((error as NodeJS.ErrnoException).code ?? "");
}

const NOT_A_SOURCE: FileReadDecision = {
  kind: "refused",
  reason: "Only .krs and .krs.style files are read.",
};

/** Whether the file a checked path names may be read, and from where. */
export async function decideFileRead(path: string, deps: HostFileDeps): Promise<FileReadDecision> {
  const real = await deps.realpath(path).catch(() => null);
  if (real === null) {
    // Not on disk: only an open editor can hold it, and then its own name is
    // all there is to judge.
    if (deps.hasBuffer(path) && isKarasuSourcePath(path, deps.platform)) {
      return { kind: "read", path, diskPath: path };
    }
    // As for one that is there, so that the answer does not tell which it is.
    return isKarasuSourcePath(path, deps.platform) ? { kind: "notFound" } : NOT_A_SOURCE;
  }
  if (!isKarasuSourcePath(real, deps.platform)) return NOT_A_SOURCE;
  return { kind: "read", path, diskPath: real };
}

/** The files of one kind that the preview reads, and where they may lie. */
export interface ProjectFiles {
  roots: readonly string[];
  isKind: (path: string, platform?: NodeJS.Platform) => boolean;
  refusal: string;
}

/** The documents (`.md`) of the project at `root` (#4481). */
export function documentsIn(root: string): ProjectFiles {
  const refusal = "Only documents of the project are read.";
  return { roots: [root], isKind: isDocumentPath, refusal };
}

/** The SVG files a `shape` may use, inside `roots` (#4501). */
export function shapesIn(roots: readonly string[]): ProjectFiles {
  return {
    roots,
    isKind: isShapePath,
    refusal: `SVG files are read only inside ${ALLOWED_PLACES}.`,
  };
}

/**
 * Whether the document or the shape a checked path names may be read, and from where.
 * Only a file of its kind whose real path lies inside the roots. What lies outside is
 * refused whether or not it is there, so an answer tells nothing about it.
 */
export async function decideProjectFileRead(
  path: string,
  { roots, isKind, refusal }: ProjectFiles,
  deps: ProjectFileDeps,
): Promise<ProjectReadDecision> {
  let failure: unknown;
  const noteFailure = (error: unknown): null => {
    if (!isAbsent(error)) failure = error;
    return null;
  };
  const real = await deps.realpath(path).catch(noteFailure);
  const place = real ?? (await realpathOfExisting(path, deps));
  const realRoots = await Promise.all(roots.map((root) => realpathOfExisting(root, deps)));
  if (!isWithinRoots(place, realRoots)) return { kind: "refused", reason: refusal };
  if (!isKind(place, deps.platform)) return { kind: "notFound" };
  // Where a path leads is unknown after a failure, so not even an editor's text is handed over.
  const isHeld = (real !== null || failure === undefined) && deps.hasBuffer(path);
  const isThere = isHeld || (real !== null && (await deps.isFile(real).catch(noteFailure)));
  if (!isThere) {
    return failure === undefined
      ? { kind: "notFound" }
      : { kind: "unreadable", reason: `The file cannot be read: ${path}` };
  }
  return { kind: "read", path, diskPath: place };
}

/** How many symlinks to nothing one path may follow in all: they can lead in a circle. */
const MAX_LINKS = 40;

/** `path` after symlinks, of which the part that exists is followed when the file does not. */
async function realpathOfExisting(
  path: string,
  deps: ProjectFileDeps,
  budget = { links: MAX_LINKS },
): Promise<string> {
  try {
    return await deps.realpath(path);
  } catch {
    const parent = nodePath.dirname(path);
    if (parent === path) return path;
    const real = nodePath.join(
      await realpathOfExisting(parent, deps, budget),
      nodePath.basename(path),
    );
    const target = budget.links-- > 0 ? await deps.readlink(real).catch(() => null) : null;
    if (target === null) return real;
    // Not normalized: a `..` is of where a symlink before it leads.
    const next = nodePath.isAbsolute(target)
      ? target
      : nodePath.dirname(real) + nodePath.sep + target;
    return realpathOfExisting(next, deps, budget);
  }
}

/**
 * The names a file or a folder goes by: `path`, where that leads after symlinks, and that
 * place as named in each of `roots`, which can itself be opened through a symlink.
 * `isInside` tells whether the place lies in one of them.
 */
export async function namesOf(
  path: string,
  roots: readonly string[],
  deps: ProjectFileDeps,
): Promise<{ names: string[]; real: string; isInside: boolean }> {
  const real = await realpathOfExisting(path, deps);
  const names = [path, real];
  let isInside = false;
  for (const root of roots) {
    const realRoot = await realpathOfExisting(root, deps);
    if (isWithinRoots(real, [realRoot])) {
      isInside = true;
      names.push(nodePath.join(root, nodePath.relative(realRoot, real)));
    }
  }
  return { names: [...new Set(names)], real, isInside };
}

/** The folders of `names` that no workspace folder holds, whose changes VS Code does not report. */
export function foldersOutside(names: readonly string[], folders: readonly string[]): string[] {
  const parents = new Set(names.map((name) => nodePath.dirname(name)));
  return [...parents].filter((parent) => !isWithinRoots(parent, folders));
}

/** What the viewer is told of a document: the decision its read would get, if there is one. */
export function documentStatusOf(decision: ProjectReadDecision): DocumentStatus | undefined {
  if (decision.kind === "unreadable") return undefined;
  if (decision.kind === "read") return "found";
  return decision.kind === "notFound" ? "missing" : "outside";
}

/**
 * Whether a checked path exists, as far as the preview may know: a model file
 * anywhere, or anything inside the readable roots. Everything else answers
 * `false`, so a refusal does not reveal what lies outside.
 */
export async function decideExists(
  path: string,
  roots: readonly string[],
  deps: HostFileDeps,
): Promise<boolean> {
  if (deps.hasBuffer(path) && isKarasuSourcePath(path, deps.platform)) return true;
  const real = await deps.realpath(path).catch(() => null);
  if (real === null) return false;
  if (isKarasuSourcePath(real, deps.platform)) return true;
  return isRealPathWithinRoots(path, roots, deps.realpath);
}

export type FileWriteDecision =
  /** Apply the write to `path`; `exists` says whether the file is there to edit. */
  { kind: "write"; path: string; exists: boolean } | { kind: "refused"; reason: string };

/**
 * Whether the preview may write a checked path (#3313). Narrower than a read:
 * the file must be a `.krs` / `.krs.style` and lie inside the writable roots
 * (the workspace folders, plus an outside entry's directory), both judged on
 * the real path. A file that does not exist yet (a new style sheet) is judged
 * by its parent directory's real path and its own name.
 */
export async function decideFileWrite(
  path: string,
  roots: readonly string[],
  deps: HostFileDeps,
): Promise<FileWriteDecision> {
  const refused = (reason: string): FileWriteDecision => ({ kind: "refused", reason });
  const outside = `Files are written only inside ${ALLOWED_PLACES}.`;
  const realRoots = await Promise.all(roots.map((root) => deps.realpath(root).catch(() => root)));
  const real = await deps.realpath(path).catch(() => null);
  if (real !== null) {
    if (!isKarasuSourcePath(real, deps.platform)) {
      return refused("Only .krs and .krs.style files are written.");
    }
    if (!isWithinRoots(real, realRoots)) return refused(outside);
    return { kind: "write", path, exists: true };
  }
  if (!isKarasuSourcePath(path, deps.platform)) {
    return refused("Only .krs and .krs.style files are written.");
  }
  const realParent = await deps.realpath(nodePath.dirname(path)).catch(() => null);
  if (realParent === null) return refused("The directory to write into does not exist.");
  if (!isWithinRoots(realParent, realRoots)) {
    return refused(outside);
  }
  return { kind: "write", path, exists: false };
}
