import type {
  DirEntry,
  Disposable,
  DocumentStatus,
  FileSystemProvider,
  FsEvent,
} from "@karasu-tools/core";
import { normalizePath } from "@karasu-tools/core";
import { isAtOrBelow, moveKeys, pathAfterMove } from "../utils/path-scope.js";
import type { EditorStore, SaveResult } from "./editor-store.js";
import { PASTE_COMPARE_FILE } from "./paste-compare-file.js";
import { SerialQueue } from "./serial-queue.js";
import type { TabChannel } from "./tab-channel.js";
import type { OutsideEvent, TabStore } from "./tab-store.js";

interface Subscription {
  rootPath: string;
  callback: (event: FsEvent) => void;
}

/** A save of the editor that has not ended. */
interface UnfinishedSave {
  path: string;
  /** Goes on at `path`, whatever it was doing under the name before. */
  startAt: (path: string) => void;
}

/**
 * ObservableFileSystemProvider — wraps another `FileSystemProvider` and
 * notifies subscribers after every successful mutation.
 *
 * Every write finds out first whether the file is there, so subscribers can tell
 * `create` from `change`. `delete` emits `delete`; `mkdir` emits `create`.
 * `readDir` and `exists` pass through unchanged. Failed mutations do not fire
 * events — the file system state didn't change.
 *
 * Subscribers register with `watch(rootPath, callback)` and receive every
 * event whose `path` is a descendant of `rootPath`. The returned
 * `Disposable` removes the subscription. Used by the `FileTree` sidebar
 * to reflect external writes (GUI style bootstrap, AI translate, …) that
 * bypass the tree's own mutation ops.
 *
 * Mutations to a given path are serialized through a per-path `SerialQueue`
 * (#1563): every writer that shares this provider — the editor's auto-save,
 * the GUI edge-direction append (a read-modify-write via {@link update}),
 * snapshot content writes — runs one at a time per file, so a slow
 * read-modify-write can't be clobbered by an interleaving write. (Index
 * read-modify-writes in ProjectManager / SnapshotManager span a read this
 * provider can't see, so those keep their own queue.)
 *
 * `readFile` takes its turn on the same queue, so it returns what the writes
 * asked for before it leave: a file opened right after it was edited shows the
 * edit, not the content its save is about to replace (#4057). A write asked for
 * during a read waits for it in turn. A queued task
 * must therefore not read its own path through this provider; it would wait
 * for itself.
 *
 * For the editor it also keeps, per file, the content the buffer was last in step
 * with (`EditorStore`), so a save can tell that another tab has written the file
 * since (#4075). Writes from this tab go through the queue and move that content
 * along; a write from another tab is only seen by comparing.
 *
 * With `tabs`, every event also goes to the other tabs, and theirs come in through
 * `watchOutside` (#4478).
 */
export class ObservableFileSystemProvider implements FileSystemProvider, EditorStore, TabStore {
  private readonly subscriptions = new Set<Subscription>();
  private readonly pathQueues = new Map<string, SerialQueue>();
  private readonly inStep = new Map<string, string>();
  private readonly unfinishedSaves = new Set<UnfinishedSave>();

  /**
   * Without `tabs`, no other tab is told or heard. `storesProjects` is false over a
   * host's own files, where `/projects` is any folder and the host says what it hands over.
   */
  constructor(
    private readonly delegate: FileSystemProvider,
    private readonly tabs?: TabChannel,
    private readonly storesProjects = true,
  ) {}

  /** The serial queue for a path, created on first use. Keyed by normalized path. */
  private queueFor(path: string): SerialQueue {
    const key = normalizePath(path);
    let queue = this.pathQueues.get(key);
    if (!queue) {
      queue = new SerialQueue();
      this.pathQueues.set(key, queue);
    }
    return queue;
  }

  readFile(path: string): Promise<string> {
    return this.queueFor(path).run(() => this.delegate.readFile(path));
  }

  writeFile(path: string, content: string): Promise<void> {
    return this.queueFor(path).run(async () => {
      // Read only where the editor compares: the write itself replaces the file anyway.
      // After a failed read the content kept stays, so the editor's next save asks.
      const compared = this.inStep.has(normalizePath(path));
      const disk = compared ? await this.readOrMissing(path).catch(() => undefined) : undefined;
      const existed = disk !== undefined || (await this.delegate.exists(path).catch(() => false));
      await this.replace(path, disk, content, existed);
    });
  }

  /** Unqueued write + event emit — the body shared by every mutation of a file's content. */
  private async write(path: string, content: string, existed: boolean): Promise<void> {
    await this.delegate.writeFile(path, content);
    this.emit({ type: existed ? "change" : "create", path: normalizePath(path) });
  }

  /**
   * A write from this tab that is not the editor's own save. The editor hears of
   * it from the event, so it is no outside change, unless the disk already had
   * one: that stays for the next save to find.
   */
  private async replace(
    path: string,
    disk: string | undefined,
    content: string,
    existed: boolean,
  ): Promise<void> {
    await this.write(path, content, existed);
    if (disk !== undefined && disk === this.contentInStep(path)) this.setInStep(path, content);
  }

  /**
   * Unqueued read: `undefined` for a file that is not there. One that is there, or
   * may be, and cannot be read throws, so that nobody writes over it unseen.
   */
  private async readOrMissing(path: string): Promise<string | undefined> {
    try {
      return await this.delegate.readFile(path);
    } catch (err) {
      if (await this.delegate.exists(path).catch(() => true)) throw err;
      return undefined;
    }
  }

  /**
   * Serialized read-modify-write: the read and the write run as one task on the
   * path's queue, so no other write/update to the same path can interleave
   * between them (the lost-update fix for #1563). A missing file reads as "";
   * one that cannot be read is left alone, and the update fails.
   */
  update(path: string, transform: (current: string) => string | Promise<string>): Promise<void> {
    return this.queueFor(path).run(async () => {
      const disk = await this.readOrMissing(path);
      await this.replace(path, disk, await transform(disk ?? ""), disk !== undefined);
    });
  }

  contentInStep(path: string): string | undefined {
    return this.inStep.get(normalizePath(path));
  }

  setInStep(path: string, content: string): void {
    this.inStep.set(normalizePath(path), content);
  }

  moveInStep(from: string, to: string): void {
    moveKeys(this.inStep, normalizePath(from), normalizePath(to));
  }

  followMove(from: string, to: string): void {
    this.moveInStep(from, to);
    for (const save of this.unfinishedSaves) {
      if (!isAtOrBelow(save.path, normalizePath(from))) continue;
      save.startAt(pathAfterMove(save.path, normalizePath(from), normalizePath(to)));
    }
  }

  /**
   * Runs `task` with what the disk has, on the queue of the file. When another tab
   * moves the file before that has ended, both happen under the new name. One that
   * waits would make the old file again, and one that is writing may have done so:
   * the file under the new name has nothing of it.
   */
  private withDisk<T>(
    path: string,
    task: (path: string, disk: string | undefined) => Promise<T>,
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      let latest = 0;
      const startAt = (at: string) => {
        const turn = ++latest;
        unfinished.path = at;
        const settle = (end: () => void) => {
          // Of a turn under an old name: the one under the new name answers.
          if (turn !== latest) return;
          this.unfinishedSaves.delete(unfinished);
          end();
        };
        void this.queueFor(at).run(async () => {
          if (turn !== latest) return;
          try {
            const disk = await this.readOrMissing(at);
            if (turn !== latest) return;
            const result = await task(at, disk);
            settle(() => resolve(result));
          } catch (err) {
            settle(() => reject(err));
          }
        });
      };
      const unfinished: UnfinishedSave = { path, startAt };
      this.unfinishedSaves.add(unfinished);
      startAt(normalizePath(path));
    });
  }

  save(path: string, content: string, expected?: string): Promise<SaveResult> {
    return this.withDisk<SaveResult>(path, async (at, disk) => {
      const known = expected ?? this.contentInStep(at);
      if (disk !== undefined && known !== undefined && disk !== known) {
        if (disk !== content) return { conflict: disk };
      } else {
        await this.write(at, content, disk !== undefined);
      }
      this.setInStep(at, content);
      return "saved";
    });
  }

  takeOutside(path: string, shown: string, mine: string): Promise<SaveResult | "unchanged"> {
    return this.withDisk<SaveResult | "unchanged">(path, async (at, disk) => {
      if (disk === shown) return "unchanged";
      if (disk !== undefined && disk !== mine) return { conflict: disk };
      if (disk === undefined) await this.write(at, mine, false);
      this.setInStep(at, mine);
      return "saved";
    });
  }

  /**
   * Whether a project's document can be opened beside the diagram. The project is a
   * stored one or the directory `karasu serve` was given, of which the documents that a
   * model links to are here (#4480). A host with files of its own answers itself
   * (#4481). Unanswered for an entry elsewhere (a shared link), whose files are not here,
   * and for text pasted to compare, whose project is unknown.
   */
  async documentStatus(path: string, entryPath: string): Promise<DocumentStatus | undefined> {
    if (!this.storesProjects) return this.delegate.documentStatus?.(path, entryPath);
    const root = /^\/(?:projects\/[^/]+|serve\?)(?=\/)/.exec(normalizePath(entryPath))?.[0];
    if (!root || entryPath.endsWith(`/${PASTE_COMPARE_FILE}`)) return undefined;
    const target = normalizePath(path);
    if (!target.startsWith(`${root}/`)) return "outside";
    try {
      await this.readFile(target);
      return "found";
    } catch {
      return "missing";
    }
  }

  async readDir(path: string): Promise<DirEntry[]> {
    return this.delegate.readDir(path);
  }

  async exists(path: string): Promise<boolean> {
    return this.delegate.exists(path);
  }

  delete(path: string): Promise<void> {
    return this.remove(path);
  }

  deleteMoved(from: string, to: string): Promise<void> {
    return this.remove(from, normalizePath(to));
  }

  private remove(path: string, movedTo?: string): Promise<void> {
    // Serialized on the same per-path queue so a delete can't interleave with a
    // queued write/update of the same file.
    return this.queueFor(path).run(async () => {
      await this.delegate.delete(path);
      for (const kept of [...this.inStep.keys()]) {
        if (isAtOrBelow(kept, normalizePath(path))) this.inStep.delete(kept);
      }
      this.emit({ type: "delete", path: normalizePath(path) }, movedTo);
    });
  }

  async mkdir(path: string): Promise<void> {
    await this.delegate.mkdir(path);
    this.emit({ type: "create", path: normalizePath(path) });
  }

  watch(rootPath: string, callback: (event: FsEvent) => void): Disposable {
    const sub: Subscription = { rootPath: normalizePath(rootPath), callback };
    this.subscriptions.add(sub);
    return { dispose: () => this.subscriptions.delete(sub) };
  }

  /** Tells subscribers of files that changed behind this provider, on a host's side. */
  changedOutside(paths: readonly string[]): void {
    for (const path of paths) this.emit({ type: "change", path: normalizePath(path) });
  }

  watchOutside(rootPath: string, callback: (event: OutsideEvent) => void): Disposable {
    const root = normalizePath(rootPath);
    const listening = this.tabs?.listen((event) => {
      if (isDescendant(event.path, root)) callback(event);
    });
    return { dispose: () => listening?.dispose() };
  }

  private emit(event: FsEvent, movedTo?: string): void {
    for (const sub of this.subscriptions) {
      if (isDescendant(event.path, sub.rootPath)) {
        sub.callback(event);
      }
    }
    // Snapshots and temporary files, which no tab shows.
    if (event.path.includes("/.")) return;
    this.tabs?.send(movedTo === undefined ? event : { ...event, movedTo });
  }
}

function isDescendant(path: string, root: string): boolean {
  if (path === root) return true;
  if (root === "/") return true;
  return path.startsWith(root + "/");
}
