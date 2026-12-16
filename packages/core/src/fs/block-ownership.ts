import type { KrsFile, KrsNode } from "../types/ast.js";

/**
 * What the services declared without content that arrived whole at a node say of
 * it. Such a declaration is no body (ADR-412), so a node can have any number of
 * them, with or without one.
 *
 * They are not listed. Every copy of a service, in each system of each file, can
 * have a record of its own, and a list in each would multiply.
 */
export interface Naming {
  /** The declaration itself, or the block the record was made for: only its own may be added to. */
  of: KrsNode;
  /** The first of them. */
  readonly first: KrsNode;
  /** Those of the records put together here that have facets. Absent on a declaration's own. */
  readonly from?: Set<Naming>;
  /** Whether one of them is written in a `system`, which so declares the service itself. */
  inSystem: boolean;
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
  /** Declarations without content that met at one node, each linked towards the same one. */
  private metWith = new WeakMap<KrsNode, KrsNode>();
  /** A service whose body a definition replaced (#4044): the body it had first. */
  private replaced = new WeakMap<KrsNode, KrsNode>();
  /** What each place for a service was made from, whose facets it shows. */
  private placeFor = new WeakMap<KrsNode, KrsNode>();
  /** The blocks already merged into each block, so one arriving again costs nothing. */
  private merged = new WeakMap<KrsNode, WeakSet<KrsNode>>();
  /** The declarations already reported as colliding under each parent. */
  private collisions = new WeakMap<KrsNode, WeakSet<KrsNode>>();
  /** For {@link declarationKey}. */
  private numbers = new WeakMap<KrsNode, number>();
  private nextNumber = 0;
  private standingKeys = new WeakMap<ReadonlySet<KrsNode>, string>();
  /** The services written in a `system`. */
  private writtenInSystem = new WeakSet<KrsNode>();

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

  /** `file` as parsed. Before any of its blocks is merged. */
  recordDeclarations(file: KrsFile): void {
    for (const { children } of file.systems) for (const c of children) this.writtenInSystem.add(c);
  }

  /** `undefined` where no declaration without content arrived at `node`. */
  namingOf(node: KrsNode): Naming | undefined {
    const known = this.namings.get(node);
    if (known || this.bodies.has(node) || !isBodiless(node)) return known;
    const naming: Naming = {
      of: node,
      first: node,
      inSystem: this.writtenInSystem.has(node),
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

  /**
   * Whether `node` is a declaration without content, as parsed. Merging one again
   * changes nothing, so there is no need to look for it in what `includes` walks:
   * a long chain of files, each with very many of these, would walk it for each.
   */
  isBareDeclaration(node: KrsNode): boolean {
    return !this.bodies.has(node) && isBodiless(node);
  }

  /** The declarations without content that arrived at `other` have arrived at `block` too. */
  addNaming(block: KrsNode, other: Naming): void {
    const known = this.namings.get(block);
    if (known === undefined) this.namings.set(block, other);
    if (known === undefined || !this.meet(known, other)) return;
    let own = known;
    if (known.of !== block || !known.from) {
      own = {
        ...known,
        of: block,
        from: new Set(hasFacets(known) ? [known] : []),
        facets: undefined,
      };
      this.namings.set(block, own);
    }
    if (hasFacets(other)) own.from?.add(other);
    own.inSystem ||= other.inSystem;
    own.tags ||= other.tags;
    own.annotations ||= other.annotations;
  }

  /**
   * Whether `incoming` is a declaration without content, and one that arrived at
   * `held` before has every tag, annotation and facet it could give. There can be
   * very many of those, and they can arrive again in every file, so `held` is not
   * even copied for one.
   */
  saysNothingNew(held: KrsNode, incoming: KrsNode): boolean {
    if (incoming.children.length > 0 || this.bodyOf(incoming)) return false;
    const [mine, theirs] = [this.namingOf(held), this.namingOf(incoming)];
    return mine !== undefined && theirs !== undefined && !this.meet(mine, theirs);
  }

  /**
   * Both arrived at one node, so they declare one service: whichever of them came
   * first, {@link sameLineage} finds it. Whether `other` adds anything to `known`.
   */
  private meet(known: Naming, other: Naming): boolean {
    const [a, b] = [this.lineageOf(known), this.lineageOf(other)];
    if (a !== b) this.metWith.set(b, a);
    return addsTo(known, other);
  }

  private lineageOf(naming: Naming): KrsNode {
    let node = naming.first;
    for (let next = this.metWith.get(node); next; next = this.metWith.get(node)) {
      // Halves the way for the next one that asks: very many can be linked.
      const after = this.metWith.get(next);
      if (after) this.metWith.set(node, after);
      node = after ?? next;
    }
    return node;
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
   * The same for two blocks that are one declaration a merge put at two places,
   * each with a copy of its own. Two systems that each declare the service
   * themselves are two declarations, also where one definition completes both.
   * So are two whose content a second definition replaced: the warning is the only
   * sign of that until #4044.
   *
   * Nothing here may depend on what arrived first: the order of two imports does
   * not decide whether there is a warning.
   *
   * A key, so that very many blocks with one id need not be compared in pairs.
   */
  declarationKey(node: KrsNode): unknown {
    const [body, naming] = [this.bodyOf(node), this.namingOf(node)];
    if (naming?.inSystem || this.replaced.has(node) || (!body && !naming)) return node;
    return body ? this.numberOf(body) : this.standingKey(this.standings.get(node));
  }

  /** Very many copies can have one set. Asked once nothing more is added to it. */
  private standingKey(standing: ReadonlySet<KrsNode> | undefined): string {
    if (!standing) return "parts";
    const known = this.standingKeys.get(standing);
    if (known) return known;
    const numbers = [...standing].map((d) => this.numberOf(d)).sort((a, b) => a - b);
    const key = `parts ${numbers.join()}`;
    this.standingKeys.set(standing, key);
    return key;
  }

  private numberOf(declaration: KrsNode): number {
    const number = this.numbers.get(declaration) ?? this.nextNumber++;
    this.numbers.set(declaration, number);
    return number;
  }

  /**
   * Whether the two, which collide, are versions of one service: two files each
   * gave a definition to one declaration without content, or put one over the
   * same body.
   */
  sameLineage(held: KrsNode, incoming: KrsNode): boolean {
    const body = (node: KrsNode) => this.replaced.get(node) ?? this.bodyOf(node);
    if (body(held) === body(incoming)) return true;
    const [mine, theirs] = [this.namingOf(held), this.namingOf(incoming)];
    return !!mine && !!theirs && this.lineageOf(mine) === this.lineageOf(theirs);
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
      // A named import can put two kinds at one id (#4044). A service without
      // content has no body to be found by, but can be the one already there.
      const service = child.kind === "service" ? services.get(child.id) : undefined;
      if (found === undefined || service === undefined) return found;
      if (parent.children[found].kind === "service") return found;
      const held = parent.children[service];
      return this.includes(held, child) || this.isCopyOf(child, held) ? service : found;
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

function hasFacets(naming: Naming): boolean {
  return naming.from ? naming.from.size > 0 : (naming.of.facets?.length ?? 0) > 0;
}

/** Whether `other` says something of a service, see {@link Naming}, that `known` does not. */
function addsTo(known: Naming, other: Naming): boolean {
  if (known === other) return false;
  return (
    (other.inSystem && !known.inSystem) ||
    (other.tags && !known.tags) ||
    (other.annotations && !known.annotations) ||
    (hasFacets(other) && !known.from?.has(other))
  );
}

/** The declarations without content behind `naming`, each once, as they arrived. */
function* declarationsIn(naming: Naming): Iterable<KrsNode> {
  const seen = new Set<Naming>();
  const stack = [naming];
  for (let record = stack.pop(); record; record = stack.pop()) {
    if (seen.has(record)) continue;
    seen.add(record);
    // One by one: spread into one call, very many of them exhaust the stack.
    if (record.from) for (const part of [...record.from].reverse()) stack.push(part);
    else yield record.of;
  }
}
