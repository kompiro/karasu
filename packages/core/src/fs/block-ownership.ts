import type { KrsFile, KrsNode } from "../types/ast.js";
import { copyForReopen } from "./merge-identity.js";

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
 *   boundaries it holds. A block a path import made only to put a node under it
 *   is a **place** and has none.
 * - what the block **stands for**: its body, and every declaration a path import
 *   went through to reach something under it.
 *
 * A node nothing was recorded for is as parsed: its own body, standing for
 * itself. One instance per `resolve()`.
 */
export class BlockOwnership {
  private ownerOf = new WeakMap<KrsNode, KrsFile>();
  private copyOf = new WeakMap<KrsNode, KrsNode>();
  /** `null` for a place. */
  private bodies = new WeakMap<KrsNode, KrsNode | null>();
  /**
   * Absent where the block stands for its body alone. One set serves every copy
   * of a block: {@link standFor} takes a set of its own before it adds to it.
   */
  private standings = new WeakMap<KrsNode, ReadonlySet<KrsNode>>();
  private ownStandings = new WeakMap<KrsNode, Set<KrsNode>>();
  /** A completed service: the declaration first completed, never an earlier completion of it. */
  private completes = new WeakMap<KrsNode, KrsNode>();
  /** The blocks already merged into each block, so one arriving again costs nothing. */
  private merged = new WeakMap<KrsNode, WeakSet<KrsNode>>();
  /** The declarations already reported as colliding under each parent. */
  private collisions = new WeakMap<KrsNode, WeakSet<KrsNode>>();

  /** `onCopy` carries what the resolver records per node over to the copy. */
  constructor(private readonly onCopy: (copy: KrsNode, source: KrsNode) => void) {}

  /** The declaration whose body `node` holds; `undefined` for a place. */
  bodyOf(node: KrsNode): KrsNode | undefined {
    const body = this.bodies.get(node);
    return body === null ? undefined : (body ?? node);
  }

  /** Every declaration `node` stands for. */
  declarationsOf(node: KrsNode): Iterable<KrsNode> {
    return this.standings.get(node) ?? [this.bodyOf(node) ?? node];
  }

  standsFor(node: KrsNode, declaration: KrsNode): boolean {
    const standing = this.standings.get(node);
    return standing ? standing.has(declaration) : (this.bodyOf(node) ?? node) === declaration;
  }

  /** `node`, whose body is recorded, stands for what `source` does. */
  private inheritStanding(node: KrsNode, source: KrsNode): void {
    const standing = this.standings.get(source);
    if (standing) this.standings.set(node, standing);
    else if (this.bodyOf(node) !== this.bodyOf(source)) {
      this.standings.set(node, new Set(this.declarationsOf(source)));
    }
  }

  /** `place` was made by `owner`'s merge, from `declaration`, to put a node under it. */
  recordPlace(owner: KrsFile, place: KrsNode, declaration: KrsNode): void {
    this.ownerOf.set(place, owner);
    this.bodies.set(place, null);
    this.inheritStanding(place, declaration);
    this.onCopy(place, declaration);
  }

  /**
   * `completed` is `held`, a service in a system, with its body from
   * `definition`. What `held` had is replaced, so only the declaration first
   * completed is kept: two versions of one service are told apart by it, and it
   * says nothing new when it arrives again.
   *
   * `completed` holds the definition's own arrays, so `owner` does not own it:
   * the first write has to copy it like any other block of another file.
   *
   * Nothing links to the completion it replaces: one import statement can name
   * a service any number of times, and a chain would keep every one of them.
   */
  recordCompletion(completed: KrsNode, held: KrsNode, definition: KrsNode): void {
    this.bodies.set(completed, this.bodyOf(definition) ?? null);
    this.copyOf.set(completed, definition);
    this.inheritStanding(completed, definition);
    this.completes.set(completed, this.lineageOf(held));
    this.onCopy(completed, definition);
  }

  /** `block`, an entry of `list`, as a block `owner`'s merge may write into. */
  writable<T extends KrsNode>(owner: KrsFile, list: T[], block: T): T {
    if (this.ownerOf.get(block) === owner) return block;
    const copy = copyForReopen(block);
    this.bodies.set(copy, this.bodyOf(block) ?? null);
    this.replace(owner, list, block, copy);
    this.onCopy(copy, block);
    return copy;
  }

  /**
   * `place`, an entry of `list`, with the body of `incoming`: everything
   * `incoming` says about itself, over the children `place` has. The children of
   * `incoming` are the caller's to add.
   */
  fill<T extends KrsNode>(owner: KrsFile, list: T[], place: T, incoming: T): T {
    const filled = { ...copyForReopen(incoming), children: [...place.children] } as T;
    this.bodies.set(filled, this.bodyOf(incoming) ?? null);
    this.replace(owner, list, place, filled);
    this.onCopy(filled, incoming);
    const reported = this.collisions.get(place);
    if (reported && this.ownerOf.get(place) === owner) this.collisions.set(filled, reported);
    return filled;
  }

  private replace<T extends KrsNode>(owner: KrsFile, list: T[], block: T, by: T): void {
    this.ownerOf.set(by, owner);
    this.copyOf.set(by, block);
    this.inheritStanding(by, block);
    const completes = this.completes.get(block);
    if (completes) this.completes.set(by, completes);
    list[list.indexOf(block)] = by;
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
   * - `fill`: `held` has no body, and takes `incoming`'s
   * - `same`: one declaration's body in both
   * - `keep`: `incoming` has no body, and only brings children
   * - `collide`: the bodies of two declarations
   */
  compare(held: KrsNode, incoming: KrsNode): "fill" | "same" | "keep" | "collide" {
    const [a, b] = [this.bodyOf(held), this.bodyOf(incoming)];
    if (a !== undefined && a === b) return "same";
    if (b === undefined || this.isCompletedIn(incoming, b, held)) return "keep";
    if (a === undefined || this.isCompletedIn(held, a, incoming)) return "fill";
    return "collide";
  }

  /**
   * Whether `body`, all that `node` holds of its own, is a service declared
   * without content that `other` already stands for or completes. A service
   * without content that `other` knows nothing of still counts as a body, also
   * when the parts added to `node` came out of `other` (#4045): filling it has
   * to keep the tags it was given.
   */
  private isCompletedIn(node: KrsNode, body: KrsNode, other: KrsNode): boolean {
    return (
      node.kind === other.kind &&
      isBodiless(body) &&
      (this.completes.get(other) === body || this.standsFor(other, body))
    );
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
   * Whether the two are versions of one service, whatever definition has
   * replaced its body since.
   */
  sameLineage(held: KrsNode, incoming: KrsNode): boolean {
    return this.lineageOf(held) === this.lineageOf(incoming);
  }

  private lineageOf(node: KrsNode): KrsNode {
    return this.completes.get(node) ?? this.bodyOf(node) ?? node;
  }

  /**
   * Finds the position, among the children `parent` has now, of the child that a
   * given node arrives as: the same declaration first, then the first child with
   * its id. Ids are unique among siblings whatever their kind, so the id alone
   * decides unless a file already broke that rule. `add` takes in a child put at
   * the end since.
   */
  childFinder(parent: KrsNode): {
    find: (child: KrsNode) => number | undefined;
    add: (child: KrsNode) => void;
  } {
    const byBody = new Map<KrsNode, number>();
    const byId = new Map<string, number>();
    let known = 0;
    const add = (child: KrsNode) => {
      const body = this.bodyOf(child);
      if (body && !byBody.has(body)) byBody.set(body, known);
      if (!byId.has(child.id)) byId.set(child.id, known);
      known++;
    };
    parent.children.forEach(add);
    const find = (child: KrsNode) => {
      const body = this.bodyOf(child);
      return (body && byBody.get(body)) ?? byId.get(child.id);
    };
    return { find, add };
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
export function isBodiless(declaration: KrsNode): boolean {
  return (
    declaration.kind === "service" &&
    declaration.children.length === 0 &&
    declaration.edges.length === 0 &&
    !declaration.boundaries?.length
  );
}
