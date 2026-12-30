import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Parser, applyKrs, openAtEnd, unpairedBracket } from "@karasu-tools/core";
import { newErrors } from "./new-errors.js";
import { fileArgumentOrExit } from "./path-arg.js";
import { reportDiagnostics } from "./report-diagnostics.js";
import { readStdin } from "./stdin.js";

/**
 * Apply stdin .krs content to an existing .krs file.
 *
 * A `system` the file has is merged with the one of stdin; any other block takes
 * the place of the one with its kind and id, or goes to the end of the file.
 * `applyKrs` holds the rules. A file that does not exist, or is empty, gets
 * stdin as it is.
 *
 * All of stdin ends up in the file, or the command says what does not and exits
 * with 1. The exception is a comment that is neither right above or inside something
 * added as a whole, nor inside something that replaces a part of the file: it can be
 * left out without a word.
 *
 * - Nothing is written when a bracket, a comment or a string of the file or of
 *   stdin is not closed, when stdin has a parse error, or when the result has an
 *   error the file did not have.
 * - A block with no one place in the file, or that stdin already had, is left
 *   out; the others are written.
 */
export async function apply(targetFile: string): Promise<void> {
  // Check the target before reading stdin, so a directory is reported as such
  // even when stdin is empty.
  const kind = fileArgumentOrExit(targetFile, ".krs file");
  if (kind === undefined) return;
  const incoming = await readStdin();

  if (!incoming.trim()) {
    process.stderr.write("Error: stdin is empty — pipe translated .krs content to apply\n");
    process.exit(1);
    return; // unreachable in production; allows process.exit to be mocked in tests
  }

  const targetPath = resolve(targetFile);
  const existing = kind === "file" ? readFileSync(targetPath, "utf-8") : "";

  for (const [name, text] of [
    [targetFile, existing],
    ["stdin", incoming],
  ]) {
    const open = openAtEnd(text);
    const unpaired = unpairedBracket(text);
    if (open || unpaired) {
      const problem = open
        ? `the comment or string at line ${open.loc.line} is not closed`
        : `"${unpaired!.value}" at line ${unpaired!.loc.line} has no partner`;
      process.stderr.write(`Error: ${name}: ${problem}. Nothing was applied\n`);
      process.exit(1);
      return; // unreachable in production; allows process.exit to be mocked in tests
    }
  }

  // What the parser refuses is not in the model, so it would be lost.
  const errors = Parser.parse(incoming).diagnostics.filter((d) => d.severity === "error");
  if (errors.length > 0) {
    reportDiagnostics("stdin", errors, []);
    process.stderr.write("Error: stdin has errors. Nothing was applied\n");
    process.exit(1);
    return; // unreachable in production; allows process.exit to be mocked in tests
  }

  const { source, refused } = applyKrs(existing, incoming);

  const introduced = await newErrors(targetPath, existing, source);
  if (introduced.length > 0) {
    reportDiagnostics(targetFile, introduced, []);
    process.stderr.write(
      `Error: ${targetFile} would get these errors, at the lines it would have then. Nothing was applied\n`,
    );
    process.exit(1);
    return; // unreachable in production; allows process.exit to be mocked in tests
  }

  if (source !== existing) writeFileSync(targetPath, source, "utf-8");
  for (const { block, line, reason } of refused) {
    process.stderr.write(`Warning: stdin:${line}: did not apply ${block}: ${reason}\n`);
  }
  if (refused.length > 0) process.exit(1);
}
