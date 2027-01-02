import { lstat, readdir, readFile } from "node:fs/promises";
import { basename, dirname, posix, resolve, sep } from "node:path";
import {
  type DirEntry,
  documentLinksOf,
  type FileSystemProvider,
  ImportResolver,
  isSafeRelativePath,
  Parser,
  validateStyleValues,
} from "@karasu-tools/core";

/** The one name that the app opens after it imports a ZIP. */
const ENTRY = "index.krs";

/** What the app keeps of a ZIP it imports (`packages/app/src/utils/import-project-zip.ts`). */
export const KEPT = /(\.krs|\.krs\.style|\.md|\.[sS][vV][gG])$/;

export interface CollectedProject {
  /** The model's files by path, relative to the folder of `index.krs`. */
  files: Map<string, Buffer>;
  /** How many errors the model has. It is handed over all the same. */
  errors: number;
}

/** A file the model uses cannot be handed over. `problems` has one line for each. */
export class CollectError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join("\n"));
  }
}

/**
 * The folder of `index.krs` as the model may use it: nothing outside it, and
 * nothing through a symbolic link, which may lead to a file that was never meant
 * to leave. It keeps every file that is read, and why any other could not be:
 * the resolver itself goes on without a file it cannot read.
 */
class ProjectFolder implements FileSystemProvider {
  readonly files = new Map<string, Buffer>();
  readonly problems = new Map<string, string>();

  constructor(private readonly root: string) {}

  async readFile(path: string): Promise<string> {
    const name = posix.normalize(path);
    const kept = this.files.get(name);
    if (kept) return kept.toString("utf8");
    await this.refuseUnlessInside(name, "file");
    if (!KEPT.test(name)) this.refuse(name, "is not a .krs, .krs.style, .md or .svg file");
    const bytes = await readFile(this.onDisk(name)).catch((error: NodeJS.ErrnoException) =>
      this.refuse(name, `cannot be read (${error.code})`),
    );
    this.files.set(name, bytes);
    return bytes.toString("utf8");
  }

  async readDir(path: string): Promise<DirEntry[]> {
    const name = posix.normalize(path);
    await this.refuseUnlessInside(name, "directory");
    const entries = await readdir(this.onDisk(name), { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => this.refuse(name, `cannot be read (${error.code})`),
    );
    // A symbolic link counts as a file, so that the model that imports the folder
    // is refused by its name instead of losing a part without a word.
    return entries.map((entry) => ({
      name: entry.name,
      kind: entry.isDirectory() ? "directory" : "file",
    }));
  }

  async exists(path: string): Promise<boolean> {
    return (await lstat(this.onDisk(posix.normalize(path))).catch(() => null)) !== null;
  }

  async writeFile(): Promise<void> {
    throw new Error("writeFile not supported");
  }
  async delete(): Promise<void> {
    throw new Error("delete not supported");
  }
  async mkdir(): Promise<void> {
    throw new Error("mkdir not supported");
  }

  private onDisk(name: string): string {
    return resolve(this.root, name);
  }

  private refuse(name: string, reason: string): never {
    this.problems.set(name, `${name} ${reason}`);
    throw new Error(`${name} ${reason}`);
  }

  private async refuseUnlessInside(name: string, kind: "file" | "directory"): Promise<void> {
    if (!isSafeRelativePath(name)) this.refuse(name, `is outside the folder of ${ENTRY}`);
    const parts = name.split("/");
    for (let length = 1; length <= parts.length; length++) {
      const part = parts.slice(0, length).join("/");
      const found = await lstat(this.onDisk(part)).catch(() => null);
      if (!found) this.refuse(name, "does not exist");
      if (found.isSymbolicLink()) {
        this.refuse(name, part === name ? "is a symbolic link" : `is behind the link ${part}`);
      }
      if (part === name && !(kind === "file" ? found.isFile() : found.isDirectory())) {
        this.refuse(name, `is not a ${kind}`);
      }
    }
  }
}

/**
 * The files of the model at `entryPath`: `index.krs`, every `.krs`, sheet and
 * picture that it reaches, and every document that one of those models links to.
 * Nothing else of the folder is read. Throws `CollectError` when one of them
 * cannot be handed over, because a model that lost a part looks like a whole one.
 */
export async function collectProject(entryPath: string): Promise<CollectedProject> {
  const entry = resolve(entryPath);
  if (basename(entry) !== ENTRY) {
    throw new CollectError([`${entryPath.split(sep).join("/")} is not named ${ENTRY}`]);
  }
  const folder = new ProjectFolder(dirname(entry));
  const { diagnostics, styleSheets } = await new ImportResolver(folder).resolve(ENTRY);
  // The resolver does not ask for a picture at an absolute path: it draws a box.
  for (const { code, params } of styleSheets.flatMap((sheet) => validateStyleValues(sheet))) {
    if (code === "style-shape-file-unusable" && params.reason === "absolute-path") {
      folder.problems.set(params.source, `${params.source} is outside the folder of ${ENTRY}`);
    }
  }
  for (const [path, bytes] of [...folder.files]) {
    if (!path.endsWith(".krs")) continue;
    for (const { document } of documentLinksOf(Parser.parse(bytes.toString("utf8"), path).value)) {
      // Kept in `problems`; the other documents are still looked for.
      await folder.readFile(document.path).catch(() => undefined);
    }
  }
  if (folder.problems.size > 0) throw new CollectError([...folder.problems.values()].sort());
  return {
    files: new Map([...folder.files].sort(([a], [b]) => (a < b ? -1 : 1))),
    errors: diagnostics.filter(({ severity }) => severity === "error").length,
  };
}
