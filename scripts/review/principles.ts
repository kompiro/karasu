// The principles Claude decides review questions by (Issue #3896,
// docs/process/decisions.md). That page holds what each one says; this table
// holds what the scripts need: which ids exist, whether Claude decides by them or
// still asks, and which answers they allow. `principles.test.ts` holds the two to
// the same ids and stages.
//
// Dependency-free, like tier.ts: the workflow runs it with plain `node`.

/** `delegated`: Claude decides. `ask`: Claude asks with a recommendation, and agreement is counted. */
export type Stage = "delegated" | "ask";

/** What a finding that is not fixed gets: `→ #N`, with or without `: <reason>`, or `declined: <reason>`. */
export type Answer = "deferred" | "declined";

export interface Principle {
  stage: Stage;
  /** The answers a disposition may give under this id. None for one that asks. */
  answers: readonly Answer[];
}

export const PRINCIPLES: ReadonlyMap<string, Principle> = new Map<string, Principle>([
  // P1a to P1c get an Issue only when the problem matters in ordinary use, and are
  // declined otherwise (Issue #4094). The script cannot tell which from a row, so
  // the section shows kompiro the reason instead.
  ["P1a", { stage: "delegated", answers: ["deferred", "declined"] }],
  ["P1b", { stage: "delegated", answers: ["deferred", "declined"] }],
  ["P1c", { stage: "delegated", answers: ["deferred", "declined"] }],
  ["P1d", { stage: "delegated", answers: ["deferred"] }],
  ["P1e", { stage: "delegated", answers: ["deferred"] }],
  ["P1f", { stage: "delegated", answers: ["declined"] }],
  ["P1g", { stage: "ask", answers: [] }],
  ["P2", { stage: "ask", answers: [] }],
]);

// No leading `\s*`: on a long run of spaces it would backtrack quadratically, and
// this reads PR bodies anyone can write.
const SUFFIX = /\((P\d+[a-z]?)\)$/;
// An id written in a way SUFFIX does not take: `（P1f）`, `(p1f)`, `[P1f]`,
// `(P1a, P1c)`, `(P1f).`, `(P1f) (outside diff)`, or a bare `P1f`. The classes
// leave every bracket out, for the same reason as above.
const NEAR_SUFFIX =
  /(?:[(（[]P\d[^()（）[\]]*[)）\]](?:\s*[(（][^()（）]*[)）])?|\bP\d[a-z])[.。]?$/i;

/** Splits the principle id off the end of a disposition: `→ #3900 (P1a)`. */
export function splitPrinciple(disposition: string): { answer: string; id: string | null } {
  const d = disposition.trim();
  const m = SUFFIX.exec(d);
  return m === null ? { answer: d, id: null } : { answer: d.slice(0, m.index).trimEnd(), id: m[1] };
}

/** Whether a disposition ends in what looks like a principle id but is not one `(P1a)`. */
export const hasUnreadPrinciple = (disposition: string): boolean =>
  splitPrinciple(disposition).id === null && NEAR_SUFFIX.test(disposition.trim());

/** Why `id` cannot stand on a disposition that gives `answer`, or null when it can. */
export function principleError(id: string, answer: Answer): string | null {
  const principle = PRINCIPLES.get(id);
  if (principle === undefined) return `${id} is not a principle in docs/process/decisions.md`;
  if (principle.answers.includes(answer)) return null;
  return principle.stage === "ask"
    ? `${id} asks kompiro in ## For Reviewers, so it cannot back a finding that is ${answer}`
    : `${id} does not allow a finding to be ${answer}`;
}
