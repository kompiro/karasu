import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { findReferenceTopic, REFERENCE_TOPICS } from "./reference-topics.js";

/**
 * `karasu reference [topic]` (#3015): print the docs that match this CLI.
 * `scripts/stage-reference.ts` writes them into `dist/reference/` from the
 * commit the bundle is built from, so they cannot be older or newer than it.
 */

/** Beside the bundle (`dist/index.js`), or in `dist/` when run from `src/`. */
function referenceDirs(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  return [join(here, "reference"), resolve(here, "../dist/reference")];
}

/** The built file of a topic. A `dist/` older than the topic has the directory but not the file. */
function findReferenceFile(topic: string, dirs: string[]): string {
  const candidates = dirs.map((dir) => join(dir, `${topic}.md`));
  const found = candidates.find((file) => existsSync(file));
  if (found === undefined) {
    throw new Error(
      `the '${topic}' reference is missing from this karasu install (looked in ${candidates.join(", ")}). ` +
        "Reinstall karasu; in the karasu repository, run `pnpm --filter ./packages/cli run build`.",
    );
  }
  return found;
}

/** One line per topic: its name and what it covers. */
export function referenceList(): string {
  const width = Math.max(...REFERENCE_TOPICS.map((t) => t.topic.length));
  return REFERENCE_TOPICS.map((t) => `${t.topic.padEnd(width)}  ${t.summary}\n`).join("");
}

/** The Markdown of one topic, exactly as built. */
export function referenceText(name: string, dirs: string[] = referenceDirs()): string {
  const topic = findReferenceTopic(name);
  if (topic === undefined) {
    throw new Error(
      `unknown topic '${name}'. Available: ${REFERENCE_TOPICS.map((t) => t.topic).join(", ")}`,
    );
  }
  return readFileSync(findReferenceFile(topic.topic, dirs), "utf8");
}

/**
 * Print the topic, or the list without one. The docs are longer than a pipe
 * buffer, so a reader that stops early (`| head`) is normal: end quietly.
 */
export function reference(name: string | undefined): void {
  const text = name === undefined ? referenceList() : referenceText(name);
  process.stdout.once("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") process.exit(0);
    throw err;
  });
  process.stdout.write(text);
}
