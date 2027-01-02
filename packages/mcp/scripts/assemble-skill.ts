/**
 * Builds a `SKILL.md` from its frame and the shared fragments (#4569). The
 * hosted skill (`gen-skill.ts`) and the sandbox skill (`packages/sandbox-skill`)
 * tell an agent the same things about what to read and how to write the `.krs`;
 * those parts live once, in `skill/fragments/`. What a skill alone says (how to
 * check, how to show) is in its frame.
 */
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

const FRAGMENTS_DIR = resolve(import.meta.dirname, "../skill/fragments");

/** A line of its own that stands for `fragments/<name>.md`. */
const INCLUDE = /^<!-- include: (\S+) -->\n/gm;

/** The fragments there are, by the name a frame includes them with. */
export function fragmentNames(): string[] {
  return readdirSync(FRAGMENTS_DIR)
    .map((file) => basename(file, ".md"))
    .sort();
}

/** The fragments that `frame` includes, in order. */
export function includedFragments(frame: string): string[] {
  return [...frame.matchAll(INCLUDE)].map(([, name]) => name);
}

/** The text of the frame at `framePath`, each include line replaced by its fragment. */
export function assembleSkill(framePath: string): string {
  const text = readFileSync(framePath, "utf8").replace(INCLUDE, (_, name: string) =>
    readFileSync(join(FRAGMENTS_DIR, `${name}.md`), "utf8"),
  );
  // An include that is not a whole line would reach the agent as a comment.
  if (/<!--\s*include/.test(text)) throw new Error(`${framePath} has an include that was not read`);
  return text;
}
