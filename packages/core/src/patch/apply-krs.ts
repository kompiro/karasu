import type {
  BoundaryBlock,
  KrsEdge,
  KrsFile,
  KrsNode,
  LogicalNodeKind,
  SystemNode,
} from "../types/ast.js";
import { TokenType, type SourceRange } from "../types/tokens.js";
import {
  edgeSpan,
  readKrsText,
  styleImportSpans,
  tokenEnd,
  withItsComments,
  type KrsText,
  type Span,
} from "./declaration-parts.js";
import {
  applyEdits,
  content,
  inOrder,
  keyOf,
  NodeMerger,
  times,
  type Addition,
  type RefusedBlock,
} from "./merge-node.js";
import { missesOpeningBrace } from "./krs-patch.js";

export type { RefusedBlock };

export interface AppliedKrs {
  source: string;
  refused: RefusedBlock[];
}

/** The fields of `KrsFile` that hold the blocks of the text. */
type BlockField = {
  [K in keyof KrsFile]: KrsFile[K] extends readonly unknown[] ? K : never;
}[keyof KrsFile];

/**
 * What happens to each kind of top-level block. A new array of `KrsFile` fails
 * the type check here until it says so: a kind that `apply` does not know is
 * lost without a word (#4406).
 *
 * - `merge`: into the one with its id
 * - `node`: in the place of the node with its kind and id, wherever it stands
 * - `block`: in the place of the top-level block with its kind and id
 * - `line`: added unless the file has the same one
 */
const TOP_LEVEL = {
  systems: "merge",
  services: "node",
  clients: "node",
  domains: "node",
  databases: "node",
  queues: "node",
  storages: "node",
  deploys: "block",
  organizations: "block",
  boundaries: "block",
  facets: "block",
  legends: "line",
  nodeImports: "line",
  styleImports: "line",
} as const satisfies Record<BlockField, "merge" | "node" | "block" | "line">;

type FieldOf<How> = {
  [K in BlockField]: (typeof TOP_LEVEL)[K] extends How ? K : never;
}[BlockField];

function fieldsOf<How extends string>(how: How): FieldOf<How>[] {
  const fields = Object.keys(TOP_LEVEL) as BlockField[];
  return fields.filter((k) => (TOP_LEVEL[k] as string) === how) as FieldOf<How>[];
}

const BLOCK_KEYWORD = {
  deploys: "deploy",
  organizations: "organization",
  boundaries: "boundary",
  facets: "facet",
} as const satisfies Record<FieldOf<"block">, string>;

/**
 * The kinds whose content an input without any leaves in place: it says nothing
 * of the content, and `translate --from wrangler` writes these empty. A `system`
 * is always merged, and the others stand inside a node that is replaced whole.
 */
const KEEPS_CONTENT: Record<LogicalNodeKind, boolean> = {
  service: true,
  client: true,
  domain: true,
  user: true,
  database: true,
  queue: true,
  storage: true,
  system: false,
  usecase: false,
  entity: false,
  resource: false,
  table: false,
  "queue-item": false,
  bucket: false,
};

/** A block or a child of a system in the input, the smallest thing refused on its own. */
interface Unit {
  key: string;
  loc: SourceRange;
  top: boolean;
  node?: KrsNode;
  system?: SystemNode;
}

/**
 * Put every block of `incoming` into `existing`, or say which were left out.
 *
 * A `system` of the file is merged with the input's by the rules of a reopened
 * system (spec S3), the input winning; every other block takes the place of the
 * one with its kind and id, or goes to the end. The rules, with their reasons,
 * are in ADR-4406.
 *
 * Both texts must have their brackets paired, and `incoming` no error: what the
 * parser refuses is not in the model, so it cannot be placed.
 */
export function applyKrs(existing: string, incoming: string): AppliedKrs {
  if (existing.trim() === "") return { source: incoming, refused: [] };
  // What is added ends its lines as the file does, and a value that differs in
  // its line ends only is the same.
  const usesCrlf = existing.includes("\r\n") && !/(^|[^\r])\n/.test(existing);
  const lf = (text: string) => text.replace(/\r\n/g, "\n");
  const old = readKrsText(usesCrlf ? lf(existing) : existing);
  const input = readKrsText(lf(incoming));
  // What has no one place in the file is no repeat of a later block, which can
  // only be judged once all that is out is known. A few passes settle it; should
  // they not, what was ever out stays out, so that it ends.
  let application = new Application(old, input, new Map(), false);
  application.place();
  for (let pass = 1; !application.isSettled(); pass++) {
    application = new Application(old, input, application.homeless, pass > 10);
    application.place();
  }
  const applied = application.result();
  return usesCrlf ? { ...applied, source: applied.source.replace(/\n/g, "\r\n") } : applied;
}

class Application extends NodeMerger {
  private readonly appended: Addition[] = [];
  /** What the edits take out of the file whole. */
  private readonly replaced: Span[] = [];
  /** Starts of the units of the input that repeat an earlier one. */
  private readonly repeats = new Set<number>();

  /** The starts of the units with no one place in the file, and why. */
  readonly homeless: Map<number, string>;

  /** `known` is the {@link homeless} of the pass before; with `keep`, all of it is out. */
  constructor(
    old: KrsText,
    input: KrsText,
    private readonly known: ReadonlyMap<number, string>,
    keep: boolean,
  ) {
    super(old, input);
    this.homeless = new Map(keep ? known : []);
  }

  isSettled(): boolean {
    return (
      this.homeless.size === this.known.size &&
      [...this.homeless.keys()].every((start) => this.known.has(start))
    );
  }

  result(): AppliedKrs {
    this.refused.sort((a, b) => a.line - b.line);
    return { source: applyEdits(this.old.source, this.edits), refused: this.refused };
  }

  place(): void {
    this.findRepeats();
    for (const system of this.input.file.systems) this.placeSystem(system);
    // From the outside in: a domain inside a service that was replaced is gone.
    const nodes = fieldsOf("node").flatMap((k): KrsNode[] => this.input.file[k]);
    for (const node of nodes.filter((n) => n.kind !== "domain")) this.placeNode(node);
    for (const node of nodes.filter((n) => n.kind === "domain")) this.placeNode(node);
    for (const field of fieldsOf("block")) {
      for (const block of this.input.file[field]) {
        const same = this.old.file[field].filter((b) => b.id === block.id);
        this.placeWhole(BLOCK_KEYWORD[field], block, same);
      }
    }
    this.placeLegends();
    this.placeImports();
    this.finishAppending();
  }

  // ── What the input says twice ─────────────────────────────────────────────

  private findRepeats(): void {
    const { file } = this.input;
    const units: Unit[] = [];
    const add = (word: string, items: readonly { id: string; loc: SourceRange }[]) => {
      for (const { id, loc } of items) units.push({ key: keyOf(word, id), loc, top: true });
    };
    const unitOf = (node: KrsNode, top: boolean): Unit => ({
      key: keyOf(node.kind, node.id),
      loc: node.loc,
      top,
      node,
    });
    for (const system of file.systems) units.push({ ...unitOf(system, true), system });
    for (const field of fieldsOf("node")) units.push(...file[field].map((n) => unitOf(n, true)));
    for (const field of fieldsOf("block")) add(BLOCK_KEYWORD[field], file[field]);
    units.sort((a, b) => a.loc.start.offset - b.loc.start.offset);

    const kept: Unit[] = [];
    const isRepeat = (unit: Unit): boolean => {
      const earlier = kept.find(
        (k) => (unit.top && holds(k, unit.key)) || (k.top && holds(unit, k.key)),
      );
      if (!earlier) return false;
      this.repeats.add(unit.loc.start.offset);
      const { line } = earlier.loc.start;
      const holder = unit.key !== earlier.key && holds(earlier, unit.key);
      this.refuse(
        unit.key,
        unit.loc,
        holder
          ? `${earlier.key} at line ${line} of the input already holds it`
          : `the input already has ${unit.key === earlier.key ? "it" : earlier.key} at line ${line}`,
      );
      return true;
    };
    for (const { system, ...unit } of units) {
      if (!system) {
        if (!isRepeat(unit) && !this.known.has(unit.loc.start.offset)) kept.push(unit);
        continue;
      }
      // What a system holds is judged with it: a refused one puts nothing in
      // the file, so what it holds is no repeat of a later block.
      if (isRepeat({ ...unit, node: undefined })) continue;
      if (this.known.has(unit.loc.start.offset)) continue;
      const isNew = this.old.file.systems.every((s) => s.id !== system.id);
      kept.push({ ...unit, node: undefined });
      const before = kept.length;
      for (const child of system.children) {
        const childUnit = unitOf(child, false);
        if (this.known.has(child.loc.start.offset)) continue;
        if (!isRepeat(childUnit)) kept.push(childUnit);
        // Added whole, the system would take the refused child with it.
        else if (isNew) this.repeats.add(system.loc.start.offset);
      }
      if (!this.repeats.has(system.loc.start.offset)) continue;
      kept.length = before;
      const child = system.children.find((c) => this.repeats.has(c.loc.start.offset))!;
      const name = keyOf(child.kind, child.id);
      this.refuse(unit.key, system.loc, `it holds ${name}, which is refused`);
    }
  }

  // ── Top-level blocks ──────────────────────────────────────────────────────

  private placeSystem(system: SystemNode): void {
    if (this.repeats.has(system.loc.start.offset)) return;
    const same = this.old.file.systems.filter((s) => s.id === system.id);
    const target = this.onlyOne("system", system, same);
    if (target) this.mergeSystem(target, system);
  }

  private placeNode(node: KrsNode): void {
    if (this.repeats.has(node.loc.start.offset)) return;
    const found: KrsNode[] = [];
    const walk = (nodes: readonly KrsNode[]) => {
      for (const n of nodes) {
        if (n.kind === node.kind && n.id === node.id && !this.isGone(n)) found.push(n);
        walk(n.children);
      }
    };
    for (const field of [...fieldsOf("merge"), ...fieldsOf("node")]) walk(this.old.file[field]);
    const target = this.onlyOne(node.kind, node, found);
    if (target) this.replaceNode(target, node);
  }

  private placeWhole(
    word: string,
    block: { id: string; loc: SourceRange },
    same: readonly { loc: SourceRange }[],
  ): void {
    if (this.repeats.has(block.loc.start.offset)) return;
    const target = this.onlyOne(word, block, same);
    if (target) this.replace(target, block);
  }

  /**
   * The one block of the file to change. Without any, the block is added at the
   * end; with several, or with one whose end is a guess, it is refused.
   */
  private onlyOne<T extends { loc: SourceRange }>(
    word: string,
    block: { id: string; loc: SourceRange },
    same: readonly T[],
  ): T | undefined {
    const key = keyOf(word, block.id);
    if (same.length === 0 && !this.homeless.has(block.loc.start.offset)) {
      this.append(this.span(this.input, block.loc));
      return undefined;
    }
    if (this.isHomeless(key, block.loc, same)) return undefined;
    return same[0];
  }

  /** Whether there is no one block of the file to change; if so, `key` is refused. */
  private isHomeless(
    key: string,
    loc: SourceRange,
    same: readonly { loc: SourceRange }[],
  ): boolean {
    const start = loc.start.offset;
    const why =
      this.homeless.get(start) ??
      (same.length > 1 ? times(same) : same[0] && this.whyUnsafe(same[0].loc));
    if (why === undefined) return false;
    this.homeless.set(start, why);
    this.refuse(key, loc, why);
    return true;
  }

  /**
   * Why the block at `loc` of the file cannot be edited: its end is a guess. A
   * misspelled keyword leaves its `}` to the block around it.
   */
  private whyUnsafe(loc: SourceRange): string | undefined {
    if (missesOpeningBrace(this.old.diagnostics, loc)) {
      return `the one in the file is missing a "{". Fix that first`;
    }
    const { offset: end } = loc.end;
    const { tokens } = this.old;
    let i = tokens.findIndex(
      (t) => t.type === TokenType.LeftBrace && t.loc.offset >= loc.start.offset,
    );
    if (i < 0 || tokens[i].loc.offset > end) return undefined;
    for (let depth = 0; i < tokens.length; i++) {
      if (tokens[i].type === TokenType.LeftBrace) depth++;
      else if (tokens[i].type === TokenType.RightBrace && --depth === 0) break;
    }
    // The end is at the `}`, or right after it.
    const close = tokens[i]?.loc.offset;
    if (close === end || close === end - 1) return undefined;
    return "the one in the file holds something that is not .krs. Fix that first";
  }

  private placeLegends(): void {
    const seen = new Set(this.old.file.legends.map(content));
    for (const legend of this.input.file.legends) {
      if (seen.has(content(legend))) continue;
      seen.add(content(legend));
      this.append(this.span(this.input, legend.loc));
    }
  }

  /** New imports go below the last one of the file, or open it. */
  private placeImports(): void {
    const seen = new Set([
      ...this.old.file.nodeImports.map(content),
      ...this.old.file.styleImports,
    ]);
    const added: Addition[] = [];
    const add = (key: string, span: Span) => {
      if (seen.has(key)) return;
      seen.add(key);
      added.push({ at: span.start, text: this.moved(withItsComments(this.input, span), "") });
    };
    for (const line of this.input.file.nodeImports) {
      add(content(line), importSpan(this.input, line));
    }
    styleImportSpans(this.input).forEach((s, i) => add(this.input.file.styleImports[i], s));
    if (added.length === 0) return;
    const text = inOrder(added).join("\n");
    const last = [
      ...styleImportSpans(this.old),
      ...this.old.file.nodeImports.map((line) => importSpan(this.old, line)),
    ].sort((a, b) => a.start - b.start);
    if (last.length > 0) this.insertBelow(last.at(-1)!.end, text, "");
    else this.edits.push({ start: 0, end: 0, text: `${text}\n\n` });
  }

  private append(span: Span): void {
    const whole = withItsComments(this.input, span);
    this.appended.push({ at: whole.start, text: this.moved(whole, "") });
  }

  private finishAppending(): void {
    if (this.appended.length === 0) return;
    const { source } = this.old;
    const text = inOrder(this.appended).join("\n\n");
    const end = source.length;
    this.edits.push({ start: end, end, text: `\n${text}${source.endsWith("\n") ? "\n" : ""}` });
  }

  // ── Nodes ─────────────────────────────────────────────────────────────────

  private replaceNode(target: KrsNode, node: KrsNode): void {
    if (target.kind === node.kind && KEEPS_CONTENT[node.kind] && !hasContent(node)) {
      this.mergeOwn(target, node);
    } else {
      this.replace(target, node);
    }
  }

  private replace(target: { loc: SourceRange }, block: { loc: SourceRange }): void {
    const span = this.span(this.old, target.loc);
    const from = this.span(this.input, block.loc);
    // The same text at another indent: the file keeps its own.
    const bare = (text: KrsText, { start, end }: Span) =>
      text.source.slice(start, end).replace(/\n[ \t]+/g, "\n");
    const isSame =
      content(target) === content(block) && bare(this.old, span) === bare(this.input, from);
    if (isSame) return;
    this.replaced.push(span);
    this.write(span, from);
  }

  private isGone(node: KrsNode): boolean {
    const { offset } = node.loc.start;
    return this.replaced.some((s) => s.start <= offset && offset < s.end);
  }

  private mergeSystem(target: SystemNode, system: SystemNode): void {
    const added: Addition[] = [];
    const indent = this.itemIndent(target);
    const add = (span: Span) => {
      const whole = withItsComments(this.input, span);
      added.push({ at: whole.start, text: this.moved(whole, indent) });
    };
    // Like TOP_LEVEL: a new field of a system has to say how it is merged.
    const merge: Record<keyof SystemNode, "own" | "identity" | (() => void)> = {
      children: () => this.mergeChildren(target, system, add),
      boundaries: () => this.mergeBoundaries(target, system, add),
      edges: () => this.mergeEdges(target, system, add),
      label: "own",
      tags: "own",
      annotations: "own",
      annotationParams: "own",
      facets: "own",
      properties: "own",
      id: "identity",
      kind: "identity",
      loc: "identity",
    };
    this.mergeOwn(target, system, () => {
      for (const step of Object.values(merge)) if (typeof step === "function") step();
      return added;
    });
  }

  private mergeChildren(target: SystemNode, system: SystemNode, add: (span: Span) => void): void {
    for (const child of system.children) {
      if (this.repeats.has(child.loc.start.offset)) continue;
      // Siblings have unique ids whatever their kind (S3).
      const same = target.children.filter((c) => c.id === child.id);
      if (same.length === 0) add(this.span(this.input, child.loc));
      else if (!this.isHomeless(keyOf(child.kind, child.id), child.loc, same)) {
        this.replaceNode(same[0], child);
      }
    }
  }

  private mergeBoundaries(target: SystemNode, system: SystemNode, add: (span: Span) => void): void {
    const seen = new Set<string>();
    for (const boundary of system.boundaries ?? []) {
      const key = keyOf("boundary", boundary.id);
      if (seen.has(key)) {
        this.refuse(key, boundary.loc, `the input already has it in system "${system.id}"`);
        continue;
      }
      seen.add(key);
      const same = (target.boundaries ?? []).filter((b: BoundaryBlock) => b.id === boundary.id);
      if (same.length === 1) this.replace(same[0], boundary);
      else if (same.length === 0) add(this.span(this.input, boundary.loc));
      else this.refuseMany(key, boundary.loc, same);
    }
  }

  // ── Edges ─────────────────────────────────────────────────────────────────

  private mergeEdges(target: SystemNode, system: SystemNode, add: (span: Span) => void): void {
    const ends = (e: KrsEdge) => {
      const path = e.toPath ?? [e.to];
      // `S.A` inside `system S` is the `A` beside the edge.
      const to = path.length > 1 && path[0] === system.id ? path.slice(1) : path;
      return JSON.stringify([e.from, e.kind, to]);
    };
    // What is written beside the ends; the parser derives the other fields.
    const rest = ({ label, tags, authorId, description, links, facets }: KrsEdge) => ({
      label,
      tags: tags.length > 0 ? tags : undefined,
      authorId,
      description,
      links,
      facets,
    });
    const whole = (e: KrsEdge) => ends(e) + content(rest(e));
    const incoming = [
      ...new Map([...system.edges].reverse().map((e) => [whole(e), e])).values(),
    ].sort((a, b) => a.loc.start.offset - b.loc.start.offset);
    const free = new Set(target.edges);
    // An edge the file already has is its own, before another one claims it.
    const changed = incoming.filter((edge) => {
      const same = [...free].find((f) => whole(f) === whole(edge));
      return !same || !free.delete(same);
    });
    const written = (e: KrsEdge) =>
      Object.entries(rest(e)).flatMap(([k, v]) => (v === undefined ? [] : [k]));
    // The edges the file ends up with in the places it has now.
    const placed = new Set(target.edges);
    const sameId = (edge: KrsEdge) =>
      target.edges.filter((f) => edge.authorId && f.authorId === edge.authorId);
    // An edge with the `#id` of one in the file takes it before a label does.
    const byIdFirst = changed.sort(
      (a, b) => Number(sameId(b).length > 0) - Number(sameId(a).length > 0),
    );
    for (const edge of byIdFirst.filter((e) => written(e).length > 0)) {
      const byId = sameId(edge);
      const byText = target.edges.filter(
        (f) => ends(f) === ends(edge) && f.label === edge.label && !(f.authorId && edge.authorId),
      );
      const matches = byId.length > 0 ? byId : byText;
      const same = matches.filter((f) => free.has(f));
      if (matches.some((f) => placed.has(f)) && written(edge).every((k) => k === "label")) {
        if (same.length > 0) free.delete(same[0]);
      } else if (same.length === 0) {
        add(edgeSpan(this.input, edge));
      } else if (same.length > 1) {
        const arrow = edge.kind === "async" ? "-->" : "->";
        this.refuseMany(`edge ${edge.from} ${arrow} ${edge.to}`, edge.loc, same);
      } else {
        free.delete(same[0]);
        placed.delete(same[0]);
        // Moved to other ends by its `#id`, it is new between them.
        if (ends(same[0]) === ends(edge)) placed.add(edge);
        this.write(edgeSpan(this.old, same[0]), edgeSpan(this.input, edge));
      }
    }
    // Only ends: any edge the file has between them says it. One this input adds
    // does not: both were written. Last, since one of the file may just have
    // gone, in the place of an edge with the same `#id`.
    for (const edge of changed.filter((e) => written(e).length === 0)) {
      if (![...placed].some((f) => ends(f) === ends(edge))) add(edgeSpan(this.input, edge));
    }
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Whether `unit` is, or holds, the block `key` names. */
function holds(unit: Unit, key: string): boolean {
  if (unit.key === key) return true;
  const inside = (nodes: readonly KrsNode[]): boolean =>
    nodes.some((n) => keyOf(n.kind, n.id) === key || inside(n.children));
  return unit.node !== undefined && inside(unit.node.children);
}

function hasContent(node: KrsNode): boolean {
  return node.children.length > 0 || node.edges.length > 0 || (node.boundaries ?? []).length > 0;
}

function importSpan({ tokens }: KrsText, { loc }: { loc: SourceRange }): Span {
  const last = tokens.find((t) => t.loc.offset === loc.end.offset)!;
  return { start: loc.start.offset, end: tokenEnd(last) };
}
