/**
 * The docs `karasu reference` prints (#3015): the one table the command, the
 * build that writes `dist/reference/`, and the link check all read.
 *
 * Keep this module free of imports: `scripts/lint/skill-cli-refs.ts` loads it
 * without a built workspace, as it does `deprecations.ts`.
 *
 * Topic names join the CLI's compatibility promise (`docs/release.md`
 * 「CLI の後方互換」). To rename one, keep the old name in `aliases`; the test in
 * `compat.test.ts` fails when a name in `agent-surface.json` stops resolving.
 */
export interface ReferenceTopic {
  /** The name on the command line, and the file name without `.md`. */
  topic: string;
  /** The doc it is built from, relative to the repository root. */
  source: string;
  /** One line for the topic list. */
  summary: string;
  /** Former names that still print this doc. */
  aliases?: readonly string[];
}

export const REFERENCE_TOPICS: readonly ReferenceTopic[] = [
  { topic: "syntax", source: "docs/spec/syntax.md", summary: "The .krs grammar" },
  {
    topic: "notation-cookbook",
    source: "docs/guide/notation-cookbook.md",
    summary: "Idiomatic .krs for common situations",
  },
  {
    topic: "tags-annotations",
    source: "docs/spec/tags-annotations.md",
    summary: "Tags and annotations, and when to use a boundary or a facet instead",
  },
  {
    topic: "diagnostics",
    source: "docs/spec/diagnostics.md",
    summary: "What each diagnostic (KRS...) means and how to fix it",
  },
  { topic: "style", source: "docs/spec/style.md", summary: "The .krs.style grammar" },
];

/** The topic a name stands for, by its current name or an alias. */
export function findReferenceTopic(
  name: string,
  topics: readonly ReferenceTopic[] = REFERENCE_TOPICS,
): ReferenceTopic | undefined {
  return topics.find((t) => t.topic === name || t.aliases?.includes(name));
}
