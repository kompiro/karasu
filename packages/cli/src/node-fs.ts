import { readFile, writeFile, readdir, realpath, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, relative, sep } from "node:path";
import type { FileSystemProvider, DirEntry, DocumentStatus } from "@karasu-tools/core";

/**
 * A {@link FileSystemProvider} backed by Node's `fs/promises`, for CLI commands
 * that compile a `.krs` project from disk. Mutation methods (`delete` / `mkdir`)
 * are unsupported — the read-only commands never call them.
 */
export class NodeFileSystemProvider implements FileSystemProvider {
  /**
   * `withoutDocuments` is an entry whose documents are not looked for: text from stdin
   * can be of another time or place than the files around it.
   */
  constructor(private readonly withoutDocuments?: string) {}

  async readFile(path: string): Promise<string> {
    return readFile(path, "utf-8");
  }
  async writeFile(path: string, content: string): Promise<void> {
    await writeFile(path, content, "utf-8");
  }
  async readDir(path: string): Promise<DirEntry[]> {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.map((e) => ({
      name: e.name,
      kind: e.isDirectory() ? ("directory" as const) : ("file" as const),
    }));
  }
  async exists(path: string): Promise<boolean> {
    try {
      await stat(path);
      return true;
    } catch {
      return false;
    }
  }
  /**
   * The project is the working directory, or the folder of the entry when that is
   * outside it. Both paths are compared after symlinks (TPL-168).
   */
  async documentStatus(path: string, entryPath: string): Promise<DocumentStatus | undefined> {
    if (entryPath === this.withoutDocuments) return undefined;
    let real: string;
    try {
      real = await realpath(path);
    } catch {
      return isInside(projectRoot(process.cwd(), entryPath), path) ? "missing" : "outside";
    }
    const root = projectRoot(await realpath(process.cwd()), await realpath(entryPath));
    if (!isInside(root, real)) return "outside";
    return extname(real) === ".md" && (await stat(real)).isFile() ? "found" : "missing";
  }
  async delete(): Promise<void> {
    throw new Error("delete not supported");
  }
  async mkdir(): Promise<void> {
    throw new Error("mkdir not supported");
  }
}

function projectRoot(cwd: string, entry: string): string {
  return isInside(cwd, entry) ? cwd : dirname(entry);
}

function isInside(root: string, path: string): boolean {
  const rest = relative(root, path);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}
