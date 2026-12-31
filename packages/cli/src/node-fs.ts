import {
  access,
  constants,
  readFile,
  readlink,
  writeFile,
  readdir,
  realpath,
  stat,
} from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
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
   * outside it. Both paths are compared after symlinks (TPL-168). A file system that
   * refuses to say (no permission, a failed disk) leaves the answer open.
   */
  async documentStatus(path: string, entryPath: string): Promise<DocumentStatus | undefined> {
    if (entryPath === this.withoutDocuments) return undefined;
    const root = projectRoot(await realpath(process.cwd()), await realpath(entryPath));
    try {
      const real = await realpathOfExisting(path);
      if (!isInside(root, real)) return "outside";
      if (extname(real) !== ".md") return "missing";
      // Of the path as written: `real` is a guess where it leads to nothing.
      if (!(await stat(path).catch(nullIfAbsent))?.isFile()) return "missing";
      await access(path, constants.R_OK);
      return "found";
    } catch {
      return undefined;
    }
  }
  async delete(): Promise<void> {
    throw new Error("delete not supported");
  }
  async mkdir(): Promise<void> {
    throw new Error("mkdir not supported");
  }
}

/** Nothing is at the path. `EINVAL` is `readlink` at a file that is no symlink. */
const ABSENT = new Set(["ENOENT", "ENOTDIR", "ELOOP", "ENAMETOOLONG", "EINVAL"]);

function nullIfAbsent(error: NodeJS.ErrnoException): null {
  if (ABSENT.has(error.code ?? "")) return null;
  throw error;
}

/** How many symlinks to nothing one path may follow in all: they can lead in a circle. */
const MAX_LINKS = 40;

/** `path` after symlinks, of which the part that exists is followed when the file does not. */
async function realpathOfExisting(path: string, budget = { links: MAX_LINKS }): Promise<string> {
  const resolved = await realpath(path).catch(nullIfAbsent);
  if (resolved !== null) return resolved;
  const parent = dirname(path);
  if (parent === path) return path;
  const real = join(await realpathOfExisting(parent, budget), basename(path));
  const target = budget.links-- > 0 ? await readlink(real).catch(nullIfAbsent) : null;
  if (target === null) return real;
  // Not normalized: a `..` is of where a symlink before it leads.
  return realpathOfExisting(isAbsolute(target) ? target : dirname(real) + sep + target, budget);
}

function projectRoot(cwd: string, entry: string): string {
  return isInside(cwd, entry) ? cwd : dirname(entry);
}

function isInside(root: string, path: string): boolean {
  const rest = relative(root, path);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}
