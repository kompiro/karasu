import { isWithinRoots } from "./host-files.js";

/**
 * The documents the viewer asked about (#4481), so that a change of any other `.md` file
 * is not passed on. An editor or a watcher names a file as it is on disk, and the viewer
 * as a `link` leads to it: through a symlink, or in another case or Unicode normalization
 * where that is the same.
 *
 * Kept free of any `vscode` import, like `host-files.ts`.
 */
export class TrackedDocuments {
  /** Where each document is on disk, by the path the viewer asks with. */
  private readonly places = new Map<string, string>();

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  track(path: string, diskPath: string = path): void {
    this.places.set(path, diskPath);
  }

  clear(): void {
    this.places.clear();
  }

  /** The viewer's paths of the documents that `changed` is, or is a folder above. */
  affectedBy(changed: string): string[] {
    const root = this.comparable(changed);
    return [...this.places]
      .filter((names) => names.some((name) => isWithinRoots(this.comparable(name), [root])))
      .map(([path]) => path);
  }

  private comparable(path: string): string {
    if (this.platform === "darwin") return path.normalize().toLowerCase();
    return this.platform === "win32" ? path.toLowerCase() : path;
  }
}
