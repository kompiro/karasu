import { quoteId } from "../formatter/quote-id.js";
import type { ClientCapability, ClientResource, KrsNode, LinkEntry } from "../types/ast.js";
import type { SourceRange } from "../types/tokens.js";
import { declarationEnd } from "./declaration-end.js";
import {
  indentAt,
  movedText,
  nodeParts,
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

/**
 * Merges what a node of the input says of itself (its header and properties)
 * into a node of the file, as edits of the file's text. `apply-krs.ts` adds
 * where each block goes.
 */
export class NodeMerger {
  protected readonly edits: Edit[] = [];

  constructor(
    protected readonly old: KrsText,
    protected readonly input: KrsText,
  ) {}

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
    const seen = new Set<string>();
    for (const { name, start, end } of from.annotations) {
      if (seen.has(name)) continue;
      seen.add(name);
      const text = source.slice(start, end);
      const has = to.annotations.find((a) => a.name === name);
      const params = node.annotationParams?.[name];
      if (!has) {
        this.edits.push({ start: to.headerEnd, end: to.headerEnd, text: ` ${text}` });
      } else if (params && content(params) !== content(target.annotationParams?.[name] ?? {})) {
        this.edits.push({ start: has.start, end: has.end, text });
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
    const add = (span: Span) => added.push(this.moved(span, indent));
    const values = (n: KrsNode) => ({
      label: n.label,
      description: n.properties.description,
      role: n.kind === "user" ? n.properties.role : undefined,
    });
    const [old, written] = [values(target), values(node)];
    for (const name of ["label", "description", "role"] as const) {
      if (written[name] === undefined || written[name] === old[name]) continue;
      // Of two lines, the last one counts.
      const line = from.properties.filter((p) => p.name === name).at(-1)!;
      const has = to.properties.filter((p) => p.name === name).at(-1);
      if (has) this.write(has, line);
      else add(line);
    }
    const linkKey = (l: LinkEntry) => JSON.stringify([l.url, l.label]);
    const linkLines = from.properties.filter((p) => p.name === "link");
    for (const { item, i } of newOnes(target.properties.links, node.properties.links, linkKey)) {
      const { offset } = item.loc.start;
      add(linkLines.find((p) => p.start < offset && offset < p.end) ?? linkLines[i]);
    }
    const list = (name: string, has: readonly string[], own: readonly string[]) => {
      const fresh = newOnes(has, own, (v) => v).map(({ item }) => item);
      if (fresh.length > 0) added.push(`${name} ${fresh.join(", ")}`);
    };
    const ids = (n: KrsNode) => (n.facets ?? []).map(quoteId);
    list("facets", ids(target), ids(node));
    const handles = (n: KrsNode) =>
      (n.kind === "service" || n.kind === "client" ? (n.properties.handles ?? []) : []).map((h) =>
        h.path.map(quoteId).join("."),
      );
    list("handles", handles(target), handles(node));
    const delivers = (n: KrsNode) =>
      (n.kind === "service" ? (n.properties.delivers ?? []) : []).map(quoteId);
    list("delivers", delivers(target), delivers(node));

    if (target.kind === "client" && node.kind === "client") {
      this.mergeLines(target.properties.resources, node.properties.resources, sameResource, add);
      this.mergeLines(
        target.properties.capabilities,
        node.properties.capabilities,
        (a, b) => a.name === b.name,
        add,
      );
    }
    return added;
  }

  /** The `resource` and `capability` lines of a client: the input's in the place of the same one. */
  private mergeLines<T extends ClientResource | ClientCapability>(
    old: readonly T[],
    own: readonly T[],
    same: (old: T, own: T) => boolean,
    add: (span: Span) => void,
  ): void {
    const placed: T[] = [];
    for (const line of own) {
      if (placed.some((p) => same(p, line))) continue;
      placed.push(line);
      const has = old.find((o) => same(o, line));
      if (!has) add(lineSpan(this.input, line));
      else if (!says(has, line)) this.write(lineSpan(this.old, has), lineSpan(this.input, line));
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
    const text = this.moved(from, indentAt(source, span.start));
    // A block ends in `}`; anything else would run into the next word.
    const gap = /[}\s]$/.test(text) || /^(\s|$)/.test(source.slice(span.end, span.end + 1));
    this.edits.push({ ...span, text: gap ? text : `${text} ` });
  }
}

/** What `value` says, wherever it stands. */
export function content(value: unknown): string {
  return JSON.stringify(value, (key, v: unknown) => (key === "loc" ? undefined : v));
}

/** Whether `old` says all that `own` does, so that nothing has to be written. */
function says<T extends object>(old: T, own: T): boolean {
  return content({ ...old, ...definedOf(own) }) === content({ ...old });
}

function definedOf<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([k, v]) => k !== "loc" && v !== undefined),
  ) as Partial<T>;
}

function sameResource(a: ClientResource, b: ClientResource): boolean {
  if (a.id !== undefined && b.id !== undefined) return a.id === b.id;
  return a.storageKind === b.storageKind && a.name === b.name;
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
