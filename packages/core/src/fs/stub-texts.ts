import type { KrsFile, KrsNode, SystemNode } from "../types/ast.js";

/**
 * The `label` and `description` the declarations without content that arrived
 * at a block write, each the first that has one (#3720). Kept apart from the
 * `Naming` of `BlockOwnership`, which says whether a block is declared at all:
 * a place can carry these and stay a place. Never written into, so one serves
 * many blocks.
 */
export interface StubTexts {
  readonly label?: string;
  readonly description?: string;
}

/**
 * What {@link gatherDeclared} asks of the merge's `BlockOwnership`, kept here so
 * this module does not import it back.
 */
export interface DeclaredBlocks {
  facetsOf(node: KrsNode): string[] | undefined;
  textsShown(node: KrsNode): StubTexts | undefined;
  writable<T extends KrsNode>(owner: KrsFile, list: T[], block: T, at?: number): T;
  restatable<T extends KrsNode>(owner: KrsFile, list: T[], block: T, at?: number): T;
}

/**
 * What decides the `label` and `description` of every block the merge made: the
 * {@link StubTexts} that arrived at it, and its definition (#3720).
 */
export class StubTextRecord {
  private texts = new WeakMap<KrsNode, StubTexts>();
  /** Of the blocks without a body, see {@link definitionOf}. */
  private definitions = new WeakMap<KrsNode, KrsNode>();

  /**
   * `isStub` tells a declaration without content, as parsed, and `bodyOf` is
   * that of `BlockOwnership`.
   */
  constructor(
    private readonly isStub: (node: KrsNode) => boolean,
    private readonly bodyOf: (node: KrsNode) => KrsNode | undefined,
  ) {}

  /**
   * The declaration whose `label` and `description`, as written and never as a
   * merge filled them in, `node` shows: its body, or where it has none that of
   * the first block with one that a path import went through. What that block
   * *stands for* does not tell: a service put together from several files stands
   * for a declaration of each, in the order they arrived, and shows the one its
   * body is from (#4547).
   */
  private definitionOf(node: KrsNode): KrsNode | undefined {
    return this.bodyOf(node) ?? this.definitions.get(node);
  }

  /** `block` takes the definition of `other`, where it has none. */
  private inheritDefinition(block: KrsNode, other: KrsNode): void {
    const definition = this.definitionOf(block) ? undefined : this.definitionOf(other);
    if (definition) this.definitions.set(block, definition);
  }

  /** `undefined` where no declaration without content that writes either arrived at `node`. */
  of(node: KrsNode): StubTexts | undefined {
    const known = this.texts.get(node);
    if (known || !this.isStub(node)) return known;
    const { label, properties } = node;
    if (label === undefined && properties.description === undefined) return undefined;
    const texts: StubTexts = { label, description: properties.description };
    this.texts.set(node, texts);
    return texts;
  }

  /** What `other` has of these arrived at `block` too: whole, or a path import went through it. */
  add(block: KrsNode, other: KrsNode): void {
    this.inheritDefinition(block, other);
    const theirs = this.of(other);
    const mine = this.of(block);
    if (!theirs || theirs === mine) return;
    if (!mine) this.texts.set(block, theirs);
    else if (givesText(mine, theirs)) {
      this.texts.set(block, {
        label: mine.label ?? theirs.label,
        description: mine.description ?? theirs.description,
      });
    }
  }

  /** `to`, a place made for `from` or what takes its position, carries what `from` does. */
  copy(from: KrsNode, to: KrsNode): void {
    this.inheritDefinition(to, from);
    const texts = this.of(from);
    if (texts) this.texts.set(to, texts);
  }

  /** Whether `incoming` writes a `label` or a `description` that has not arrived at `held`. */
  givesNew(held: KrsNode, incoming: KrsNode): boolean {
    const texts = this.of(incoming);
    const known = this.of(held);
    return texts !== undefined && (!known || givesText(known, texts));
  }

  /** Whether `node` arriving at `held` would change the `label` or `description` it shows. */
  changesShown(held: KrsNode, node: KrsNode): boolean {
    const theirs = this.of(node);
    const mine = this.of(held);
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

  /**
   * The `label` and `description` the service `node` shows: what its definition
   * writes, else what the declarations without content behind it write.
   * `undefined` where `node` already has them: its definition is its body, or it
   * has none, and no declaration without content writes either. Asked once
   * nothing more arrives.
   */
  shown(node: KrsNode): StubTexts | undefined {
    const stub = this.of(node);
    const definition = this.definitionOf(node);
    if (!stub && definition === this.bodyOf(node)) return undefined;
    return {
      label: definition?.label ?? stub?.label,
      description: definition?.properties.description ?? stub?.description,
    };
  }
}

/**
 * Gives each service of `entry` (of `system` where given) in a block of its own
 * what the declarations behind it say of it: its facets, and its `label` and
 * `description` (#3720).
 */
export function gatherDeclared(entry: KrsFile, blocks: DeclaredBlocks, system?: SystemNode): void {
  const services: KrsNode[] = system?.children ?? entry.services;
  let list = services;
  services.forEach((service, i) => {
    if (service.kind !== "service") return;
    const facets = blocks.facetsOf(service);
    const texts = blocks.textsShown(service);
    const newFacets = facets !== undefined && facets !== service.facets;
    const newLabel = texts !== undefined && texts.label !== service.label;
    const newDescription =
      texts !== undefined && texts.description !== service.properties.description;
    if (!newFacets && !newLabel && !newDescription) return;
    if (system && list === services) list = blocks.writable(entry, entry.systems, system).children;
    const own = blocks.restatable(entry, list, list[i], i);
    if (newFacets) own.facets = facets;
    if (newLabel) own.label = texts.label;
    if (newDescription) {
      // Its own `properties`: the one it shares is another block's.
      own.properties = { ...own.properties, description: texts.description };
      if (texts.description === undefined) delete own.properties.description;
    }
  });
}

/** Whether `other` writes a `label` or a `description` that `known` does not. */
function givesText(known: StubTexts, other: StubTexts): boolean {
  return (
    (other.label !== undefined && known.label === undefined) ||
    (other.description !== undefined && known.description === undefined)
  );
}
