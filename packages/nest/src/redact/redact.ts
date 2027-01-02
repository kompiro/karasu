/**
 * The one direction of ADR-1990 decision 2 that survives.
 *
 * It described two. `redact` scrubbed fetched source on the way in, before a
 * byte reached the model, and `assertStructureOnly` scanned the generated
 * `.krs` on the way out. #2590 removed the model, and with it the way in, so
 * a single scan is left: it runs on ingress, over a document its own author
 * submitted (`gallery/validate.ts`).
 *
 * `redact` is still the matcher underneath, but only its findings are used.
 * `assertStructureOnly` throws the scrubbed text away, because refusing is the
 * whole response here; no production path consumes the substitution.
 *
 * Refusing rather than scrubbing is what did not change, and neither did the
 * reason. A hit means something credential-shaped was about to be published,
 * and quietly cleaning it would ship the artifact while hiding the fault.
 */
import {
  isEmbeddedReference,
  isOwnPlaceholder,
  isPlaceholder,
  isSecretKey,
  REDACTION_RULES,
  separatesEmbedded,
  type RedactionRule,
} from "./rules.js";

export interface Finding {
  /** Which rule matched. */
  ruleId: string;
  /** Where it was found: a repository path on the way in, `output` on the way out. */
  where: string;
  /**
   * The secret's length. Never the secret. A length is enough to tell two
   * findings apart in a log without the log becoming the leak.
   */
  length: number;
}

export interface RedactionResult {
  text: string;
  findings: Finding[];
}

const placeholderFor = (ruleId: string): string => `[REDACTED:${ruleId}]`;

/**
 * Fresh copy of a rule's pattern with `g` and `d`.
 *
 * `d` (hasIndices) is what makes the splice exact. The previous version did
 * `match.replace(secret, placeholder)`, which replaces the *first* occurrence
 * of the secret text inside the match — so `hunter2plus_password =
 * "hunter2plus"` redacted the key name and shipped the value, and
 * `postgres://s3cr3t_admin:s3cr3t@host` redacted part of the username and
 * shipped the password. Group indices remove the guesswork.
 */
const scanPattern = (rule: RedactionRule, sticky = ""): RegExp =>
  new RegExp(rule.pattern.source, `${rule.pattern.flags.replace(/[gd]/g, "")}gd${sticky}`);

/**
 * The matches of a rule, in order and without overlap.
 *
 * A rule with `names` is walked name by name. `matchAll` would resume after the
 * value of a name that is not a secret, and so miss a secret assigned inside it
 * (`note:TokenService/token=…`). Such a value is measured once and then walked
 * into, and a secret name's value is stepped over, so the walk stays linear.
 * A secret name in there whose value is a reference is walked into as well: a
 * secret may follow in the same run (`note:x/token=f(password=…)`).
 */
function* matchesOf(rule: RedactionRule, text: string): Generator<RegExpExecArray> {
  if (rule.names === undefined) {
    yield* text.matchAll(scanPattern(rule));
    return;
  }
  const names = new RegExp(rule.names.source, "g");
  const assignment = scanPattern(rule, "y");
  /** Where the value being walked into ends. */
  let insideUntil = 0;
  /** Where a `<…>` that was turned down ends. A `<` inside it runs to the same `>`. */
  let referenceUntil = 0;
  for (let name = names.exec(text); name !== null; name = names.exec(text)) {
    const [, key = "", separator = ""] = name;
    const embedded = name.index < insideUntil;
    const secret = isSecretKey(key);
    if (embedded && !(secret && separatesEmbedded(separator))) continue;
    if (name.index < referenceUntil && text.charAt(names.lastIndex) === "<") continue;
    if (embedded && isEmbeddedReference(text, name.index, names.lastIndex)) continue;
    assignment.lastIndex = name.index;
    const match = assignment.exec(text);
    if (match === null) continue;
    const end = assignment.lastIndex;
    if (!secret) {
      insideUntil = end;
      continue;
    }
    const value = match[rule.secretGroup] ?? "";
    if (embedded && (isPlaceholder(value) || rule.isProse?.(value))) {
      // Only for `<…>`: another value can itself be the next name (`token = token = <`).
      if (value.startsWith("<")) referenceUntil = end;
      continue;
    }
    names.lastIndex = end;
    yield match;
  }
}

/**
 * Replace credential-shaped material with typed placeholders.
 *
 * The placeholder names the rule rather than blanking the text, so the model
 * still sees *that* there is a token there and what kind — which is real
 * structure, and often the only evidence that a dependency needs
 * authentication at all.
 */
export function redact(text: string, where = "input"): RedactionResult {
  const { text: redacted, findings } = scan(text, where);
  return { text: redacted, findings };
}

/** A finding's rule and the 1-based line of the original text it starts on. */
export interface LocatedFinding {
  ruleId: string;
  line: number;
}

/**
 * The same findings as `redact`, each with the line it starts on (#3667).
 *
 * The lines come from the one scan rather than from scanning each line again,
 * which cost every rule per line: a 1 MiB document of blank lines took seconds.
 * Reading them from the scan also places a finding that spans lines
 * (`private-key-block`) on the line where it begins, which a line-by-line pass
 * could not see at all.
 */
export function locateFindings(text: string): LocatedFinding[] {
  const { findings, offsets } = scan(text, "submission");
  const lineStarts = [0];
  for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) {
    lineStarts.push(index + 1);
  }
  return findings.map((finding, index) => ({
    ruleId: finding.ruleId,
    line: lineOf(lineStarts, offsets[index] ?? 0),
  }));
}

/** The 1-based line holding `offset`, by binary search over line starts. */
function lineOf(lineStarts: readonly number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((lineStarts[middle] ?? 0) <= offset) low = middle;
    else high = middle - 1;
  }
  return low + 1;
}

/**
 * The scan underneath `redact`, also giving each finding's offset in the
 * **original** text.
 *
 * Each rule runs over the text the earlier rules already redacted, so a match
 * offset is an offset into that rewritten text. `origin` maps it back: for
 * each position of the current text, the position of the original it came
 * from, with every character of a placeholder mapped to the start of the span
 * it replaced. It exists only once a rule has replaced something, and is
 * rebuilt only by a rule that did, so a document with no finding pays nothing
 * for it.
 */
function scan(text: string, where: string): RedactionResult & { offsets: number[] } {
  const findings: Finding[] = [];
  const offsets: number[] = [];
  let current = text;
  let origin: Int32Array | undefined;
  const originOf = (index: number): number => (origin === undefined ? index : origin[index]!);

  for (const rule of REDACTION_RULES) {
    let out = "";
    let copiedTo = 0;
    /** Spans of `current` kept (`[from, to)`) or replaced (`to === -1`, at `from`). */
    const pieces: { from: number; to: number }[] = [];
    for (const match of matchesOf(rule, current)) {
      const span = match.indices?.[rule.secretGroup];
      if (span === undefined) continue;
      const [start, end] = span;
      const secret = current.slice(start, end);
      if (secret.length === 0) continue;
      // Never re-process what this module already wrote — that is how a
      // specific `github-token` finding got overwritten by a generic
      // `assigned-secret` one, and how `assertStructureOnly` came to refuse
      // its own output.
      if (isOwnPlaceholder(secret)) continue;
      // The reference and placeholder heuristics apply only where the value
      // is not itself format-constrained. See `isPlaceholder`.
      if (rule.secretGroup > 0 && isPlaceholder(secret)) continue;
      if (rule.isProse?.(secret)) continue;
      // An assignment rule fires on the name, not the value, which is what
      // lets its value pattern be wide enough to cover `.env` and YAML.
      if (rule.keyGroup !== undefined) {
        const keySpan = match.indices?.[rule.keyGroup];
        if (keySpan === undefined) continue;
        if (!isSecretKey(current.slice(keySpan[0], keySpan[1]))) continue;
      }
      findings.push({ ruleId: rule.id, where, length: secret.length });
      offsets.push(originOf(start));
      out += current.slice(copiedTo, start) + placeholderFor(rule.id);
      pieces.push({ from: copiedTo, to: start }, { from: start, to: -1 });
      copiedTo = end;
    }
    if (pieces.length === 0) continue;
    pieces.push({ from: copiedTo, to: current.length });
    const next = out + current.slice(copiedTo);
    const nextOrigin = new Int32Array(next.length);
    let filled = 0;
    for (const { from, to } of pieces) {
      if (to === -1) {
        const length = placeholderFor(rule.id).length;
        nextOrigin.fill(originOf(from), filled, filled + length);
        filled += length;
      } else {
        for (let index = from; index < to; index += 1) nextOrigin[filled++] = originOf(index);
      }
    }
    origin = nextOrigin;
    current = next;
  }

  return { text: current, findings, offsets };
}

/** Thrown when a document carries something credential-shaped. */
export class StructureOnlyViolation extends Error {
  constructor(readonly findings: Finding[]) {
    const kinds = [...new Set(findings.map((f) => f.ruleId))].join(", ");
    super(`a submitted document matched credential patterns and was refused: ${kinds}`);
    this.name = "StructureOnlyViolation";
  }
}

/**
 * Refuse a document that carries anything credential-shaped.
 *
 * This was the second half of an egress door: everything reaching the model
 * was redacted first, and this checked that the model had not reproduced a
 * secret anyway. #2590 removed the model and the egress, so this is now the
 * **only** scan and it runs on ingress, over a document its author submitted
 * (`gallery/validate.ts`).
 *
 * Fails closed, and does not scrub — unchanged, and for the same reason it
 * always held. A hit means something credential-shaped was about to be
 * published; scrubbing would ship the artifact and hide the fault.
 *
 * The placeholders that `redact` itself writes are not matches, because they
 * do not look like credentials — so a `.krs` describing a `[REDACTED:jwt]`
 * passes, which is correct: that is structure, not a secret.
 */
export function assertStructureOnly(krs: string): void {
  const { findings } = redact(krs, "submission");
  if (findings.length > 0) throw new StructureOnlyViolation(findings);
}
