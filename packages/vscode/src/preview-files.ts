import {
  decideDocumentRead,
  decideFileRead,
  isKarasuSourcePath,
  isWithinRoots,
  namesOf,
  type DocumentFileDeps,
  type DocumentReadDecision,
  type FileReadDecision,
} from "./host-files.js";

/** A decision, and the names an editor may hold the file under. */
export interface JudgedFile<Decision> {
  decision: Decision;
  names: string[];
}

/**
 * The files the viewer asked about, so that a change reaches it under the names it asked
 * with (#4481). An editor or a watcher names a file as it is on disk or in the workspace,
 * and the viewer as an `import` or a `link` leads to it: through a symlink, or in another
 * case or Unicode normalization where that is the same.
 *
 * Kept free of any `vscode` import, like `host-files.ts`.
 */
export class PreviewFiles {
  /** The names of each file on disk, by the path the viewer asks with. */
  private asked = new Map<string, string[]>();
  private readonly platform: NodeJS.Platform;

  constructor(private readonly deps: DocumentFileDeps) {
    this.platform = deps.platform ?? process.platform;
  }

  clear(): void {
    // A new map, so that what is still being judged for the last entry stays out of it.
    this.asked = new Map();
  }

  /** Judges a model or style file. */
  async judgeSource(path: string, roots: readonly string[]): Promise<JudgedFile<FileReadDecision>> {
    const followed = await this.follow(path, roots);
    // A symlink named `.krs` to a file that is not on disk may lead to an editor's other file.
    const names = followed.filter((name) => isKarasuSourcePath(name, this.platform));
    return { decision: await decideFileRead(path, this.depsFor(names)), names };
  }

  /** Follows a file or a folder, of which nothing is judged. Returns its names. */
  async follow(path: string, roots: readonly string[]): Promise<string[]> {
    this.expect(path);
    const { asked } = this;
    const names = await namesOf(path, roots, this.deps);
    asked.set(path, names);
    return names;
  }

  /** Judges a document of the project at `root`. */
  async judgeDocument(path: string, root: string): Promise<JudgedFile<DocumentReadDecision>> {
    // One that leads outside may become a file of the project; one written outside is not ours.
    if (isWithinRoots(path, [root])) this.expect(path);
    const { asked } = this;
    let names = await namesOf(path, [root], this.deps);
    const decision = await decideDocumentRead(path, root, this.depsFor(names));
    // A symlink that changed in the meantime: the names are of a file that was not judged.
    if (decision.kind === "read" && !names.includes(decision.diskPath)) {
      names = [path, decision.diskPath];
    }
    if (decision.kind !== "refused") asked.set(path, names);
    return { decision, names };
  }

  /** The viewer's paths of what `changed` is, or is a folder above. */
  affectedBy(changed: string): string[] {
    const root = this.comparable(changed);
    const affected = [...this.asked]
      .filter(([, names]) => names.some((name) => isWithinRoots(this.comparable(name), [root])))
      .map(([path]) => path);
    // A model file nobody asked for yet can still be one that a listed folder gains.
    const isSource = isKarasuSourcePath(changed, this.platform);
    return [...new Set(isSource ? [changed, ...affected] : affected)];
  }

  /** Follows `path` from before it is judged, so that a change in the meantime counts. */
  private expect(path: string): void {
    if (!this.asked.has(path)) this.asked.set(path, [path]);
  }

  private depsFor(names: readonly string[]): DocumentFileDeps {
    return { ...this.deps, hasBuffer: () => names.some((name) => this.deps.hasBuffer(name)) };
  }

  private comparable(path: string): string {
    if (this.platform === "darwin") return path.normalize().toLowerCase();
    return this.platform === "win32" ? path.toLowerCase() : path;
  }
}
