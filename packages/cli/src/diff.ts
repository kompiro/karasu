import { randomBytes } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  buildAllViewsSvgDiffProject,
  compileDeployDiff,
  compileOrgDiff,
  compileSystemDiff,
} from "@karasu-tools/core";
import type { DiagramType } from "@karasu-tools/core";
import { diagLocFormatter, relatedLines, resolveKrsFileOrExit } from "./compile-system-view.js";
import { diagnosticParts } from "./i18n.js";
import { NodeFileSystemProvider } from "./node-fs.js";
import { writeOutput } from "./output.js";
import { reportWarnings } from "./report-diagnostics.js";

interface DiffOptions {
  output?: string;
  /** When omitted, emits a bundled all-views SVG. */
  view?: DiagramType;
}

const STDIN_TOKEN = "-";

/**
 * Compile two `.krs` entry points and emit an SVG annotated with diff
 * state attributes. Either positional argument may be `-`, in which case
 * stdin is read and written to a tempfile directly in the other side's
 * directory so relative imports resolve consistently.
 *
 * Supports `--view system | deploy | org` for single-view output. When
 * `--view` is omitted, emits a bundled SVG that contains all applicable
 * views with CSS-only tab navigation (mirrors `karasu render` behavior).
 */
export async function diff(
  beforeArg: string,
  afterArg: string,
  options: DiffOptions,
): Promise<void> {
  if (beforeArg === STDIN_TOKEN && afterArg === STDIN_TOKEN) {
    process.stderr.write(`Error: cannot use - for both sides of the diff\n`);
    process.exit(1);
  }

  let stdinTempFile: string | null = null;
  let ok: boolean;
  try {
    let beforeAbs: string;
    let afterAbs: string;
    // How the output names each entry: its resolved file (a directory's
    // index.krs), or `-` for stdin.
    let beforeDisplayPath: string;
    let afterDisplayPath: string;
    // The stdin side is written next to the *other* side's file, so the most
    // common `git diff` use case (compare a working-tree file to a committed
    // revision) keeps working: a relative import in the stdin content resolves
    // against the same directory as the file argument. A subdirectory would
    // shift every `./` import one level down (#3122).
    //
    // A file side goes through the same entry resolver as `render` (#3106): a
    // directory reads as its index.krs, and a path that is not there is
    // reported per side. Resolved before stdin is materialized, so an early
    // exit leaves no tempfile behind.
    if (beforeArg === STDIN_TOKEN) {
      const after = await resolveKrsFileOrExit(afterArg, "after file not found");
      if (after === undefined) return;
      afterAbs = after.absolutePath;
      afterDisplayPath = after.displayPath;
      stdinTempFile = await materializeStdin(dirname(afterAbs), "before");
      beforeAbs = stdinTempFile;
      beforeDisplayPath = STDIN_TOKEN;
    } else if (afterArg === STDIN_TOKEN) {
      const before = await resolveKrsFileOrExit(beforeArg, "before file not found");
      if (before === undefined) return;
      beforeAbs = before.absolutePath;
      beforeDisplayPath = before.displayPath;
      stdinTempFile = await materializeStdin(dirname(beforeAbs), "after");
      afterAbs = stdinTempFile;
      afterDisplayPath = STDIN_TOKEN;
    } else {
      const before = await resolveKrsFileOrExit(beforeArg, "before file not found");
      if (before === undefined) return;
      const after = await resolveKrsFileOrExit(afterArg, "after file not found");
      if (after === undefined) return;
      beforeAbs = before.absolutePath;
      beforeDisplayPath = before.displayPath;
      afterAbs = after.absolutePath;
      afterDisplayPath = after.displayPath;
    }
    ok = await compileAndWrite(beforeAbs, afterAbs, beforeDisplayPath, afterDisplayPath, options);
  } finally {
    if (stdinTempFile) {
      await rm(stdinTempFile, { force: true });
    }
  }
  // Exit only once the tempfile is gone: `process.exit` ends the process
  // without running a pending `finally`, which would leave the hidden file
  // in the user's directory.
  if (!ok) {
    process.exit(1);
  }
}

/** Compile, report, and write the diff SVG. Returns false when the diff failed. */
async function compileAndWrite(
  beforeAbs: string,
  afterAbs: string,
  beforeDisplayPath: string,
  afterDisplayPath: string,
  options: DiffOptions,
): Promise<boolean> {
  const fs = new NodeFileSystemProvider();
  for (const [label, p] of [
    ["before", beforeAbs],
    ["after", afterAbs],
  ] as const) {
    if (!(await fs.exists(p))) {
      process.stderr.write(`Error: ${label} file not found: ${p}\n`);
      return false;
    }
  }

  const result = await compileFor(options.view, beforeAbs, afterAbs, fs);
  const errors = result.diagnostics.filter((d) => d.severity === "error");
  const diagWarnings = result.diagnostics.filter((d) => d.severity === "warning");

  // Core positions are 1-based already; print them as they are (#2715).
  for (const d of errors) {
    const loc = d.loc ? `${d.loc.start.line}:${d.loc.start.column}` : "";
    const { tag, message } = diagnosticParts("Error", d);
    process.stderr.write(`${tag}: ${loc} ${message}\n`);
  }
  // The other place a diagnostic points at is usually in another file, so its
  // line names one. Either entry can be that file.
  const beforeLocOf = diagLocFormatter(beforeAbs, beforeDisplayPath);
  const afterLocOf = diagLocFormatter(afterAbs, afterDisplayPath);
  for (const d of diagWarnings) {
    const loc = d.loc ? `${d.loc.start.line}:${d.loc.start.column}` : "";
    const { tag, message, related } = diagnosticParts("Warning", d);
    process.stderr.write(
      `${tag}: ${loc} ${message}\n` +
        relatedLines(related, (r) => (r.loc.file === beforeAbs ? beforeLocOf(r) : afterLocOf(r))),
    );
  }
  // Warnings are the after model's, once per diff (#2879), so they can name
  // their file the way `render` does: the after entry by its resolved path
  // (a directory's index.krs, `-` for stdin), any file it imports by its own
  // path.
  reportWarnings(afterAbs, result.warnings, afterDisplayPath);

  if (errors.length > 0) {
    return false;
  }

  await writeOutput(result.svg, options.output);
  return true;
}

interface DiffCompileResult {
  svg: string;
  diagnostics: import("@karasu-tools/core").Diagnostic[];
  warnings: import("@karasu-tools/core").Warning[];
}

async function compileFor(
  view: DiagramType | undefined,
  beforeEntryPath: string,
  afterEntryPath: string,
  fs: import("@karasu-tools/core").FileSystemProvider,
): Promise<DiffCompileResult> {
  const opts = { beforeEntryPath, afterEntryPath, fs } as const;
  switch (view) {
    case "system":
      return compileSystemDiff(opts);
    case "deploy":
      return compileDeployDiff(opts);
    case "org":
      return compileOrgDiff(opts);
    case undefined: {
      const result = await buildAllViewsSvgDiffProject(opts);
      return { svg: result.svg, diagnostics: result.diagnostics, warnings: result.warnings };
    }
  }
}

/**
 * Write stdin to a hidden file in `dir`. The random part keeps parallel runs
 * apart, and the exclusive flag refuses to overwrite a file already there.
 */
async function materializeStdin(dir: string, side: "before" | "after"): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const target = join(dir, `.karasu-diff-${randomBytes(6).toString("hex")}-${side}.krs`);
  await writeFile(target, Buffer.concat(chunks), { flag: "wx" });
  return target;
}
