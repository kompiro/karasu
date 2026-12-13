import type { KrsFile, KrsNode } from "../types/ast.js";

/**
 * What the services declared without content that arrived whole at a node say of
 * it. Such a declaration is no body (ADR-412), so a node can have any number of
 * them, with or without one.
 *
 * A record refers to those it puts together instead of listing the declarations:
 * every copy of a service, in each system of each file, can have one of its own,
 * and a list in each would multiply.
 */
export interface Naming {
  /** The declaration itself, or the block the record was made for: only its own may be added to. */
  of: KrsNode;
  /** The records put together here. Absent where `of` is the declaration itself. */
  readonly from?: Set<Naming>;
  /** Whether one of them gave the node's tags, and its annotations. */
  tags: boolean;
  annotations: boolean;
  /** {@link BlockOwnership.facetsOf}, by body. One record serves many copies of a node. */
  facets?: Map<KrsNode | undefined, string[] | undefined>;
}

/**
 * Which merged file each block belongs to, and whose body each block holds.
 *
 * Every file's merge result is cached and shared by all its importers, and an
 * imported block lands as the same object. Writing a reopen into it would
 * change what every other import of that file sees, so a merge asks for the
 * {@link writable} form first: the block itself when this merge made it,
 * otherwise a copy put in its place (#3847).
 *
 * Two files can therefore hold different objects for one declaration, and both
 * can reach a third file. What tells those apart from two declarations sharing
 * an id is the record kept here (#4048):
 *
 * - the **body** of a block: the one declaration whose children, edges and
 *   boundaries it holds. Two kinds of block have none: a **place**, which a path
 *   import made only to put a node under it, and a `service` that only
 *   declarations without content have reached (ADR-412).
 * - what the block **stands for**: its body, and every declaration with content
 *   a path import went through to reach something under it.
 * - its {@link Naming}: the declarations without content that arrived at it.
 *
 * A node nothing was recorded for is as parsed. One instance per `resolve()`.
 */
export class BlockOwnership {
  private ownerOf = new WeakMap<KrsNode, KrsFile>();
  private copyOf = new WeakMap<KrsNode, KrsNode>();
  /** Blocks of their owner's whose lists are still another file's, or a declaration's. */
  private borrowing = new WeakSet<KrsNode>();
  /** `null` where the block has none. */
  private bodies = new WeakMap<KrsNode, KrsNode | null>();
  /**
   * Absent where the block stands for its body alone. One set serves every copy
   * of a block: {@link standFor} takes a set of its own before it adds to it.
   */
  private standings = new WeakMap<KrsNode, ReadonlySet<KrsNode>>();
  private ownStandings = new WeakMap<KrsNode, Set<KrsNode>>();
  private namings = new WeakMap<KrsNode, Naming>();
  /** A service whose body a definition replaced (#4044): the body it had first. */
  private replaced = new WeakMap<KrsNode, KrsNode>();
  /** What each place for a service was made from, whose facets it shows. */
  private placeFor = new WeakMap<KrsNode, KrsNode>();
  /** The answers of {@link shareNaming}, kept until the first record is added to. */
  private sharing = new WeakMap<Naming, WeakMap<Naming, boolean>>();
  /** The declarations behind a record that others were put together from. */
  private declarationsBehind = new WeakMap<Naming, ReadonlySet<KrsNode>>();
  /** The blocks already merged into each block, so one arriving again costs nothing. */
  private merged = new WeakMap<KrsNode, WeakSet<KrsNode>>();
  /** The declarations already reported as colliding under each parent. */
  private collisions = new WeakMap<KrsNode, WeakSet<KrsNode>>();

  /** `onCopy` carries what the resolver records per node over to the copy. */
  constructor(private readonly onCopy: (copy: KrsNode, source: KrsNode) => void) {}

  /** The declaration whose body `node` holds, if it has one. */
  bodyOf(node: KrsNode): KrsNode | undefined {
    const body = this.bodies.get(node);
    if (body !== undefined) return body ?? undefined;
    return isBodiless(node) ? undefined : node;
  }

  /** Every declaration with content `node` stands for. */
  declarationsOf(node: KrsNode): Iterable<KrsNode> {
    const standing = this.standings.get(node);
    if (standing) return standing;
    const body = this.bodyOf(node);
    return body ? [body] : [];
  }

  standsFor(node: KrsNode, declaration: KrsNode): boolean {
    const standing = this.standings.get(node);
    return standing ? standing.has(declaration) : this.bodyOf(node) === declaration;
  }

  /** `undefined` where no declaration without content arrived at `node`. */
  namingOf(node: KrsNode): Naming | undefined {
    const known = this.namings.get(node);
    if (known || this.bodies.has(node) || !isBodiless(node)) return known;
    const naming: Naming = {
      of: node,
      tags: node.tags.length > 0,
      annotations: node.annotations.length > 0,
    };
    this.namings.set(node, naming);
    return naming;
  }

  /** Whether a declaration of `node` arrived, and not only parts of one. */
  private isDeclared(node: KrsNode): boolean {
    return this.bodyOf(node) !== undefined || this.namingOf(node) !== undefined;
  }

  /** `node`, whose body is recorded, stands for what `source` does. */
  private inheritStanding(node: KrsNode, source: KrsNode): void {
    const standing = this.standings.get(source);
    const body = this.bodyOf(source);
    if (standing) this.standings.set(node, standing);
    else if (body && body !== this.bodyOf(node)) this.standings.set(node, new Set([body]));
  }

  /** `place` was made by `owner`'s merge, from `declaration`, to put a node under it. */
  recordPlace(owner: KrsFile, place: KrsNode, declaration: KrsNode): void {
    this.ownerOf.set(place, owner);
    this.bodies.set(place, null);
    if (declaration.kind === "service") this.placeFor.set(place, declaration);
    this.inheritStanding(place, declaration);
    this.onCopy(place, declaration);
  }

  /**
   * `block`, an entry of `list`, as a block of `owner`'s merge. What it says of
   * itself may be set; its lists and its properties may not be written into.
   *
   * Here and below, `at` is the position of the block where the caller knows it.
   */
  restatable<T extends KrsNode>(owner: KrsFile, list: T[], block: T, at?: number): T {
    if (this.ownerOf.get(block) === owner) return block;
    const copy = { ...block };
    this.bodies.set(copy, this.bodyOf(block) ?? null);
    this.replace(owner, list, block, copy, at);
    this.onCopy(copy, block);
    return copy;
  }

  /** `block`, an entry of `list`, as a block `owner`'s merge may write into. */
  writable<T extends KrsNode>(owner: KrsFile, list: T[], block: T, at?: number): T {
    const own = this.restatable(owner, list, block, at);
    if (this.borrowing.delete(own)) {
      own.properties = { ...own.properties };
      own.children = [...own.children];
      own.edges = [...own.edges];
      if (own.boundaries) own.boundaries = [...own.boundaries];
    }
    return own;
  }

  /**
   * `held`, an entry of `list`, with the body of `incoming`: everything
   * `incoming` says about itself, over the children `held` has. Where `held` has
   * none, it takes the list of `incoming` as it is, so a definition many systems
   * name is not copied into each; otherwise the children of `incoming` are the
   * caller's to add.
   */
  fill<T extends KrsNode>(owner: KrsFile, list: T[], held: T, incoming: T, at?: number): T {
    const filled = { ...incoming };
    this.bodies.set(filled, this.bodyOf(incoming) ?? null);
    this.replace(owner, list, held, filled, at);
    this.onCopy(filled, incoming);
    const replaced = this.replaced.get(incoming);
    if (replaced && !this.replaced.has(filled)) this.replaced.set(filled, replaced);
    const reported = this.collisions.get(held);
    if (reported && this.ownerOf.get(held) === owner) this.collisions.set(filled, reported);
    if (held.children.length > 0) this.writable(owner, list, filled).children = [...held.children];
    return filled;
  }

  /**
   * `held`, a service in a system with a body of its own, with the one of
   * `definition` in its place (#4044). The body it had first is kept: two
   * versions of one service are told apart by it.
   *
   * Nothing links to the block this replaces: one import statement can name a
   * service any number of times, and a chain would keep every one of them.
   */
  replaceBody(owner: KrsFile, list: KrsNode[], held: KrsNode, definition: KrsNode): KrsNode {
    const completed = { ...definition };
    this.bodies.set(completed, this.bodyOf(definition) ?? null);
    this.takePosition(owner, list, held, completed);
    this.copyOf.set(completed, definition);
    this.inheritStanding(completed, definition);
    const first = this.replaced.get(held) ?? this.bodyOf(held);
    if (first) this.replaced.set(completed, first);
    this.onCopy(completed, definition);
    return completed;
  }

  /** `by`, a copy made for it, takes the position of `block` and what is recorded of it. */
  private replace<T extends KrsNode>(
    owner: KrsFile,
    list: T[],
    block: T,
    by: T,
    at?: number,
  ): void {
    this.takePosition(owner, list, block, by, at);
    this.copyOf.set(by, block);
    this.inheritStanding(by, block);
    const replaced = this.replaced.get(block);
    if (replaced) this.replaced.set(by, replaced);
    const placeFor = this.placeFor.get(block);
    if (placeFor) this.placeFor.set(by, placeFor);
  }

  /** The same, taking over only what any node at that position is named by. */
  private takePosition<T extends KrsNode>(
    owner: KrsFile,
    list: T[],
    block: T,
    by: T,
    at = list.indexOf(block),
  ): void {
    this.ownerOf.set(by, owner);
    this.borrowing.add(by);
    const naming = this.namingOf(block);
    if (naming) this.namings.set(by, naming);
    // A record this merge made moves along. Wrapped in another for every block
    // that comes and goes at one position, none of them would ever be let go.
    if (naming?.from && naming.of === block && this.ownerOf.get(block) === owner) naming.of = by;
    list[at] = by;
  }

  /** The declarations without content that arrived at `other` have arrived at `block` too. */
  addNaming(block: KrsNode, other: Naming): void {
    const known = this.namings.get(block);
    if (known === undefined) this.namings.set(block, other);
    if (known === undefined || known === other || known.from?.has(other)) return;
    const tags = known.tags || other.tags;
    const annotations = known.annotations || other.annotations;
    if (known.of === block && known.from) {
      known.from.add(other);
      Object.assign(known, { tags, annotations });
      this.sharing.delete(known);
    } else {
      this.namings.set(block, { of: block, from: new Set([known, other]), tags, annotations });
    }
  }

  /**
   * The facets of the service `node`: those of its body and of every declaration
   * without content that arrived at it, or, for a place, those of what it was
   * made from. Asked once nothing more arrives, and only of the model that is
   * shown: one long list can be behind every service of every file.
   */
  facetsOf(node: KrsNode): string[] | undefined {
    let source: KrsNode | undefined = node;
    while (source && !this.isDeclared(source)) source = this.placeFor.get(source);
    if (!source) return node.facets;
    const body = this.bodyOf(source);
    const naming = this.namingOf(source);
    if (!naming) return body?.facets;
    const facets = (naming.facets ??= new Map());
    if (!facets.has(body)) {
      const lists = [...declarationsIn(naming), ...(body ? [body] : [])].flatMap((d) =>
        d.facets?.length ? [d.facets] : [],
      );
      facets.set(body, lists.length > 1 ? [...new Set(lists.flat())] : lists[0]);
    }
    return facets.get(body);
  }

  /** `block`, writable, now also stands for what `other` stands for. */
  standFor(block: KrsNode, other: KrsNode): void {
    if (this.standings.has(block) && this.standings.get(block) === this.standings.get(other))
      return;
    for (const declaration of this.declarationsOf(other)) {
      if (this.standsFor(block, declaration)) continue;
      const standing = this.ownStandings.get(block) ?? new Set(this.declarationsOf(block));
      this.ownStandings.set(block, standing);
      this.standings.set(block, standing.add(declaration));
    }
  }

  /** `incoming` was merged into `block`, writable, or reported where it could not be. */
  markMerged(block: KrsNode, incoming: KrsNode): void {
    const merged = this.merged.get(block);
    if (merged) merged.add(incoming);
    else this.merged.set(block, new WeakSet([incoming]));
  }

  /**
   * Whether `block` is `other`, a copy of it (of a copy…), or had it merged in.
   * A block is never written into once copied: only its owner writes, and that
   * file's merge is finished before another file can hold the block.
   */
  includes(block: KrsNode, other: KrsNode): boolean {
    for (let n: KrsNode | undefined = block; n !== undefined; n = this.copyOf.get(n)) {
      if (n === other || this.merged.get(n)?.has(other)) return true;
    }
    return false;
  }

  /**
   * Whether `block` is `other` or a copy of it (of a copy…), so it can take
   * `other`'s position. One that only had `other` merged in cannot: it has the
   * label and the tags of another declaration.
   */
  isCopyOf(block: KrsNode, other: KrsNode): boolean {
    for (let n: KrsNode | undefined = block; n !== undefined; n = this.copyOf.get(n)) {
      if (n === other) return true;
    }
    return false;
  }

  /**
   * What `held` and `incoming`, two nodes of one kind at one id, make together:
   *
   * - `fill`: `held` has no body and takes `incoming`'s, or is a place that the
   *   declaration of a service without content reaches
   * - `same`: one declaration's body in both
   * - `keep`: `incoming` has no body, and only brings children
   * - `collide`: the bodies of two declarations
   */
  compare(held: KrsNode, incoming: KrsNode): "fill" | "same" | "keep" | "collide" {
    const [a, b] = [this.bodyOf(held), this.bodyOf(incoming)];
    if (a !== undefined && b !== undefined) return a === b ? "same" : "collide";
    if (b !== undefined) return "fill";
    return !this.isDeclared(held) && this.isDeclared(incoming) ? "fill" : "keep";
  }

  /** Whether some declaration is behind both, so meeting is not a redeclaration. */
  shareDeclaration(a: KrsNode, b: KrsNode): boolean {
    const sizeOf = (node: KrsNode) => this.standings.get(node)?.size ?? 1;
    const [few, many] = sizeOf(a) <= sizeOf(b) ? [a, b] : [b, a];
    for (const declaration of this.declarationsOf(few)) {
      if (this.standsFor(many, declaration)) return true;
    }
    return false;
  }

  /**
   * Whether the two, which collide, are versions of one service: two files each
   * gave a definition to one declaration without content, or put one over the
   * same body.
   */
  sameLineage(held: KrsNode, incoming: KrsNode): boolean {
    const first = (node: KrsNode) => this.replaced.get(node) ?? this.bodyOf(node);
    return first(held) === first(incoming) || this.shareNaming(held, incoming);
  }

  /** Whether one declaration without content arrived at both. */
  private shareNaming(one: KrsNode, other: KrsNode): boolean {
    const [a, b] = [this.namingOf(one), this.namingOf(other)];
    if (!a || !b) return false;
    const answers = this.sharing.get(a) ?? new WeakMap<Naming, boolean>();
    this.sharing.set(a, answers);
    let shared = answers.get(b);
    if (shared === undefined) {
      shared = a === b || this.haveCommonPart(a, b);
      answers.set(b, shared);
    }
    return shared;
  }

  /**
   * Compared part by part: a service of every system of every file can have a
   * record of its own, and what those have in common is the long parts.
   */
  private haveCommonPart(a: Naming, b: Naming): boolean {
    const others = [...(b.from ?? [b])];
    for (const part of a.from ?? [a]) {
      for (const other of others) {
        if (part === other) return true;
        if (!part.from && !other.from) continue;
        const [x, y] = [this.behind(part), this.behind(other)];
        const [few, many] = x.size <= y.size ? [x, y] : [y, x];
        for (const declaration of few) if (many.has(declaration)) return true;
      }
    }
    return false;
  }

  private behind(part: Naming): ReadonlySet<KrsNode> {
    const declarations = this.declarationsBehind.get(part) ?? new Set(declarationsIn(part));
    this.declarationsBehind.set(part, declarations);
    return declarations;
  }

  /**
   * Finds the position, among the children `parent` has now, of the child that a
   * given node arrives as: the same declaration first, then the first child with
   * its id. Ids are unique among siblings whatever their kind, so the id alone
   * decides unless a file already broke that rule.
   */
  childFinder(parent: KrsNode): (child: KrsNode) => number | undefined {
    const byBody = new Map<KrsNode, number>();
    const byId = new Map<string, number>();
    const services = new Map<string, number>();
    parent.children.forEach((child, i) => {
      const body = this.bodyOf(child);
      if (body && !byBody.has(body)) byBody.set(body, i);
      if (!byId.has(child.id)) byId.set(child.id, i);
      if (child.kind === "service" && !services.has(child.id)) services.set(child.id, i);
    });
    return (child) => {
      const body = this.bodyOf(child);
      const found = (body && byBody.get(body)) ?? byId.get(child.id);
      // A named import can put two kinds at one id (#4044). The service there is
      // the same declaration where one without content is behind both.
      const service = child.kind === "service" ? services.get(child.id) : undefined;
      if (found === undefined || service === undefined) return found;
      const another = parent.children[found].kind !== "service";
      return another && this.shareNaming(parent.children[service], child) ? service : found;
    };
  }

  /**
   * Whether `incoming` colliding under `parent` is news, so a repeated import
   * reports it once. `parent` is the merging file's own block, which keeps the
   * same collision in another system or another file apart.
   */
  isNewCollision(parent: KrsNode, incoming: KrsNode): boolean {
    const declaration = this.bodyOf(incoming) ?? incoming;
    const known = this.collisions.get(parent) ?? new WeakSet<KrsNode>();
    if (known.has(declaration)) return false;
    this.collisions.set(parent, known.add(declaration));
    return true;
  }
}

/**
 * A `service` declared without children, edges or boundaries: "defined
 * elsewhere" (ADR-412). Asked of a declaration, never of a merged node: what a
 * path import added under a service is not its content.
 */
function isBodiless(declaration: KrsNode): boolean {
  return (
    declaration.kind === "service" &&
    declaration.children.length === 0 &&
    declaration.edges.length === 0 &&
    !declaration.boundaries?.length
  );
}

/** The declarations without content behind `naming`, each once. */
function* declarationsIn(naming: Naming): Iterable<KrsNode> {
  const seen = new Set([naming]);
  for (const record of seen) {
    if (!record.from) yield record.of;
    for (const part of record.from ?? []) seen.add(part);
  }
}
