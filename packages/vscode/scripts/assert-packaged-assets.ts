/**
 * Fail the vscode build when an asset the extension loads is not where the
 * `.vsix` will carry it (TPL-1024).
 *
 *   tsx scripts/assert-packaged-assets.ts   (run by `postbuild`)
 *
 * Walks `PACKAGED_ASSETS`, the list every runtime lookup resolves from, so a
 * new asset is checked as soon as the extension can load it. The extension
 * falls back to the dev tree for some assets, so a build that forgot to copy
 * one still works under F5 and only breaks once installed.
 */
import { readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PACKAGED_ASSET_NAMES, PACKAGED_ASSETS } from "../src/packaged-assets.ts";

/** One line per asset missing, empty or of the wrong kind under `extensionRoot`. */
export function missingPackagedAssets(extensionRoot: string): string[] {
  const problems: string[] = [];
  for (const asset of PACKAGED_ASSET_NAMES) {
    const spec = PACKAGED_ASSETS[asset];
    const where = join(extensionRoot, ...spec.path);
    const problem = (what: string) =>
      problems.push(`${asset}: ${where} ${what}. It is put there by ${spec.builtBy}.`);
    let stats;
    try {
      stats = statSync(where);
    } catch {
      problem("is missing");
      continue;
    }
    if (spec.kind === "dir") {
      if (!stats.isDirectory()) problem("is not a directory");
      else if (readdirSync(where).length === 0) problem("is empty");
    } else if (!stats.isFile()) {
      problem("is not a file");
    } else if (stats.size === 0) {
      problem("is empty");
    }
  }
  return problems;
}

// Only run when invoked directly (not when imported by tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = missingPackagedAssets(resolve(import.meta.dirname, ".."));
  if (problems.length > 0) {
    process.stderr.write(
      `[vscode build] The installed .vsix would miss files the extension loads:\n${problems.join("\n")}\n`,
    );
    process.exit(1);
  }
}
