import type { KrsFile, KrsNode } from "../types/ast.js";
import { topLevelHomes } from "./merge-identity.js";
import { Twins, type Twin } from "./twins.js";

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
 * The `label` and `description` the declarations without content that arrived
 * at a block write, each the first that has one (#3720). Kept apart from
 * {@link Naming}, which says whether a block is declared at all: a place can
 * carry these and stay a place. Never written into, so one serves many blocks.
 */
export interface StubTexts {
  readonly label?: string;
  readonly description?: string;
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
  private stubTexts = new WeakMap<KrsNode, StubTexts>();
  /** What each place for a service was made from, whose facets it shows. */
  private placeFor = new WeakMap<KrsNode, KrsNode>();
  /** The blocks already merged into each block, so one arriving again costs nothing. */
  private merged = new WeakMap<KrsNode, Set<KrsNode>>();
  /** The declarations already reported as colliding under each parent. */
  private collisions = new WeakMap<KrsNode, WeakSet<KrsNode>>();
  /** For {@link declarationKey}. */
  private numbers = new WeakMap<KrsNode, number>();
  private nextNumber = 0;
  private standingKeys = new WeakMap<ReadonlySet<KrsNode>, string>();
  /** The services written in a `system`. */
  private writtenInSystem = new WeakSet<KrsNode>();
  /** One for each declaration whose id its block declares again, and for its copies. */
  private twins = new WeakMap<KrsNode, Twin>();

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
    const walk = (block: KrsNode): void => {
      const first = new Map<string, KrsNode>();
      for (const child of block.children) {
        const other = first.get(child.id);
        if (!other) first.set(child.id, child);
        else {
          const { siblings } = this.twins.get(other) ?? { siblings: new Twins() };
          if (!this.twins.has(other)) this.twins.set(other, { siblings });
          this.twins.set(child, { siblings });
        }
        walk(child);
      }
    };
    for (const roots of topLevelHomes(file).values()) roots.forEach(walk);
  }

  /** `node` is a copy of `source`, or a place for it. */
  private inheritTwin(node: KrsNode, source: KrsNode): void {
    const twin = this.twins.get(source);
    if (twin) this.twins.set(node, twin);
  }

  /** Whether the body of `node` is one a file writes in a `system`. */
  isDefinedInSystem(node: KrsNode): boolean {
    const body = this.bodyOf(node);
    return body !== undefined && this.writtenInSystem.has(body);
  }

  /** `undefined` where no declaration without content arrived at `node`. */
  namingOf(node: KrsNode): Naming | undefined {
    const known = this.namings.get(node);
    if (known || this.bodies.has(node) || !isBodiless(node)) return known;
    const naming: Naming = {
      of: node,
      inSystem: this.writtenInSystem.has(node),
      tags: node.tags.length > 0,
      annotations: node.annotations.length > 0,
    };
    this.namings.set(node, naming);
    return naming;
  }

  /** `undefined` where no declaration without content that writes either arrived at `node`. */
  stubTextsOf(node: KrsNode): StubTexts | undefined {
    const known = this.stubTexts.get(node);
    if (known || this.bodies.has(node) || !isBodiless(node)) return known;
    const { label, properties } = node;
    if (label === undefined && properties.description === undefined) return undefined;
    const texts: StubTexts = { label, description: properties.description };
    this.stubTexts.set(node, texts);
    return texts;
  }

  /** What the declarations without content behind `other` write has arrived at `block` too. */
  addStubTexts(block: KrsNode, other: KrsNode): void {
    const theirs = this.stubTextsOf(other);
    const mine = this.stubTextsOf(block);
    if (!theirs || theirs === mine) return;
    if (!mine) this.stubTexts.set(block, theirs);
    else if (givesText(mine, theirs)) {
      this.stubTexts.set(block, {
        label: mine.label ?? theirs.label,
        description: mine.description ?? theirs.description,
      });
    }
  }

  /**
   * The `label` and `description` the service `node` shows: what its definition
   * writes, else what the declarations without content behind it write (#3720).
   * The definition is its body, or for a place the first declaration with
   * content a path import went through, as written: never what a merge filled in.
   * `undefined` where `node` shows what it has: no declaration without content
   * writes either, and its body, if any, is where its values came from. Asked
   * once nothing more arrives.
   */
  textsShown(node: KrsNode): StubTexts | undefined {
    const stub = this.stubTextsOf(node);
    // A declaration without content that fills a place takes its position with
    // its own values, over those of the definition the place stands for.
    if (!stub && (this.bodyOf(node) || !this.standings.has(node))) return undefined;
    const definition = this.definitionOf(node);
    return {
      label: definition?.label ?? stub?.label,
      description: definition?.properties.description ?? stub?.description,
    };
  }

  private definitionOf(node: KrsNode): KrsNode | undefined {
    const body = this.bodyOf(node);
    if (body) return body;
    for (const declaration of this.standings.get(node) ?? []) return declaration;
    return undefined;
  }

  /** Whether `node` arriving at `held` would change the `label` or `description` it shows. */
  private changesTextShown(held: KrsNode, node: KrsNode): boolean {
    const theirs = this.stubTextsOf(node);
    const mine = this.stubTextsOf(held);
    if (!theirs || theirs === mine || (mine && !givesText(mine, theirs))) return false;
    const definition = this.definitionOf(held);
    return (
      (theirs.label !== undefined &&
        mine?.label === undefined &&
        definition?.label === undefined) ||
      (theirs.description !== undefined &&
        mine?.description === undefined &&
        definition?.properties.description === undefined)
    );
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
    const texts = this.stubTextsOf(declaration);
    if (texts) this.stubTexts.set(place, texts);
    this.inheritTwin(place, declaration);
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
    const reported = this.collisions.get(held);
    if (reported && this.ownerOf.get(held) === owner) this.collisions.set(filled, reported);
    if (held.children.length > 0) this.writable(owner, list, filled).children = [...held.children];
    return filled;
  }

  /** `by`, a copy made for it, takes the position of `block` and what is recorded of it. */
  private replace<T extends KrsNode>(
    owner: KrsFile,
    list: T[],
    block: T,
    by: T,
    at = list.indexOf(block),
  ): void {
    this.ownerOf.set(by, owner);
    this.borrowing.add(by);
    this.copyOf.set(by, block);
    this.inheritStanding(by, block);
    this.inheritTwin(by, block);
    const placeFor = this.placeFor.get(block);
    if (placeFor) this.placeFor.set(by, placeFor);
    const naming = this.namingOf(block);
    if (naming) this.namings.set(by, naming);
    const texts = this.stubTextsOf(block);
    if (texts) this.stubTexts.set(by, texts);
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
    if (known === undefined || !addsTo(known, other)) return;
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
   * `held` before has every tag, annotation, facet, `label` and `description` it
   * could give. There can be very many of those, and they can arrive again in
   * every file, so `held` is not even copied for one.
   */
  saysNothingNew(held: KrsNode, incoming: KrsNode): boolean {
    if (incoming.children.length > 0 || this.bodyOf(incoming)) return false;
    const texts = this.stubTextsOf(incoming);
    const known = this.stubTextsOf(held);
    if (texts && (!known || givesText(known, texts))) return false;
    const [mine, theirs] = [this.namingOf(held), this.namingOf(incoming)];
    return mine !== undefined && theirs !== undefined && !addsTo(mine, theirs);
  }

  /**
   * Whether `node` would change what `held` says of itself, if it arrived there
   * now: by its body, where `held` has none, and by the declarations without
   * content behind it.
   */
  isRestatedBy(held: KrsNode, node: KrsNode): boolean {
    if (this.changesTextShown(held, node)) return true;
    const body = this.bodyOf(held) ? undefined : this.bodyOf(node);
    const [mine, arriving] = [this.namingOf(held), this.namingOf(node)];
    const theirs = arriving === mine ? undefined : arriving;
    if (!body && !theirs) return false;
    const gives = (list: readonly string[], named?: boolean) => (body ? list.length > 0 : named);
    if (gives(node.tags, theirs?.tags) && !mine?.tags && !isSameList(held.tags, node.tags)) {
      return true;
    }
    if (gives(node.annotations, theirs?.annotations) && !mine?.annotations) {
      const params = ({ annotations, annotationParams }: KrsNode) =>
        JSON.stringify(annotations.map((name) => [name, annotationParams?.[name]]));
      if (params(held) !== params(node)) return true;
    }
    // A place is not declared: it shows what the declaration it was made from says,
    // until one arrives.
    if ((body || !this.isDeclared(held)) && hasTextOfItsOwn(held, node)) return true;
    const named = theirs && hasFacets(theirs) && !mine?.from?.has(theirs) ? theirs : undefined;
    if (!named && !body?.facets?.length) return false;
    let shown: KrsNode | undefined = held;
    while (shown && !this.isDeclared(shown)) shown = this.placeFor.get(shown);
    const naming = shown && this.namingOf(shown);
    const known = new Set(shown && this.bodyOf(shown)?.facets);
    if (naming) {
      for (const { facets } of declarationsIn(naming)) facets?.forEach((f) => known.add(f));
    }
    if (body?.facets?.some((f) => !known.has(f))) return true;
    for (const { facets } of named ? declarationsIn(named) : []) {
      if (facets?.some((f) => !known.has(f))) return true;
    }
    return false;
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
    else this.merged.set(block, new Set([incoming]));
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
   *
   * Nothing here may depend on what arrived first: the order of two imports does
   * not decide whether there is a warning.
   *
   * A key, so that very many blocks with one id need not be compared in pairs.
   */
  declarationKey(node: KrsNode): unknown {
    const [body, naming] = [this.bodyOf(node), this.namingOf(node)];
    if (naming?.inSystem || (!body && !naming)) return node;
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
   * The position in `children` of the one `node` arrives at. Siblings have unique
   * ids whatever their kind, so the id decides. Only a block that declares an id
   * twice has more than one there. Its parser reports that, and here they stay
   * side by side: each meets itself, and none of the others. What another file
   * has at the id meets the one of its kind.
   */
  positionFor(children: readonly KrsNode[], node: KrsNode): number | undefined {
    const twin = this.twins.get(node);
    if (twin) return twin.siblings.positionFor(twin, children, node, (n) => this.twins.get(n));
    const sameKind = children.findIndex((c) => c.id === node.id && c.kind === node.kind);
    const position = sameKind < 0 ? children.findIndex((c) => c.id === node.id) : sameKind;
    return position < 0 ? undefined : position;
  }

  /** The same for very many nodes, among the children `parent` has now, read once. */
  childFinder(parent: KrsNode): (child: KrsNode) => number | undefined {
    const own = new Map<Twin, number>();
    // The first position of each id, and of each kind at it. `next` is the first
    // one outside the block that declares the one at `at` twice.
    const found = new Map<string, { at: number; siblings?: Twins; next?: number }>();
    const keysOf = (child: KrsNode) => [`${child.kind} ${child.id}`, child.id];
    parent.children.forEach((child, at) => {
      const twin = this.twins.get(child);
      if (twin) own.set(twin, at);
      for (const key of keysOf(child)) {
        const first = found.get(key);
        if (!first) found.set(key, { at, siblings: twin?.siblings });
        else if (first.siblings !== twin?.siblings) first.next ??= at;
      }
    });
    return (child) => {
      const twin = this.twins.get(child);
      const itself = twin && own.get(twin);
      if (itself !== undefined) return itself;
      for (const key of keysOf(child)) {
        const first = found.get(key);
        const position = twin && first?.siblings === twin.siblings ? first.next : first?.at;
        if (position !== undefined) return position;
      }
      return undefined;
    };
  }

  /**
   * Whether `incoming` colliding under `parent`, the merging file's own block, is
   * news. It is kept for each block, since {@link hasCollided} asks what one file's
   * model left out; `CollisionReports` makes one report of what several files met.
   */
  isNewCollision(parent: KrsNode, incoming: KrsNode): boolean {
    const declaration = this.bodyOf(incoming) ?? incoming;
    const known = this.collisions.get(parent) ?? new WeakSet<KrsNode>();
    if (known.has(declaration)) return false;
    this.collisions.set(parent, known.add(declaration));
    return true;
  }

  /**
   * Whether `incoming` was reported to collide under `parent`, in this file or in
   * one that `parent` or something in it came from.
   */
  hasCollided(parent: KrsNode, incoming: KrsNode): boolean {
    const declaration = this.bodyOf(incoming) ?? incoming;
    // A set also takes what is added while it is gone through, each block once.
    const blocks = new Set([parent]);
    for (const block of blocks) {
      if (this.collisions.get(block)?.has(declaration)) return true;
      const source = this.copyOf.get(block);
      if (source) blocks.add(source);
      this.merged.get(block)?.forEach((other) => blocks.add(other));
    }
    return false;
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

/** Whether `node` has a label, a description or a link that `held` does not show. */
function hasTextOfItsOwn(held: KrsNode, node: KrsNode): boolean {
  const { label, properties } = node;
  return (
    (label !== undefined && label !== held.label) ||
    (properties.description !== undefined &&
      properties.description !== held.properties.description) ||
    properties.links.some(
      (link) => !held.properties.links.some((l) => l.url === link.url && l.label === link.label),
    )
  );
}

/** Whether `other` writes a `label` or a `description` that `known` does not. */
function givesText(known: StubTexts, other: StubTexts): boolean {
  return (
    (other.label !== undefined && known.label === undefined) ||
    (other.description !== undefined && known.description === undefined)
  );
}

function isSameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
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
