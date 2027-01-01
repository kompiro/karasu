import type { DirEntry, DocumentStatus, FileSystemProvider } from "@karasu-tools/core";
import type { HostFsOp, HostFsValue, HostMessage, WebviewMessage } from "./protocol.js";

type FsResult = Extract<HostMessage, { type: "fsResult" }>;

interface Pending {
  resolve: (value: HostFsValue[HostFsOp]) => void;
  reject: (error: Error) => void;
}

/** A read the host refused or could not do. `notFound` is a missing file. */
export class HostFsError extends Error {
  constructor(
    message: string,
    readonly notFound: boolean,
  ) {
    super(message);
    this.name = "HostFsError";
  }
}

/**
 * The viewer's file system in the VS Code webview (#3312): every read is a
 * round trip to the extension host, which answers from the open editor buffer
 * or from disk (TPL-2996).
 *
 * Answers are cached, since one compile reads the entry and every import and
 * a view switch compiles again. The cache is tied to a generation that
 * `invalidate()` and `reset()` advance: an answer to a request made before the
 * newest change is still handed to the compile that asked (which drops it as
 * stale anyway), but never stored, so it cannot outlive the change. Requests
 * are not shared across generations for the same reason.
 *
 * A write (#3313) is sent with the text the viewer last read for the file as
 * its `base`, so the host can refuse it when the user has edited the file
 * since; on success the cache holds the written text. Deleting and creating
 * directories are not something the preview does, so those throw.
 */
export class HostFileSystem implements FileSystemProvider {
  private generation = 0;
  // A random start, so the replies the host still owes a previous load of
  // this page ("Reload Webviews") cannot match this page's requests.
  private nextId = 1 + Math.floor(Math.random() * 2 ** 40);
  private disposed = false;
  private readonly pending = new Map<number, Pending>();
  private readonly files = new Map<string, string>();
  private readonly dirs = new Map<string, DirEntry[]>();
  private readonly existence = new Map<string, boolean>();
  private readonly documents = new Map<string, DocumentStatus>();

  constructor(private readonly post: (message: WebviewMessage) => void) {}

  /** Feed a host `fsResult` to the request waiting for it. */
  handleResult(message: FsResult): void {
    const waiting = this.pending.get(message.id);
    if (!waiting) return;
    this.pending.delete(message.id);
    if (message.ok) waiting.resolve(message.value);
    else waiting.reject(new HostFsError(message.error, message.notFound));
  }

  /**
   * These files changed. Their text is read again; what depends on which files
   * there are is all dropped.
   */
  invalidate(paths: readonly string[]): void {
    this.generation++;
    for (const path of paths) this.files.delete(path);
    this.forgetPresence();
  }

  /** Nothing read so far is trusted. Returns the files it had an answer about. */
  reset(): string[] {
    const known = [...new Set([...this.files.keys(), ...this.documents.keys()])];
    this.generation++;
    this.files.clear();
    this.forgetPresence();
    return known;
  }

  /**
   * Drops directory listings, existence and document answers: a created or deleted
   * file changes them without being one of the paths they are kept under.
   */
  private forgetPresence(): void {
    this.dirs.clear();
    this.existence.clear();
    this.documents.clear();
  }

  /** The viewer is gone: fail what is still waiting and ignore later answers. */
  dispose(): void {
    this.disposed = true;
    for (const waiting of this.pending.values()) {
      waiting.reject(new HostFsError("The preview was closed.", false));
    }
    this.pending.clear();
  }

  readFile(path: string): Promise<string> {
    return this.cached(this.files, "readFile", path);
  }

  readDir(path: string): Promise<DirEntry[]> {
    return this.cached(this.dirs, "readDir", path);
  }

  exists(path: string): Promise<boolean> {
    return this.cached(this.existence, "exists", path);
  }

  /**
   * The host knows which entry it shows, and takes the project from that. `undefined`
   * when it could not tell, which reports nothing and does not fail the compile.
   */
  documentStatus(path: string): Promise<DocumentStatus | undefined> {
    return this.cached(this.documents, "documentStatus", path).catch(() => undefined);
  }

  async writeFile(path: string, content: string): Promise<void> {
    const base = this.files.get(path);
    await this.send({ type: "fs", id: 0, op: "writeFile", path, content, base });
    // A read made before this write must not overwrite the written text.
    this.generation++;
    this.files.set(path, content);
    this.forgetPresence();
  }

  delete(): Promise<void> {
    return Promise.reject(new HostFsError("The VS Code preview cannot delete files.", false));
  }

  mkdir(): Promise<void> {
    return Promise.reject(new HostFsError("The VS Code preview cannot create directories.", false));
  }

  private async cached<Op extends HostFsOp>(
    cache: Map<string, HostFsValue[Op]>,
    op: Op,
    path: string,
  ): Promise<HostFsValue[Op]> {
    const hit = cache.get(path);
    if (hit !== undefined) return hit;
    const generation = this.generation;
    const value = (await this.request(op, path)) as HostFsValue[Op];
    if (generation === this.generation && !this.disposed) cache.set(path, value);
    return value;
  }

  private request(op: HostFsOp, path: string): Promise<HostFsValue[HostFsOp]> {
    return this.send({ type: "fs", id: 0, op, path });
  }

  /** Post `message` under a fresh id and wait for the host's one answer to it. */
  private send(message: Extract<WebviewMessage, { type: "fs" }>): Promise<HostFsValue[HostFsOp]> {
    if (this.disposed) {
      return Promise.reject(new HostFsError("The preview was closed.", false));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.post({ ...message, id });
    });
  }
}
