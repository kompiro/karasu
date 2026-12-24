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

/** The {@link StubTexts} of every block the merge made. */
export class StubTextRecord {
  private texts = new WeakMap<KrsNode, StubTexts>();

  /** `isStub` tells a declaration without content, as parsed. */
  constructor(private readonly isStub: (node: KrsNode) => boolean) {}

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

  /** What the declarations without content behind `other` write has arrived at `block` too. */
  add(block: KrsNode, other: KrsNode): void {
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

  /** `to`, which takes the position of `from`, carries what `from` does. */
  copy(from: KrsNode, to: KrsNode): void {
    const texts = this.of(from);
    if (texts) this.texts.set(to, texts);
  }

  /** Whether `incoming` writes a `label` or a `description` that has not arrived at `held`. */
  givesNew(held: KrsNode, incoming: KrsNode): boolean {
    const texts = this.of(incoming);
    const known = this.of(held);
    return texts !== undefined && (!known || givesText(known, texts));
  }

  /**
   * Whether `node` arriving at `held`, whose definition is `definition`, would
   * change the `label` or `description` it shows.
   */
  changesShown(held: KrsNode, node: KrsNode, definition: KrsNode | undefined): boolean {
    const theirs = this.of(node);
    const mine = this.of(held);
    if (!theirs || theirs === mine || (mine && !givesText(mine, theirs))) return false;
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
   * The `label` and `description` `node` shows: what `definition` writes, else
   * what the declarations without content behind it write. `undefined` where
   * none of those writes either and `node` does not stand for a definition it
   * lacks the values of (`standsFor`).
   */
  shown(node: KrsNode, definition: KrsNode | undefined, standsFor: boolean): StubTexts | undefined {
    const stub = this.of(node);
    if (!stub && !standsFor) return undefined;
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
