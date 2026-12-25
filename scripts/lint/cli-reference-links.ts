/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
import { existsSync, readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import {
  bundledContent,
  fenceScanner,
  REPOSITORY_BLOB_URL,
} from "../../packages/cli/scripts/stage-reference.ts";
import { REFERENCE_TOPICS } from "../../packages/cli/src/reference-topics.ts";

// Checks the docs `karasu reference` prints (#3015) before a build makes them:
// every source exists, and every link still leads somewhere once the docs are
// read outside this repository (#3103, TPL-3103).
//
// There is no committed copy to compare: the CLI build writes `dist/reference/`
// from `docs/`. What can still break is a docs change alone. Renaming a source
// fails the next build, and renaming a linked file leaves a dead GitHub link.
// Such a PR skips `ci.yml` (`paths-ignore: docs/**`), so this also runs in
// `reference-docs-check.yml`.
//
// WHAT IT DOES NOT SEE: anchors. `docs-site`'s `check-links` reads those on the
// sources.

export interface Problem {
  kind: "missing-source" | "dangling-link";
  /** The doc under `docs/`. */
  source: string;
  /** The link target as the printed doc has it. */
  target?: string;
}

/** An inline link, or the definition a reference-style link points at (not a `[^1]:` footnote). */
const LINK = /(?:\]\(|^ {0,3}\[(?!\^)[^\]]+\]:\s*)([^)\s]+)/g;

/** Every topic whose source is gone, and every rewritten link that leads nowhere. */
export function check(repoRoot: string): Problem[] {
  const names = new Set(REFERENCE_TOPICS.map((t) => `${t.topic}.md`));
  const problems: Problem[] = [];
  for (const { source } of REFERENCE_TOPICS) {
    const path = resolve(repoRoot, source);
    if (!existsSync(path)) {
      problems.push({ kind: "missing-source", source });
      continue;
    }
    const inFence = fenceScanner();
    for (const line of bundledContent(source, readFileSync(path, "utf8")).split("\n")) {
      if (inFence(line)) continue;
      for (const [, target] of line.matchAll(LINK)) {
        const file = target.split("#")[0];
        const resolves =
          file === "" ||
          (file.startsWith(REPOSITORY_BLOB_URL)
            ? existsSync(resolve(repoRoot, file.slice(REPOSITORY_BLOB_URL.length)))
            : /^[a-z][a-z0-9+.-]*:/i.test(file) || names.has(posix.normalize(file)));
        if (!resolves) problems.push({ kind: "dangling-link", source, target });
      }
    }
  }
  return problems;
}

function main(): void {
  const problems = check(process.cwd());
  if (problems.length === 0) {
    console.log(`cli-reference-links: ok (${REFERENCE_TOPICS.length} topics)`);
    return;
  }
  console.error(`cli-reference-links: ${problems.length} problem(s):`);
  for (const p of problems) {
    console.error(
      p.kind === "missing-source"
        ? `✗ ${p.source}: gone. Update its topic in packages/cli/src/reference-topics.ts.`
        : `✗ ${p.source}: \`karasu reference\` would print a link to ${p.target}, which leads nowhere there. Either the file is gone, or the link is reference-style and the build rewrites only inline ones.`,
    );
  }
  process.exit(1);
}

const invokedDirectly =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  /cli-reference-links\.ts$/.test(process.argv[1]);

if (invokedDirectly) {
  main();
}
