import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { embedProject } from "@karasu-tools/app/embedded-project";
import { parseZipForImport } from "@karasu-tools/app/import-project-zip";
import { zipSync } from "fflate";
import { collectProject, type CollectedProject } from "./collect.ts";

const PAGE_FILE = "architecture.html";

/** The repository's name as a folder and a file can have it: `owner/my repo` is `my-repo`. */
export function projectName(repository: string): string {
  const last = repository.replace(/\/+$/, "").split("/").at(-1) ?? "";
  const name = last
    .replace(/\.git$/, "")
    .replace(/[^\p{L}\p{N}._-]+/gu, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  if (name === "") throw new Error(`"${repository}" has no name to call the files by`);
  return name;
}

/**
 * The project as the app's ZIP import takes it. Everything is in one folder,
 * which the import takes off again, so a document's relative path stays right.
 */
export function projectZip(name: string, files: CollectedProject["files"]): Uint8Array {
  return zipSync(Object.fromEntries([...files].map(([path, bytes]) => [`${name}/${path}`, bytes])));
}

interface HandoverOptions {
  entry: string;
  /** The repository, as the user names it. */
  repository: string;
  outDir: string;
  /** The built viewer (`assets/view.html` of the skill). */
  viewer: string;
}

/** Writes the page to look at and the ZIP to keep. Writes neither when the model uses a file that cannot go with it. */
export async function handover({ entry, repository, outDir, viewer }: HandoverOptions) {
  const name = projectName(repository);
  const { files, errors } = await collectProject(entry);
  const zip = projectZip(name, files);
  // Throws when the project is larger than the app imports: the ZIP would be of no use.
  parseZipForImport(zip);
  const page = embedProject(await readFile(viewer, "utf8"), {
    name,
    files: Object.fromEntries([...files].map(([path, bytes]) => [path, bytes.toString("utf8")])),
  });
  await mkdir(outDir, { recursive: true });
  const written = [join(outDir, PAGE_FILE), join(outDir, `${name}-karasu.zip`)] as const;
  await writeFile(written[0], page);
  await writeFile(written[1], zip);
  return { written, paths: [...files.keys()], errors };
}
