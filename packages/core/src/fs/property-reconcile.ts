import type { Diagnostic, KrsFile, KrsNode, LinkEntry } from "../types/ast.js";
import type { SourceRange } from "../types/tokens.js";
import { type InfraContentField, type InfraMergedField, isInfra } from "./infra-merge.js";
import { resolvePath } from "./path-utils.js";

type ReconciledProperty = "label" | "description";
/** The list-valued parts of a reopened block that S3 / S4.5 union instead of choosing one. */
type UnionedProperty = "tags" | "annotations" | "annotationParams" | "facets" | "links";
/** Where a unioned entry sorts: by distance from the entry, then by rank. */
interface EntryRank {
  depth: number;
  rank: number;
}
/** A block whose `link` lines are unioned: `system`, `organization` and infra. */
type LinkedBlock = { properties: { links: LinkEntry[] } };
/** A block that has all the unioned lists: `system` and infra. */
type ListedBlock = LinkedBlock &
  Pick<KrsNode, "tags" | "annotations" | "annotationParams" | "facets">;
type TextBlock = ReconciledBlock & { label?: string; properties: { description?: string } };
type BlockKind = "system" | "deploy" | "organization";

/** A block reconciled across files: `system`, `deploy`, `organization` or infra. */
interface ReconciledBlock {
  id: string;
  loc: SourceRange;
}

interface PropertyOrigin {
  /** Distance of the declaring file from the entry; unknown files sort last. */
  depth: number;
  loc: SourceRange;
}

const itself = (value: string): string => value;
const linkKey = (link: LinkEntry): string => JSON.stringify([link.url, link.label ?? null]);

/**
 * S3 / S4 / S4.5 of the syntax reference: when a `system`, `deploy`,
 * `organization` or infra block is reopened across files, its `label` / `description` come from the file
 * closest to the entry (`ImportResolver.resolve(entryPath)`).
 *
 * The resolver merges bottom-up, so a deeper file's value can reach a block
 * before a closer file's does. Deciding by merge order let a label two levels
 * down beat one a single level down (#3713). Here the distance travels with the
 * value: a value filled in from a deeper file keeps that file's distance, and a
 * conflict is decided by distance, with merge order (the earlier `import`) as
 * the tie-break. One instance per `resolve()`.
 */
export class PropertyReconciler {
  /** The file each reopenable block was parsed from. */
  private blockFile = new WeakMap<object, string>();
  /** Each loaded file's shortest import distance from the entry. */
  private fileDepth = new Map<string, number>();
  /** Where a property's current value came from, once it is not the block's own. */
  private propertyOrigin = new WeakMap<object, Map<ReconciledProperty, PropertyOrigin>>();
  /**
   * Every value a block's property was declared with across the files merged
   * into it, by the closest origin. Kept on the block, not by id: a merge into
   * a block that never reaches the model (the rest of a named-import source)
   * must not decide the warning.
   */
  private conflicts = new WeakMap<object, Map<ReconciledProperty, Map<string, PropertyOrigin>>>();
  /**
   * For a block a union was made on, where each entry sorts, by entry key: the
   * distance of the closest declaration that has it, and a rank among entries
   * at that distance. An entry without one is the block's own.
   */
  private entryRank = new WeakMap<object, Map<UnionedProperty, Map<string, EntryRank>>>();
  /** Hands out ranks; a later one sorts after every earlier one. */
  private nextRank = 0;

  constructor(private readonly report: (diagnostic: Diagnostic) => void) {}

  /** Files every block of `file` that another file can reopen under `filePath`. */
  recordBlocks(file: KrsFile, filePath: string): void {
    const blocks: object[] = [
      ...file.systems,
      ...file.deploys,
      ...file.organizations,
      ...file.databases,
      ...file.queues,
      ...file.storages,
      ...file.systems.flatMap((system) => system.children.filter(isInfra)),
    ];
    for (const block of blocks) this.blockFile.set(block, filePath);
  }

  /** A copy of `source` (a named-import stub) stands for the same declaration. */
  inherit(copy: object, source: object): void {
    const file = this.blockFile.get(source);
    if (file !== undefined) this.blockFile.set(copy, file);
    const origins = this.propertyOrigin.get(source);
    if (origins) this.propertyOrigin.set(copy, new Map(origins));
    const conflicts = this.conflicts.get(source);
    if (conflicts) {
      this.conflicts.set(
        copy,
        new Map([...conflicts].map(([property, values]) => [property, new Map(values)])),
      );
    }
    const ranks = this.entryRank.get(source);
    if (ranks) {
      this.entryRank.set(
        copy,
        new Map([...ranks].map(([property, byKey]) => [property, new Map(byKey)])),
      );
    }
  }

  /**
   * Breadth-first distance from the entry to every loaded file, over the same
   * edges the merge follows (a directory import reaches each file Pass 1
   * expanded). The shortest path counts: a file reached both directly and
   * through another file is one step away.
   */
  measureFileDepths(
    fileMap: Map<string, KrsFile>,
    entryPath: string,
    dirExpansions: Map<string, string[]>,
  ): void {
    const depth = new Map<string, number>([[entryPath, 0]]);
    const queue = [entryPath];
    for (let i = 0; i < queue.length; i++) {
      const filePath = queue[i];
      const file = fileMap.get(filePath);
      if (!file) continue;
      const next = (depth.get(filePath) ?? 0) + 1;
      for (const nodeImport of file.nodeImports) {
        if (nodeImport.path === "") continue;
        const targets = nodeImport.path.endsWith("/")
          ? (dirExpansions.get(resolvePath(filePath, nodeImport.path)) ?? [])
          : [resolvePath(filePath, nodeImport.path)];
        for (const target of targets) {
          if (depth.has(target) || !fileMap.has(target)) continue;
          depth.set(target, next);
          queue.push(target);
        }
      }
    }
    this.fileDepth = depth;
  }

  reconcileLabel(
    target: ReconciledBlock & { label?: string },
    source: ReconciledBlock & { label?: string },
  ): void {
    this.reconcile(
      target,
      source,
      "label",
      (block) => block.label,
      (block, value) => {
        block.label = value;
      },
    );
  }

  reconcileDescription(
    target: ReconciledBlock & { properties: { description?: string } },
    source: ReconciledBlock & { properties: { description?: string } },
  ): void {
    this.reconcile(
      target,
      source,
      "description",
      (block) => block.properties.description,
      (block, value) => {
        block.properties.description = value;
      },
    );
  }

  /**
   * S3 / S4.5: the tags, annotations (with their parameters), facets and links
   * of a reopened `system` (#3809) or infra block (#4234) are the union of every
   * declaration's, with no diagnostic. Each entry is ordered by the distance of
   * the closest declaration that has it, then by merge order, so the result does
   * not depend on which file the bottom-up merge reached first. A parameter of
   * an annotation comes from the closest declaration that gives one.
   */
  unionLists(target: ListedBlock, source: ListedBlock): void {
    this.unionLinks(target, source);
    this.unionTags(target, source);
    this.unionAnnotations(target, source);
    this.unionAnnotationParams(target, source);
    this.unionFacets(target, source);
  }

  /**
   * S4.5: everything a reopened infra block says of itself, by the same rules as
   * a `system`'s (#4234). The `Record` does not typecheck while a field that
   * `INFRA_MERGE_POLICY` merges is missing.
   */
  reconcileInfra(target: TextBlock & ListedBlock, source: TextBlock & ListedBlock): void {
    const merges: Record<Exclude<InfraMergedField, InfraContentField>, () => void> = {
      label: () => this.reconcileLabel(target, source),
      description: () => this.reconcileDescription(target, source),
      tags: () => this.unionTags(target, source),
      annotations: () => this.unionAnnotations(target, source),
      annotationParams: () => this.unionAnnotationParams(target, source),
      facets: () => this.unionFacets(target, source),
      links: () => this.unionLinks(target, source),
    };
    for (const merge of Object.values(merges)) merge();
  }

  private unionTags(target: ListedBlock, source: ListedBlock): void {
    this.union(
      target,
      source,
      "tags",
      (b) => b.tags,
      itself,
      (b, v) => {
        b.tags = v;
      },
    );
  }

  private unionAnnotations(target: ListedBlock, source: ListedBlock): void {
    this.union(
      target,
      source,
      "annotations",
      (b) => b.annotations,
      itself,
      (b, v) => {
        b.annotations = v;
      },
    );
  }

  private unionAnnotationParams(target: ListedBlock, source: ListedBlock): void {
    this.union(
      target,
      source,
      "annotationParams",
      (b) => Object.entries(b.annotationParams ?? {}),
      ([name]) => name,
      (b, v) => {
        b.annotationParams = Object.fromEntries(v);
      },
    );
  }

  private unionFacets(target: ListedBlock, source: ListedBlock): void {
    this.union(
      target,
      source,
      "facets",
      (b) => b.facets ?? [],
      itself,
      (b, v) => {
        b.facets = v;
      },
    );
  }

  /** The links of a reopened `system`, `organization` or infra block. One with the same URL and label is kept once. */
  unionLinks(target: LinkedBlock, source: LinkedBlock): void {
    this.union(
      target,
      source,
      "links",
      (b) => b.properties.links,
      linkKey,
      (b, v) => {
        b.properties.links = v;
      },
    );
  }

  /**
   * Whether reopening `target` with `source` would leave its `label`,
   * `description` and lists as they are, but for the order of the lists.
   */
  hasAllOf(target: TextBlock & ListedBlock, source: TextBlock & ListedBlock): boolean {
    // A set: the lists can be long, and this is asked once per importing file.
    const holds = (mine: readonly string[] = [], theirs: readonly string[] = []) => {
      if (theirs.length === 0) return true;
      const held = new Set(mine);
      return theirs.every((entry) => held.has(entry));
    };
    const keeps = (property: ReconciledProperty, mine = "", theirs = "") =>
      theirs.trim() === "" ||
      theirs.trim() === mine.trim() ||
      (mine.trim() !== "" &&
        this.originOf(target, property).depth <= this.originOf(source, property).depth);
    return (
      keeps("label", target.label, source.label) &&
      keeps("description", target.properties.description, source.properties.description) &&
      holds(target.tags, source.tags) &&
      holds(target.annotations, source.annotations) &&
      this.keepsParams(target, source) &&
      holds(target.facets, source.facets) &&
      holds(target.properties.links.map(linkKey), source.properties.links.map(linkKey))
    );
  }

  /** Whether `target` has a parameter list for each of `source`'s, the same or from as close. */
  private keepsParams(target: ListedBlock, source: ListedBlock): boolean {
    const depth = (block: ListedBlock, name: string) =>
      this.entryRank.get(block)?.get("annotationParams")?.get(name)?.depth ??
      this.blockDepth(block);
    return Object.entries(source.annotationParams ?? {}).every(([name, theirs]) => {
      const mine = target.annotationParams?.[name];
      if (mine === undefined) return false;
      return (
        JSON.stringify(mine) === JSON.stringify(theirs) ||
        depth(target, name) <= depth(source, name)
      );
    });
  }

  private union<B extends object, T>(
    target: B,
    source: B,
    property: UnionedProperty,
    get: (block: B) => readonly T[],
    key: (entry: T) => string,
    set: (block: B, entries: T[]) => void,
  ): void {
    if (get(source).length === 0) return;
    const entries = new Map<string, { entry: T } & EntryRank>();
    // `target`'s entries keep their ranks, which all came before this merge.
    // `source`'s take new ones, in its own order, where they are new or closer:
    // at one distance, the file merged first comes first, and within a file
    // its entries keep the order they were written in, whichever file brought
    // them in first (#3809).
    for (const block of [target, source]) {
      const known = this.entryRank.get(block)?.get(property);
      const own = this.blockDepth(block);
      for (const entry of get(block)) {
        const k = key(entry);
        const depth = known?.get(k)?.depth ?? own;
        const held = entries.get(k);
        if (held && depth >= held.depth) continue;
        const rank = block === target ? (known?.get(k)?.rank ?? this.nextRank++) : this.nextRank++;
        entries.set(k, { entry, depth, rank });
      }
    }
    const sorted = [...entries].sort(([, a], [, b]) =>
      a.depth === b.depth ? a.rank - b.rank : a.depth < b.depth ? -1 : 1,
    );
    set(
      target,
      sorted.map(([, e]) => e.entry),
    );
    let byProperty = this.entryRank.get(target);
    if (!byProperty) {
      byProperty = new Map();
      this.entryRank.set(target, byProperty);
    }
    byProperty.set(
      property,
      new Map(sorted.map(([k, e]) => [k, { depth: e.depth, rank: e.rank }])),
    );
  }

  /**
   * - `target` unset → take `source`'s value and its origin
   * - both set and different → the closer origin wins (ties keep `target`, the
   *   one merged first), and the conflict is kept for {@link reportConflicts}
   *
   * Conflicts `source` collected in its own file's merge move to `target` with it.
   */
  private reconcile<B extends ReconciledBlock>(
    target: B,
    source: B,
    property: ReconciledProperty,
    get: (block: B) => string | undefined,
    set: (block: B, value: string | undefined) => void,
  ): void {
    const t = get(target)?.trim() ?? "";
    const s = get(source)?.trim() ?? "";
    if (!s) return;
    for (const [value, origin] of this.conflicts.get(source)?.get(property) ?? []) {
      this.recordConflictValue(target, property, value, origin);
    }
    const sourceOrigin = this.originOf(source, property);
    if (!t) {
      set(target, get(source));
      this.originsOf(target).set(property, sourceOrigin);
      return;
    }
    const targetOrigin = this.originOf(target, property);
    if (t === s) {
      // The same value declared closer: keep the closer origin, or a later,
      // farther conflicting value could beat it.
      if (sourceOrigin.depth < targetOrigin.depth)
        this.originsOf(target).set(property, sourceOrigin);
      return;
    }
    if (sourceOrigin.depth < targetOrigin.depth) {
      set(target, get(source));
      this.originsOf(target).set(property, sourceOrigin);
    }
    // Reported once the whole graph is merged: an intermediate file's verdict
    // can be reversed at the root, and a warning must name the final winner.
    this.recordConflictValue(target, property, t, targetOrigin);
    this.recordConflictValue(target, property, s, sourceOrigin);
  }

  private recordConflictValue(
    block: object,
    property: ReconciledProperty,
    value: string,
    origin: PropertyOrigin,
  ): void {
    let byProperty = this.conflicts.get(block);
    if (!byProperty) {
      byProperty = new Map();
      this.conflicts.set(block, byProperty);
    }
    let values = byProperty.get(property);
    if (!values) {
      values = new Map();
      byProperty.set(property, values);
    }
    const known = values.get(value);
    if (!known || origin.depth < known.depth) values.set(value, origin);
  }

  /**
   * One `system-property-conflict` per value that lost, naming the value the
   * merged model ended with and anchored on the losing declaration (the one to
   * edit). Reads the blocks `merged` holds, so only merges that reached the
   * model count. Infra is left out: S4.5 keeps its conflicts silent. Call once,
   * after the merge.
   */
  reportConflicts(merged: KrsFile): void {
    type Block = ReconciledBlock & { label?: string; properties?: { description?: string } };
    const blocks: (readonly [BlockKind, Block])[] = [
      ...merged.systems.map((b) => ["system", b] as const),
      ...merged.deploys.map((b) => ["deploy", b] as const),
      ...merged.organizations.map((b) => ["organization", b] as const),
    ];
    for (const [blockKind, block] of blocks) {
      for (const [property, values] of this.conflicts.get(block) ?? []) {
        const chosen =
          (property === "label" ? block.label : block.properties?.description)?.trim() ?? "";
        for (const [ignored, origin] of values) {
          if (ignored === chosen) continue;
          this.report({
            severity: "warning",
            code: "system-property-conflict",
            params: { blockId: block.id, blockKind, property, chosen, ignored },
            loc: origin.loc,
          });
        }
      }
    }
  }

  private originOf(block: ReconciledBlock, property: ReconciledProperty): PropertyOrigin {
    const recorded = this.propertyOrigin.get(block)?.get(property);
    if (recorded) return recorded;
    return { depth: this.blockDepth(block), loc: block.loc };
  }

  /** The distance of the file `block` was declared in; unknown files sort last. */
  private blockDepth(block: object): number {
    const file = this.blockFile.get(block);
    const depth = file !== undefined ? this.fileDepth.get(file) : undefined;
    return depth ?? Number.POSITIVE_INFINITY;
  }

  private originsOf(block: object): Map<ReconciledProperty, PropertyOrigin> {
    let origins = this.propertyOrigin.get(block);
    if (!origins) {
      origins = new Map();
      this.propertyOrigin.set(block, origins);
    }
    return origins;
  }
}
