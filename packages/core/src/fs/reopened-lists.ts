import type { KrsNode, LinkEntry } from "../types/ast.js";
import type { InfraContentField, InfraMergedField } from "./infra-merge.js";

/** A block with lists that S3 / S4 / S4.5 union. An `organization` has only `links`. */
export type ListedBlock = { id: string; properties: { links: LinkEntry[] } } & Partial<
  Pick<KrsNode, "tags" | "annotations" | "annotationParams" | "facets">
>;

interface List<T> {
  read: (block: ListedBlock) => readonly T[];
  /** Entries with one key are the same entry. */
  key: (entry: T) => string;
  write: (block: ListedBlock, entries: T[]) => void;
}
const list = <T>(
  read: List<T>["read"],
  key: List<T>["key"],
  write: List<T>["write"],
): List<unknown> => ({ read, key, write }) as List<unknown>;
const itself = (value: string): string => value;

/**
 * Every unioned list. It does not typecheck while one that `INFRA_MERGE_POLICY`
 * merges is missing.
 */
const LISTS = {
  tags: list(
    (b) => b.tags ?? [],
    itself,
    (b, tags) => {
      b.tags = tags;
    },
  ),
  annotations: list(
    (b) => b.annotations ?? [],
    itself,
    (b, annotations) => {
      b.annotations = annotations;
    },
  ),
  // One entry per annotation, so its parameters are one declaration's.
  annotationParams: list(
    (b) => Object.entries(b.annotationParams ?? {}),
    ([name]) => name,
    (b, params) => {
      b.annotationParams = Object.fromEntries(params);
    },
  ),
  facets: list(
    (b) => b.facets ?? [],
    itself,
    (b, facets) => {
      b.facets = facets;
    },
  ),
  links: list(
    (b) => b.properties.links,
    (link) => JSON.stringify([link.url, link.label ?? null]),
    (b, links) => {
      b.properties.links = links;
    },
  ),
} satisfies Record<
  Exclude<InfraMergedField, InfraContentField | "label" | "description">,
  List<unknown>
>;
const ALL_LISTS: readonly List<unknown>[] = Object.values(LISTS);

/**
 * Which declarations a block's lists come from: one, or those of two blocks, in
 * merge order. Asked for in every merge, whether one of them is tagged `external`
 * is kept here, so that no list is read for it.
 */
type Origin = { external: boolean } & ({ of: ListedBlock } | { parts: readonly [Origin, Origin] });

interface Found {
  entry: unknown;
  /** The distance of the closest declaration that has the entry. */
  depth: number;
}

/**
 * What the declarations behind an origin say together. A list is read as far as
 * it is asked for: there can be very many declarations, and long lists in them.
 */
class Statement {
  /** Closest to the entry first, then as merged. */
  readonly declarations: ReadonlySet<ListedBlock>;
  private readonly read = new Map<List<unknown>, { found: Map<string, Found>; next: number }>();
  private readonly ordered: { declaration: ListedBlock; depth: number }[];

  constructor(
    readonly origin: Origin,
    depthOf: (declaration: object) => number,
  ) {
    this.ordered = [...declarationsBehind(origin)]
      .map((declaration) => ({ declaration, depth: depthOf(declaration) }))
      // Not a difference: an unknown file's distance is infinite.
      .sort((a, b) => (a.depth === b.depth ? 0 : a.depth < b.depth ? -1 : 1));
    this.declarations = new Set(this.ordered.map(({ declaration }) => declaration));
  }

  find(of: List<unknown>, key: string): Found | undefined {
    return this.readUntil(of, key).get(key);
  }

  all(of: List<unknown>): unknown[] {
    return [...this.readUntil(of).values()].map(({ entry }) => entry);
  }

  /** Every entry of the list, by key. Reads on only while the caller does. */
  *entries(of: List<unknown>): Iterable<[string, Found]> {
    yield* this.stateOf(of).found;
    for (let more = this.readNext(of); more; more = this.readNext(of)) yield* more;
  }

  /** The entries by key, from the closest declarations, up to the one that has `key`. */
  private readUntil(of: List<unknown>, key?: string): ReadonlyMap<string, Found> {
    const { found } = this.stateOf(of);
    const done = () => key !== undefined && found.has(key);
    while (!done() && this.readNext(of));
    return found;
  }

  /** What the next declaration adds, or `undefined` after the last one. */
  private readNext(of: List<unknown>): [string, Found][] | undefined {
    const state = this.stateOf(of);
    if (state.next >= this.ordered.length) return undefined;
    const { declaration, depth } = this.ordered[state.next++];
    const added: [string, Found][] = [];
    for (const entry of of.read(declaration)) {
      const key = of.key(entry);
      if (state.found.has(key)) continue;
      const found = { entry, depth };
      state.found.set(key, found);
      added.push([key, found]);
    }
    return added;
  }

  private stateOf(of: List<unknown>): { found: Map<string, Found>; next: number } {
    const state = this.read.get(of) ?? { found: new Map<string, Found>(), next: 0 };
    this.read.set(of, state);
    return state;
  }
}

/**
 * S3 / S4 / S4.5: the tags, annotations (with their parameters), facets and links
 * of a reopened block are the union of every declaration's, with no diagnostic
 * (#3809, #4234). Entries are ordered by the distance of the closest declaration
 * that has them, then by merge order, and within a declaration as written, so the
 * result does not depend on which file the bottom-up merge reached first.
 *
 * A merge only notes which declarations came together. The lists are put together
 * by {@link gather}, once nothing more arrives, and only for the model that is
 * shown: put together in every merge, a long list behind many files would be read
 * and copied for each of them. Until then a merged block has the lists it was
 * made with, so {@link isExternal} and {@link covers} answer for what it will have.
 */
export class ReopenedLists {
  private origins = new WeakMap<ListedBlock, Origin>();
  /**
   * For each block id, of the block asked about last, and of the one last compared
   * with it. One for each merge would hold every list again.
   */
  private last = { held: new Map<string, Statement>(), brought: new Map<string, Statement>() };

  /** `depthOf` is the distance from the entry of the file a declaration is in. */
  constructor(private readonly depthOf: (declaration: object) => number) {}

  /** `copy` stands for the same declarations as `source`. */
  inherit(copy: ListedBlock, source: ListedBlock): void {
    this.origins.set(copy, this.originOf(source));
  }

  union(target: ListedBlock, source: ListedBlock): void {
    const [mine, theirs] = [this.originOf(target), this.originOf(source)];
    if (mine === theirs) return;
    const external = mine.external || theirs.external;
    this.origins.set(target, { parts: [mine, theirs], external });
  }

  /**
   * Whether {@link gather} is needed for `block`, which is copied for it. Annotation
   * parameters always count as new.
   */
  lacksEntries(block: ListedBlock): boolean {
    if ("of" in this.originOf(block)) return false;
    const statement = this.statementOf(block);
    return ALL_LISTS.some((of) => {
      const [has, all] = [of.read(block), statement.all(of)];
      return has.length !== all.length || has.some((entry, i) => entry !== all[i]);
    });
  }

  /** Gives `block`, whose fields and `properties` may be set, the lists of all its declarations. */
  gather(block: ListedBlock): void {
    const statement = this.statementOf(block);
    for (const of of ALL_LISTS) {
      const all = statement.all(of);
      if (all.length > 0) of.write(block, all);
    }
  }

  /** Whether a declaration of `block` has the tag `external`. */
  isExternal(block: ListedBlock): boolean {
    return this.originOf(block).external;
  }

  /**
   * Whether merging `source` into `target` would add nothing: no entry, and no
   * other parameters of an annotation, from a closer declaration.
   */
  covers(target: ListedBlock, source: ListedBlock): boolean {
    const held = this.statementOf(target);
    const brought = this.statementOf(source, "brought");
    if ([...brought.declarations].every((d) => held.declarations.has(d))) return true;
    for (const of of ALL_LISTS) {
      for (const [key, { entry, depth }] of brought.entries(of)) {
        const known = held.find(of, key);
        if (!known) return false;
        if (of !== LISTS.annotationParams || depth >= known.depth) continue;
        if (JSON.stringify(known.entry) !== JSON.stringify(entry)) return false;
      }
    }
    return true;
  }

  private originOf(block: ListedBlock): Origin {
    const known = this.origins.get(block);
    if (known) return known;
    const origin = { of: block, external: block.tags?.includes("external") ?? false };
    this.origins.set(block, origin);
    return origin;
  }

  private statementOf(block: ListedBlock, side: "held" | "brought" = "held"): Statement {
    const origin = this.originOf(block);
    const last = this.last[side].get(block.id);
    if (last?.origin === origin) return last;
    const statement = new Statement(origin, this.depthOf);
    this.last[side].set(block.id, statement);
    return statement;
  }
}

/** Each once, as merged. Not recursive: very many files can reopen one block. */
function* declarationsBehind(origin: Origin): Iterable<ListedBlock> {
  const seen = new Set<Origin>();
  const stack = [origin];
  for (let next = stack.pop(); next; next = stack.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    if ("of" in next) yield next.of;
    else stack.push(next.parts[1], next.parts[0]);
  }
}
