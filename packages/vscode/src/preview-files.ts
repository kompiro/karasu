import {
  decideFileRead,
  decideProjectFileRead,
  isKarasuSourcePath,
  isWithinRoots,
  namesOf,
  type FileReadDecision,
  type ProjectFileDeps,
  type ProjectFiles,
  type ProjectReadDecision,
} from "./host-files.js";

/**
 * A decision, and the names an editor may hold the file under. `isInside` is whether it
 * lies in the roots after symlinks, there or not.
 */
export interface JudgedFile<Decision> {
  decision: Decision;
  names: string[];
  isInside: boolean;
}

/**
 * The files the viewer asked about, so that a change reaches it under the names it asked
 * with (#4481). An editor or a watcher names a file as it is on disk or in the workspace,
 * and the viewer as an `import`, a `link` or a `url()` leads to it: through a symlink, or in another
 * case or Unicode normalization where that is the same.
 *
 * Kept free of any `vscode` import, like `host-files.ts`.
 */
export class PreviewFiles {
  /**
   * The names of each file on disk, by the path the viewer asks with, and the turn of the
   * request that found them: requests overlap, and the last one to start is right.
   */
  private asked = new Map<string, { names: string[]; turn: number }>();
  private turn = 0;
  private readonly platform: NodeJS.Platform;

  constructor(private readonly deps: ProjectFileDeps) {
    this.platform = deps.platform ?? process.platform;
  }

  clear(): void {
    // A new map, so that what is still being judged for the last entry stays out of it.
    this.asked = new Map();
  }

  /** Judges a model or style file. */
  async judgeSource(path: string, roots: readonly string[]): Promise<JudgedFile<FileReadDecision>> {
    // Outside `roots` only what may be read is followed: a change tells that a file is there.
    const isOurs = isWithinRoots(path, roots);
    const keep = this.expect(path, isOurs);
    const found = await namesOf(path, roots, this.deps);
    // A symlink named `.krs` to a file that is not on disk may lead to an editor's other file.
    let names = found.names.filter((name) => isKarasuSourcePath(name, this.platform));
    const decision = await decideFileRead(path, this.depsFor(names));
    if (decision.kind === "read" && ![path, found.real].includes(decision.diskPath)) {
      // The symlink changed in the meantime.
      names = [path, decision.diskPath];
    }
    // One that is not there is ours by where it leads, not only as it is written.
    const isMissing = decision.kind === "notFound" && isOurs && found.isInside;
    if (decision.kind === "read" || isMissing) keep(names);
    return { decision, names, isInside: found.isInside };
  }

  /** Follows a folder that is listed. */
  async follow(path: string, roots: readonly string[]): Promise<void> {
    const keep = this.expect(path);
    keep((await namesOf(path, roots, this.deps)).names);
  }

  /** Judges a document or a shape: one of `files`. */
  async judgeProjectFile(
    path: string,
    files: ProjectFiles,
  ): Promise<JudgedFile<ProjectReadDecision>> {
    // One that leads outside may become a file of the project; one written outside is not ours.
    const keep = this.expect(path, isWithinRoots(path, files.roots));
    const found = await namesOf(path, files.roots, this.deps);
    const decision = await decideProjectFileRead(path, files, this.depsFor(found.names));
    // A symlink that changed in the meantime: the names are of a file that was not judged.
    const isSame = decision.kind !== "read" || decision.diskPath === found.real;
    const names = isSame ? found.names : [path, decision.diskPath];
    if (decision.kind !== "refused") keep(names);
    return { decision, names, isInside: found.isInside };
  }

  /** The viewer's paths of what `changed` is, or is a folder above. */
  affectedBy(changed: string): string[] {
    const root = this.comparable(changed);
    const affected = [...this.asked]
      .filter(([, { names }]) => names.some((name) => isWithinRoots(this.comparable(name), [root])))
      .map(([path]) => path);
    // A model file nobody asked for yet can still be one that a listed folder gains.
    const isSource = isKarasuSourcePath(changed, this.platform);
    return [...new Set(isSource ? [changed, ...affected] : affected)];
  }

  /**
   * Takes a turn for `path`, and follows it from before it is judged, so that a change in
   * the meantime counts. Returns what keeps the names, unless a later turn has.
   */
  private expect(path: string, follows = true): (names: string[]) => void {
    const { asked } = this;
    const turn = ++this.turn;
    if (follows && !asked.has(path)) asked.set(path, { names: [path], turn });
    return (names) => {
      if ((asked.get(path)?.turn ?? 0) <= turn) asked.set(path, { names, turn });
    };
  }

  private depsFor(names: readonly string[]): ProjectFileDeps {
    return { ...this.deps, hasBuffer: () => names.some((name) => this.deps.hasBuffer(name)) };
  }

  private comparable(path: string): string {
    if (this.platform === "darwin") return path.normalize().toLowerCase();
    return this.platform === "win32" ? path.toLowerCase() : path;
  }
}
