import { realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  compileProject,
  ImportResolver,
  type Diagnostic,
  type KrsFile,
  type SystemCompileResult,
} from "@karasu-tools/core";
import { diagnosticParts } from "./i18n.js";
import { NodeFileSystemProvider } from "./node-fs.js";
import { pathKindOrExit } from "./path-arg.js";

/**
 * A formatter for diagnostic source locations in CLI stderr output, for one
 * report against the entry `filePath`: `<file>:<line>:<column>` when the
 * diagnostic carries a `loc`, otherwise just `filePath`. Shared by every command
 * that prints `Diagnostic[]` to stderr (matrix / coverage / subtree via
 * {@link compileSystemViewOrExit}, and render directly).
 *
 * `<file>` is the document the position indexes into (#2715). A project spans
 * files, and a diagnostic from an imported file, or one decided on the merged
 * model, anchors on whichever file declared the construct. So:
 *
 * - no `loc.file`, or a `loc.file` that is the entry: the entry, spelled the
 *   way the user typed it (`./index.krs` stays `./index.krs`)
 * - any other file: its path relative to the working directory
 *
 * "Is the entry" is decided on canonical paths, not on the strings: `loc.file`
 * is absolute while the user's spelling may be relative or reach the file
 * through a symlink, and a raw comparison would prefix the entry's own
 * diagnostics with a second spelling of the same file.
 *
 * Core positions are already 1-based (`packages/lsp/src/lsp-position.ts`), so
 * they print as they are. Adding 1 here once made a 4-line file report line 5.
 *
 * The entry's canonical path is resolved once per formatter, and each other
 * file's once, rather than twice per diagnostic. Create one per printed list;
 * the cache lives only as long as that report, so a later run never reads a
 * stale answer.
 *
 * The parameter is structural rather than a `Diagnostic`, because a `Warning`
 * carries the same optional `loc` and the CLI prints both through one rule
 * (#2802): the spec's per-surface location table names the surface, not the
 * channel the position arrived on.
 *
 * `entryLabel` replaces the entry's spelling in the output when the entry is a
 * file the user never named: `karasu diff` reads a `-` side from stdin into a
 * temporary file, and printing that path would name a file that is deleted
 * before the user reads the line (#2879).
 */
export function diagLocFormatter(
  filePath: string,
  entryLabel: string = filePath,
): (d: { loc?: Diagnostic["loc"] }) => string {
  const locate = diagLocator(filePath, entryLabel);
  return (d) => joinLocation(locate(d));
}

/** `<file>:<line>:<column>`, or the file alone for a finding without a position. */
export function joinLocation({ file, line, column }: DiagLocation): string {
  return line === undefined ? file : `${file}:${line}:${column}`;
}

/**
 * The lines under a diagnostic's own, one for each other place it points at
 * (#3762). `locOf` spells a place the way the command spells the diagnostic's own.
 */
export function relatedLines<T extends { message: string }>(
  related: readonly T[],
  locOf: (r: T) => string,
): string {
  return related.map((r) => `  ${locOf(r)}: ${r.message}\n`).join("");
}

/** Where {@link diagLocFormatter} points, as fields (`karasu check --format json`). */
export interface DiagLocation {
  file: string;
  line?: number;
  column?: number;
}

/** {@link diagLocFormatter}'s rule, before it is joined into one string. */
export function diagLocator(
  filePath: string,
  entryLabel: string = filePath,
): (d: { loc?: Diagnostic["loc"] }) => DiagLocation {
  const canonical = new Map<string, string>();
  const canonicalOf = (path: string): string => {
    let hit = canonical.get(path);
    if (hit === undefined) {
      hit = canonicalPath(path);
      canonical.set(path, hit);
    }
    return hit;
  };
  return (d) => {
    if (!d.loc) return { file: entryLabel };
    const file =
      d.loc.file === undefined || canonicalOf(d.loc.file) === canonicalOf(filePath)
        ? entryLabel
        : relative(process.cwd(), d.loc.file);
    return { file, line: d.loc.start.line, column: d.loc.start.column };
  };
}

/**
 * One spelling per file, so `./index.krs`, its absolute form and a symlink to it
 * compare equal. Synchronous because {@link diagLocFormatter} returns strings its
 * callers hand straight to `process.stderr.write`. Falls back to lexical
 * resolution when the path cannot be stat'ed (it was deleted mid-run, say),
 * which still folds the relative and absolute spellings together.
 */
function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * The entry file a command compiles, resolved from the path the user typed.
 *
 * `displayPath` is the spelling diagnostics print for the entry. It is the
 * argument itself when that names a file, and `<dir>/index.krs` when it names
 * a directory (#2942): a location must name a file the reader can open, and
 * `dir:3:5` names none.
 */
export interface ResolvedKrsEntry {
  absolutePath: string;
  displayPath: string;
  fs: NodeFileSystemProvider;
}

/**
 * Resolve `filePath` to the entry `.krs` file, exiting with a message that
 * says why when there is none. A directory resolves to its `index.krs`, the
 * entry `serve` and the app already open (#2942); a directory without one is
 * reported as such rather than as a missing file. Returns `undefined` (after
 * writing stderr and calling `process.exit(1)`) so callers can `return`
 * immediately — mirroring real process termination even when `process.exit`
 * is mocked (e.g. in tests).
 *
 * `notFound` is the wording for a path that is not there; `diff` names the
 * side (`before file not found`).
 *
 * Shared first step of render / check / matrix / coverage / subtree /
 * team-dependencies / diff — split out from {@link compileSystemViewOrExit}
 * because matrix and coverage run their own `--format`/`--infra`/
 * `--threshold` validation *between* the exists check and the compile
 * step, and that relative ordering must stay byte-identical.
 */
export async function resolveKrsFileOrExit(
  filePath: string,
  notFound = "File not found",
): Promise<ResolvedKrsEntry | undefined> {
  const fs = new NodeFileSystemProvider();
  const kind = pathKindOrExit(filePath);
  if (kind === undefined) return undefined;

  if (kind === "missing") {
    process.stderr.write(`Error: ${notFound}: ${filePath}\n`);
    process.exit(1);
    return undefined;
  }

  if (kind === "file") {
    return { absolutePath: resolve(filePath), displayPath: filePath, fs };
  }

  const displayPath = join(filePath, "index.krs");
  const entryKind = pathKindOrExit(displayPath);
  if (entryKind === undefined) return undefined;
  if (entryKind !== "file") {
    process.stderr.write(`Error: ${filePath} has no index.krs; pass the entry .krs file\n`);
    process.exit(1);
    return undefined;
  }
  return { absolutePath: resolve(displayPath), displayPath, fs };
}

/**
 * Compile `absolutePath` as a system view or exit(1): guards that the
 * project is actually a system view (`Error: <commandName> requires a
 * system view`), then prints every error-severity diagnostic
 * (`Error: <loc>: <message>`) and exits if there were any. Returns
 * `undefined` in either exit case so callers can `return` immediately —
 * see {@link resolveKrsFileOrExit} for why. Second half of the shared
 * "compile system view or exit" prologue used by matrix / coverage /
 * subtree.
 */
export async function compileSystemViewOrExit(
  fs: NodeFileSystemProvider,
  absolutePath: string,
  filePath: string,
  commandName: string,
): Promise<SystemCompileResult | undefined> {
  const result = await compileProject(absolutePath, fs, { diagramType: "system" });
  if (result.diagramType !== "system") {
    process.stderr.write(`Error: ${commandName} requires a system view\n`);
    process.exit(1);
    return undefined;
  }

  if (!reportErrorsOrExit(result.diagnostics, filePath)) return undefined;

  return result;
}

/**
 * Print every error-severity diagnostic and exit(1), or report that there were
 * none. Returns `false` in the exit case so callers can `return undefined`
 * immediately — see {@link resolveKrsFileOrExit} for why they must.
 *
 * Shared because the CLI's error line is a contract with whoever reads its
 * stderr: two spellings of the same block drift the moment one of them gains a
 * prefix or a count, and the two commands then disagree about what an error
 * looks like.
 */
function reportErrorsOrExit(diagnostics: readonly Diagnostic[], filePath: string): boolean {
  const errors = diagnostics.filter((d) => d.severity === "error");
  const locOf = diagLocFormatter(filePath);
  for (const d of errors) {
    const { tag, message, related } = diagnosticParts("Error", d);
    process.stderr.write(`${tag}: ${locOf(d)}: ${message}\n${relatedLines(related, locOf)}`);
  }
  if (errors.length > 0) {
    process.exit(1);
    return false;
  }
  return true;
}

/**
 * Resolve `absolutePath` and all its imports into one merged {@link KrsFile},
 * or exit(1) after printing every error-severity diagnostic — the same report
 * {@link compileSystemViewOrExit} prints, for commands that read the model
 * rather than a rendered view.
 *
 * `team-dependencies` needs the systems **and** the `organization` blocks, and
 * no single compile result carries both: `SystemCompileResult` drops the org
 * blocks and `OrgCompileResult` drops the systems. Compiling twice would also
 * render two SVGs this command throws away. Going through the resolver instead
 * hands the derivation the merged file its path keys are built against — the
 * form `buildOwnerIndex` and `collectDeclaredNodePaths` already take — with no
 * view-shaped detour in between.
 *
 * Returns `undefined` in the exit case so callers can `return` immediately,
 * for the reason {@link resolveKrsFileOrExit} spells out.
 */
export async function resolveProjectOrExit(
  fs: NodeFileSystemProvider,
  absolutePath: string,
  filePath: string,
): Promise<KrsFile | undefined> {
  const resolved = await new ImportResolver(fs).resolve(absolutePath);
  if (!reportErrorsOrExit(resolved.diagnostics, filePath)) return undefined;
  return resolved.krsFile;
}
