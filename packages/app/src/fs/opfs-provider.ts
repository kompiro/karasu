import type { FileSystemProvider, DirEntry } from "@karasu-tools/core";

function isDomError(err: unknown, name: "NotFoundError" | "TypeMismatchError"): boolean {
  return err instanceof DOMException && err.name === name;
}

/**
 * OpfsFileSystemProvider — Origin Private File System による実装。
 * モダンブラウザで利用可能なサンドボックス内仮想ファイルシステム。
 */
export class OpfsFileSystemProvider implements FileSystemProvider {
  private rootPromise: Promise<FileSystemDirectoryHandle> | null = null;

  private getRoot(): Promise<FileSystemDirectoryHandle> {
    // A failure is not kept, or every later call would fail with it.
    this.rootPromise ??= navigator.storage.getDirectory().catch((err: unknown) => {
      this.rootPromise = null;
      throw err;
    });
    return this.rootPromise;
  }

  /**
   * パスを分解してディレクトリハンドルとファイル名を取得する。
   * create: true の場合、途中のディレクトリを自動作成する。
   */
  private async traverse(
    path: string,
    options?: { create?: boolean },
  ): Promise<{ dir: FileSystemDirectoryHandle; name: string }> {
    const segments = path.split("/").filter((s) => s !== "");
    if (segments.length === 0) {
      throw new Error("Invalid path: empty");
    }

    const name = segments.pop()!;
    let dir = await this.getRoot();

    for (const seg of segments) {
      dir = await dir.getDirectoryHandle(seg, {
        create: options?.create ?? false,
      });
    }

    return { dir, name };
  }

  async readFile(path: string): Promise<string> {
    const { dir, name } = await this.traverse(path);
    const fileHandle = await dir.getFileHandle(name);
    const read = async () => (await fileHandle.getFile()).text();
    // A save that commits during the read replaces the file, and Chromium then
    // fails the read with `NotReadableError` or `NotFoundError`. The file is
    // there, so a second read gives what was saved.
    return read().catch(read);
  }

  async writeFile(path: string, content: string): Promise<void> {
    const { dir, name } = await this.traverse(path, { create: true });
    const fileHandle = await dir.getFileHandle(name, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async readDir(path: string): Promise<DirEntry[]> {
    let dir: FileSystemDirectoryHandle;

    if (path === "/" || path === "") {
      dir = await this.getRoot();
    } else {
      const segments = path.split("/").filter((s) => s !== "");
      dir = await this.getRoot();
      for (const seg of segments) {
        dir = await dir.getDirectoryHandle(seg);
      }
    }

    const entries: DirEntry[] = [];
    for await (const [name, handle] of dir as unknown as AsyncIterable<
      [string, FileSystemHandle]
    >) {
      entries.push({
        name,
        kind: handle.kind === "directory" ? "directory" : "file",
      });
    }

    return entries.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * `false` means that nothing is at `path`. Callers write or replace on that
   * answer (the project index, a new file), so a store that could not answer
   * throws instead of reading as "not there" (#4091, TPL-1530).
   */
  async exists(path: string): Promise<boolean> {
    const segments = path.split("/").filter((s) => s !== "");
    const name = segments.pop();
    if (name === undefined) return true;

    let dir = await this.getRoot();
    try {
      for (const seg of segments) {
        dir = await dir.getDirectoryHandle(seg);
      }
    } catch (err) {
      // A parent that is missing, or is a file, has nothing below it.
      if (isDomError(err, "NotFoundError") || isDomError(err, "TypeMismatchError")) return false;
      throw err;
    }

    try {
      await dir.getFileHandle(name);
      return true;
    } catch (err) {
      if (isDomError(err, "NotFoundError")) return false;
      // The name is there, as a directory.
      if (isDomError(err, "TypeMismatchError")) return true;
      throw err;
    }
  }

  async delete(path: string): Promise<void> {
    const { dir, name } = await this.traverse(path);
    await dir.removeEntry(name, { recursive: true });
  }

  async mkdir(path: string): Promise<void> {
    const segments = path.split("/").filter((s) => s !== "");
    let _dir = await this.getRoot();

    for (const seg of segments) {
      _dir = await _dir.getDirectoryHandle(seg, { create: true });
    }
  }
}
