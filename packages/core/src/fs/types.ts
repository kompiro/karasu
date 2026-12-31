import type { DocumentStatus } from "../types/common.js";

/**
 * FileSystemProvider — 環境非依存のファイルシステム抽象化
 *
 * ブラウザ（OPFS）、VSCode（workspace.fs）、テスト（InMemory）で
 * 同一の interface を通じてファイル操作を行う。
 */

export interface DirEntry {
  name: string;
  kind: "file" | "directory";
}

export interface FsEvent {
  type: "change" | "create" | "delete";
  path: string;
}

export interface Disposable {
  dispose(): void;
}

export interface FileSystemProvider {
  readFile(path: string): Promise<string>;
  writeFile(path: string, content: string): Promise<void>;
  readDir(path: string): Promise<DirEntry[]>;
  exists(path: string): Promise<boolean>;
  delete(path: string): Promise<void>;
  mkdir(path: string): Promise<void>;
  /**
   * Whether the document at `path`, linked from the model that `entryPath` opens, can
   * be read. It must be the decision the host makes when it reads the file: inside
   * the project after symlinks, a file, `.md`. A host that hands over no documents
   * leaves this out or answers `undefined`, and no link is reported.
   */
  documentStatus?(path: string, entryPath: string): Promise<DocumentStatus | undefined>;
  watch?(path: string, callback: (event: FsEvent) => void): Disposable;
  /**
   * Atomic read-modify-write of a single file: read the current content
   * (treating a missing file as ""), apply `transform`, and write the result.
   * Providers that back a shared store (e.g. `ObservableFileSystemProvider`)
   * serialize the whole read→write per path so concurrent writers — the
   * editor's auto-save and a GUI style append — can't clobber each other
   * (#1563). Optional; callers fall back to a plain read+write when absent.
   *
   * `transform` must be pure: it must NOT call back into this provider for the
   * same path (a nested `writeFile`/`update` would deadlock against the
   * in-progress serialized task). It receives the current content and returns
   * the next content.
   */
  update?(path: string, transform: (current: string) => string | Promise<string>): Promise<void>;
}
