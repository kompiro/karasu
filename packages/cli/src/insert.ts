import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { applyKrsPatch } from "@karasu-tools/core";
import { fileArgumentOrExit } from "./path-arg.js";
import { readStdin } from "./stdin.js";

/**
 * Insert stdin .krs content as the last child of the node with `parentId`
 * in a .krs file, automatically indenting relative to the parent's closing `}`.
 * A parent without a block gets one.
 *
 * Exits with a non-zero code if:
 *   - the file does not exist, or is a directory
 *   - stdin is empty
 *   - the parent node ID is not found in the file, or in more than one diagram type
 *   - a bracket of the file has no partner, or the parent misses its `{`
 */
export async function insert(parentId: string, targetFile: string): Promise<void> {
  // Check the target before reading stdin, so a directory is reported as such
  // even when stdin is empty.
  const kind = fileArgumentOrExit(targetFile, ".krs file");
  if (kind === undefined) return;
  const content = await readStdin();

  if (!content.trim()) {
    process.stderr.write("Error: stdin is empty — pipe .krs content to insert\n");
    process.exit(1);
    return; // unreachable in production; allows process.exit to be mocked in tests
  }

  const targetPath = resolve(targetFile);

  if (kind === "missing") {
    process.stderr.write(`Error: file not found: ${targetFile}\n`);
    process.exit(1);
    return;
  }

  const source = readFileSync(targetPath, "utf-8");
  const result = applyKrsPatch(source, "insert-child", parentId, content.trim());

  if (!result.ok) {
    process.stderr.write(`Error: ${result.error}\n`);
    process.exit(1);
    return;
  }

  writeFileSync(targetPath, result.source, "utf-8");
}
