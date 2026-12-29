import { quoteId } from "../formatter/quote-id.js";
import type {
  ClientCapability,
  ClientResource,
  KrsNode,
  LinkEntry,
  ResourceNode,
} from "../types/ast.js";
import { TokenType } from "../types/tokens.js";
import type { SourceRange } from "../types/tokens.js";
import { declarationEnd } from "./declaration-end.js";
import {
  indentAt,
  movedText,
  nodeParts,
  tokenEnd,
  withItsComments,
  restOfLine,
  type KrsText,
  type NodeParts,
  type Span,
} from "./declaration-parts.js";

export interface Edit extends Span {
  text: string;
}

/** A text to add, with its place in the input, which gives the order. */
export interface Addition {
  at: number;
  text: string;
}

/** A block or a line of the input that was left out, and why. */
export interface RefusedBlock {
  /** As written: `service "Orders"`, `edge A -> B`. */
  block: string;
  /** The line of the input it starts on. */
  line: number;
  reason: string;
}

/** The entries of `properties` over the kinds that are merged; a `resource` never is. */
type NodeProperty =
  Exclude<KrsNode, ResourceNode> extends infer N
    ? N extends KrsNode
      ? keyof N["properties"]
      : never
    : never;

/**
 * Merges what a node of the input says of itself (its header and properties)
 * into a node of the file, as edits of the file's text. `apply-krs.ts` adds
 * where each block goes.
 */
export class NodeMerger {
  protected readonly edits: Edit[] = [];
  protected readonly refused: RefusedBlock[] = [];

  constructor(
    protected readonly old: KrsText,
    protected readonly input: KrsText,
  ) {}

  protected refuse(block: string, loc: SourceRange, reason: string): void {
    this.refused.push({ block, line: loc.start.line, reason });
  }

  protected refuseMany(key: string, loc: SourceRange, same: readonly { loc: SourceRange }[]): void {
    const lines = same
      .map((s) => s.loc.start.line)
      .sort((a, b) => a - b)
      .join(", ");
    this.refuse(key, loc, `the file has it ${same.length} times, at lines ${lines}`);
  }

  // ── What a node says of itself ────────────────────────────────────────────

  /**
   * Merge the header and the properties of `node` into `target`, and put `added`
   * at the end of its block. Single values are the input's where it has one;
   * lists keep both sides.
   */
  protected mergeOwn(target: KrsNode, node: KrsNode, added: Addition[]): void {
    const to = nodeParts(this.old, target);
    const from = nodeParts(this.input, node);
    this.mergeHeader(target, to, node, from);
    const lines = this.mergeProperties(target, to, node, from);
    const { source } = this.old;
    const indent = this.itemIndent(target, to);
    const tail = inOrder(added);
    if (!to.block) {
      const all = [...lines, ...tail];
      if (all.length === 0) return;
      const close = indentAt(source, target.loc.start.offset);
      const text = ` {\n${all.map((l) => indent + l).join("\n")}\n${close}}`;
      this.edits.push({ start: to.headerEnd, end: to.headerEnd, text });
      return;
    }
    // Below the last property, or first in the block.
    const above = to.properties.at(-1)?.end ?? to.block.start;
    if (to.items.every((i) => i.start < above)) tail.unshift(...lines);
    else if (lines.length > 0) this.insertBelow(above, lines.join(`\n${indent}`), indent);
    if (tail.length === 0) return;
    const close = to.block.end;
    const start =
      to.block.start + source.slice(to.block.start, close).replace(/[ \t]+$/, "").length;
    const newLine = source[start - 1] === "\n" ? "" : "\n";
    const text = tail.map((l) => `${indent}${l}\n`).join("");
    this.edits.push({ start, end: close, text: newLine + text + indentAt(source, close) });
  }

  private mergeHeader(target: KrsNode, to: NodeParts, node: KrsNode, from: NodeParts): void {
    const { source } = this.input;
    const tags = (from.tags?.names ?? [])
      .filter((t, i, all) => all.findIndex((o) => o.name === t.name) === i)
      .filter((t) => !target.tags.includes(t.name))
      .map((t) => source.slice(t.start, t.end))
      .join(", ");
    if (tags && to.tags) {
      const text = to.tags.names.length > 0 ? `, ${tags}` : tags;
      this.edits.push({ start: to.tags.close, end: to.tags.close, text });
    } else if (tags) {
      this.edits.push({ start: to.idEnd, end: to.idEnd, text: ` [${tags}]` });
    }
    for (const name of new Set(from.annotations.map((a) => a.name))) {
      // Of an annotation written twice, any one can hold the parameters.
      const text = from.annotations
        .filter((a) => a.name === name)
        .map(({ start, end }) => source.slice(start, end))
        .join(" ");
      const [has, ...others] = to.annotations.filter((a) => a.name === name);
      const params = node.annotationParams?.[name];
      if (!has) {
        this.edits.push({ start: to.headerEnd, end: to.headerEnd, text: ` ${text}` });
      } else if (params && content(params) !== content(target.annotationParams?.[name] ?? {})) {
        this.edits.push({ start: has.start, end: has.end, text });
        for (const { start, end } of others) this.edits.push({ start, end, text: "" });
      }
    }
  }

  /** Change the properties the file has, and return the ones to add to it. */
  private mergeProperties(
    target: KrsNode,
    to: NodeParts,
    node: KrsNode,
    from: NodeParts,
  ): string[] {
    const added: string[] = [];
    const indent = this.itemIndent(target, to);
    const add = (span: Span) => added.push(this.moved(withItsComments(this.input, span), indent));
    const single = (name: "label" | "description" | "role", old?: string, own?: string) => {
      if (own === undefined || own === old) return;
      // Of two lines, the last one counts.
      const line = from.properties.filter((p) => p.name === name).at(-1)!;
      const has = to.properties.filter((p) => p.name === name).at(-1);
      if (has) this.write(has, line);
      else add(line);
    };
    const list = (name: string, valuesOf: (n: KrsNode) => readonly string[]) => {
      const fresh = newOnes(valuesOf(target), valuesOf(node), (v) => v).map(({ item }) => item);
      if (fresh.length > 0) added.push(`${name} ${fresh.join(", ")}`);
    };
    const roleOf = (n: KrsNode) => (n.kind === "user" ? n.properties.role : undefined);
    const resourcesOf = (n: KrsNode) => (n.kind === "client" ? n.properties.resources : []);
    const capabilitiesOf = (n: KrsNode) => (n.kind === "client" ? n.properties.capabilities : []);
    // A new property of a node has to say here how it is merged.
    const merge: Record<"label" | "facets" | NodeProperty, () => void> = {
      label: () => single("label", target.label, node.label),
      description: () =>
        single("description", target.properties.description, node.properties.description),
      role: () => single("role", roleOf(target), roleOf(node)),
      links: () => {
        const key = (l: LinkEntry) => JSON.stringify([l.url, l.label]);
        const lines = from.properties.filter((p) => p.name === "link");
        for (const { item, i } of newOnes(target.properties.links, node.properties.links, key)) {
          const { offset } = item.loc.start;
          add(lines.find((p) => p.start < offset && offset < p.end) ?? lines[i]);
        }
      },
      facets: () => list("facets", (n) => (n.facets ?? []).map(quoteId)),
      handles: () =>
        list("handles", (n) =>
          (n.kind === "service" || n.kind === "client" ? (n.properties.handles ?? []) : []).map(
            (h) => h.path.map(quoteId).join("."),
          ),
        ),
      delivers: () =>
        list("delivers", (n) =>
          (n.kind === "service" ? (n.properties.delivers ?? []) : []).map(quoteId),
        ),
      resources: () => this.mergeResources(resourcesOf(target), resourcesOf(node), add),
      capabilities: () => this.mergeCapabilities(capabilitiesOf(target), capabilitiesOf(node), add),
    };
    for (const step of Object.values(merge)) step();
    return added;
  }

  /** The lines of `own` without the ones that say the same, and without refused repeats. */
  private withoutRepeats<T extends { loc: SourceRange }>(
    own: readonly T[],
    keyOfLine: (line: T) => string | undefined,
  ): T[] {
    const kept: T[] = [];
    for (const line of own) {
      if (kept.some((k) => content(k) === content(line))) continue;
      const key = keyOfLine(line);
      const earlier = key === undefined ? undefined : kept.find((k) => keyOfLine(k) === key);
      if (earlier) {
        this.refuse(key!, line.loc, `the input already has it at line ${earlier.loc.start.line}`);
      } else kept.push(line);
    }
    return kept;
  }

  /**
   * A `resource` is the same one by its id, or by its kind and name when only
   * one side gives an id. Each line of the file is taken once.
   */
  private mergeResources(
    old: readonly ClientResource[],
    own: readonly ClientResource[],
    add: (span: Span) => void,
  ): void {
    const key = (r: ClientResource) => (r.id === undefined ? undefined : keyOf("resource", r.id));
    const free = new Set(old);
    let rest = this.withoutRepeats(own, key);
    const claim = (same: (old: ClientResource, own: ClientResource) => boolean) => {
      rest = rest.filter((line) => {
        const has = [...free].find((o) => same(o, line));
        if (!has) return true;
        free.delete(has);
        // Without an id in the input, the file's line says all that it does.
        if (line.id !== undefined && content(has) !== content(line)) {
          this.write(lineSpan(this.old, has), lineSpan(this.input, line));
        }
        return false;
      });
    };
    claim((a, b) => content(a) === content(b));
    rest = rest.filter((line) => {
      const same = old.filter((o) => o.id !== undefined && o.id === line.id);
      if (same.length > 1) this.refuseMany(key(line)!, line.loc, same);
      return same.length <= 1;
    });
    claim((a, b) => a.id !== undefined && a.id === b.id);
    claim(
      (a, b) =>
        (a.id === undefined || b.id === undefined) &&
        a.storageKind === b.storageKind &&
        a.name === b.name,
    );
    for (const line of rest) add(lineSpan(this.input, line));
  }

  /** A `capability` is the same one by its name; the label and description are merged. */
  private mergeCapabilities(
    old: readonly ClientCapability[],
    own: readonly ClientCapability[],
    add: (span: Span) => void,
  ): void {
    const key = (c: ClientCapability) => keyOf("capability", c.name);
    for (const line of this.withoutRepeats(own, key)) {
      const same = old.filter((o) => o.name === line.name);
      if (same.some((o) => content(o) === content(line))) continue;
      if (same.length === 0) add(lineSpan(this.input, line));
      else if (same.length > 1) this.refuseMany(key(line), line.loc, same);
      else this.mergeCapability(same[0], line);
    }
  }

  private mergeCapability(old: ClientCapability, own: ClientCapability): void {
    const [to, from] = [lineSpan(this.old, old), lineSpan(this.input, own)];
    const fields = [
      { name: "label", type: TokenType.Label },
      { name: "description", type: TokenType.Description },
    ] as const;
    const has = fields.flatMap(({ type }) => fieldSpan(this.old, to, type) ?? []);
    if (has.length === 0) {
      if (own.label !== undefined || own.description !== undefined) this.write(to, from);
      return;
    }
    for (const { name, type } of fields) {
      if (own[name] === undefined || own[name] === old[name]) continue;
      const line = fieldSpan(this.input, from, type)!;
      const there = fieldSpan(this.old, to, type);
      if (there) this.write(there, line);
      else {
        const { end } = has[0];
        this.edits.push({ start: end, end, text: ` ${this.moved(line, "")}` });
      }
    }
  }

  // ── Text ──────────────────────────────────────────────────────────────────

  protected span(text: KrsText, loc: SourceRange): Span {
    return { start: loc.start.offset, end: declarationEnd(text.source, loc, text.tokens) };
  }

  protected moved(span: Span, indent: string): string {
    return movedText(this.input, span, indent);
  }

  /** The indent of what stands in the block of `target`. */
  protected itemIndent(target: KrsNode, parts = nodeParts(this.old, target)): string {
    const { source } = this.old;
    const own = indentAt(source, target.loc.start.offset);
    const first = parts.items.find((i) => {
      const line = source.lastIndexOf("\n", i.start - 1) + 1;
      return line >= (parts.block?.start ?? 0) && source.slice(line, i.start).trim() === "";
    });
    return first ? indentAt(source, first.start) : `${own}  `;
  }

  /** Add lines below the one `offset` is on. What follows on that line moves below them. */
  protected insertBelow(offset: number, text: string, indent: string): void {
    const { end, alone } = restOfLine(this.old, offset);
    if (alone) {
      this.edits.push({ start: end, end, text: `\n${indent}${text}` });
      return;
    }
    const gap = /^[ \t]*/.exec(this.old.source.slice(offset))![0].length;
    this.edits.push({ start: offset, end: offset + gap, text: `\n${indent}${text}\n${indent}` });
  }

  /** Put the text at `from` of the input in the place of `span`. */
  protected write(span: Span, from: Span): void {
    const { source } = this.old;
    const indent = indentAt(source, span.start);
    const text = this.moved(from, indent);
    // After an edge without a label on the same line, `"A" -> B` would be read
    // as that edge's label.
    const before = source.slice(source.lastIndexOf("\n", span.start - 1) + 1, span.start);
    if (text.startsWith('"') && /[^\s{]\s*$/.test(before)) {
      const start = span.start - /[ \t]*$/.exec(before)![0].length;
      this.edits.push({ start, end: span.start, text: `\n${indent}` });
    }
    // A block ends in `}`; anything else would run into the next word.
    const gap = /[}\s]$/.test(text) || /^(\s|$)/.test(source.slice(span.end, span.end + 1));
    this.edits.push({ ...span, text: gap ? text : `${text} ` });
  }
}

/** What `value` says, wherever it stands. */
export function content(value: unknown): string {
  return JSON.stringify(value, (key, v: unknown) => (key === "loc" ? undefined : v));
}

export function keyOf(word: string, id: string): string {
  return `${word} "${id}"`;
}

/** Where the last `label "…"` or `description "…"` in `span` stands. */
function fieldSpan({ tokens }: KrsText, span: Span, type: TokenType): Span | undefined {
  const found = tokens.flatMap((t, i) =>
    t.type === type && t.loc.offset >= span.start && t.loc.offset < span.end ? [i] : [],
  );
  const i = found.at(-1);
  if (i === undefined) return undefined;
  return { start: tokens[i].loc.offset, end: tokenEnd(tokens[i + 1]) };
}

/** The entries of `own` that `old` lacks, each once. */
function newOnes<T>(
  old: readonly T[],
  own: readonly T[],
  key: (item: T) => string,
): { item: T; i: number }[] {
  const seen = new Set(old.map(key));
  return own.flatMap((item, i) => {
    if (seen.has(key(item))) return [];
    seen.add(key(item));
    return [{ item, i }];
  });
}

function lineSpan(text: KrsText, line: ClientResource | ClientCapability): Span {
  const { start, end } = line.loc;
  // A `resource` line ends its `loc` past its last token, a `capability` at it.
  const isResource = "storageKind" in line;
  return {
    start: start.offset,
    end: isResource ? end.offset : declarationEnd(text.source, line.loc, text.tokens),
  };
}

export function inOrder(added: readonly Addition[]): string[] {
  return [...added].sort((a, b) => a.at - b.at).map((a) => a.text);
}

export function applyEdits(source: string, edits: readonly Edit[]): string {
  let result = "";
  let from = 0;
  for (const { start, end, text } of [...edits].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )) {
    // Two edits of one place would lose one of them without a word.
    if (start < from) throw new Error(`Overlapping edits at offset ${start}`);
    result += source.slice(from, start) + text;
    from = end;
  }
  return result + source.slice(from);
}
