import {
  findDeclaredNode,
  physicalTargetsOf,
  resolvePhysicalRef,
  rootPrefixIn,
} from "@karasu-tools/core";
import type { DeclaredPath, KrsFile, KrsNode, TeamNode } from "@karasu-tools/core";
import type { Range } from "vscode-languageserver/node";
import { toLspRange, type LspPosition } from "./lsp-position.js";

interface NodeEntry {
  id: string;
  /** A client's storage id (#3794): findable, but never the node at a position. */
  storage?: true;
  /** Where a logical node, team or member sits; a deploy block or unit has none. */
  path?: DeclaredPath;
  start: { line: number; column: number };
  end: { line: number; column: number };
}

/** 1-based source position, matching core AST `SourceRange` points. */
interface AstPoint {
  line: number;
  column: number;
}

/** 1-based source range, matching core AST `SourceRange`. */
interface AstRange {
  start: AstPoint;
  end: AstPoint;
}

/**
 * The named-entity kinds `visitNamedEntities` walks. "krs" covers both
 * `systems` and `services` (KrsNode trees) — they share the identical
 * recursive shape and are visited identically.
 */
type NamedEntityGroup =
  | "krs"
  | "client-storage"
  | "deploy-block"
  | "deploy"
  | "org"
  | "team"
  | "member";

interface NamedEntity {
  id: string;
  loc: AstRange;
  /** Present only for entity kinds whose AST shape carries `properties.description`. */
  description?: string;
  group: NamedEntityGroup;
  /** The full path of a logical node, team or member (#2935). */
  path?: DeclaredPath;
}

/**
 * Single traversal over every named entity in the KrsFile AST, encoding
 * TODAY's exact walk order and coverage. This replaces three previously
 * hand-rolled recursive walkers (`collectNodes`, `collectAllIdentifiers`,
 * `getNodeDescription`) that had already drifted from one another — see the
 * comments at each call site below for the specific drift each one
 * reproduces. `visitNamedEntities` began as a literal merge of the three
 * prior traversals, which visited neither top-level `clients` / `domains` /
 * `databases` / `queues` / `storages` nor `boundaries` (#2017). Since #3794 the
 * top-level node roots are walked too, after `services`, so a node of a name
 * always wins over a client storage id of the same name; `boundaries` are
 * still not visited.
 *
 * `stopDescending` reproduces `getNodeDescription`'s original stop-at-first-
 * match search: the three now-removed `search*` helpers returned as soon as
 * an id matched and never descended past that node (and, for a matched
 * `member`, bailed out of the rest of the enclosing team). `collectNodes`
 * and `collectAllIdentifiers` need the full traversal, so they pass no
 * predicate and every entity's subtree is visited. See `getNodeDescription`.
 */
function* visitNamedEntities(
  krsFile: KrsFile,
  stopDescending?: (entity: NamedEntity) => boolean,
): Generator<NamedEntity> {
  function* walkKrsNode(node: KrsNode, parent: readonly string[] = []): Generator<NamedEntity> {
    const segments = [...parent, node.id];
    const entity: NamedEntity = {
      id: node.id,
      loc: node.loc,
      description: node.properties.description,
      group: "krs",
      path: { tree: "model", segments },
    };
    yield entity;
    // Original `searchKrsNode` returned at a matching node without recursing
    // into its children; reproduce by not descending here.
    if (stopDescending?.(entity)) return;
    // A client's storage ids are what `resource <ClientId>.<Id>` names, the
    // way an infra block's leaves are (#3794). They are properties, not child
    // nodes, so they are listed here, the same way the leaves are reached.
    if (node.kind === "client") {
      for (const res of node.properties.resources) {
        if (res.id !== undefined) yield { id: res.id, loc: res.loc, group: "client-storage" };
      }
    }
    for (const child of node.children) yield* walkKrsNode(child, segments);
  }

  function* walkTeam(team: TeamNode, parent: readonly string[]): Generator<NamedEntity> {
    const segments = [...parent, team.id];
    const teamEntity: NamedEntity = {
      id: team.id,
      loc: team.loc,
      description: team.properties.description,
      group: "team",
      path: { tree: "org", segments },
    };
    yield teamEntity;
    // Original `searchTeam` returned at a matching team without descending.
    if (stopDescending?.(teamEntity)) return;
    for (const child of team.children) {
      if (child.kind === "member") {
        const memberEntity: NamedEntity = {
          id: child.id,
          loc: child.loc,
          description: child.properties.description,
          group: "member",
          path: { tree: "org", segments: [...segments, child.id] },
        };
        yield memberEntity;
        // Original `searchTeam` returned *inline* at a matching member,
        // which stopped scanning the rest of THIS team's children (not just
        // the member's — members are leaves anyway). Bail out of the team.
        if (stopDescending?.(memberEntity)) return;
      } else {
        yield* walkTeam(child, segments);
      }
    }
  }

  for (const sys of krsFile.systems) yield* walkKrsNode(sys);
  // A top-level node beside a system of its id has a path of its own (#4357).
  const prefixOf = rootPrefixIn(krsFile);
  for (const svc of krsFile.services) yield* walkKrsNode(svc, prefixOf(svc));
  // Top-level node roots (#3794), so a top-level database or client is found
  // as a node, and a top-level client's storage ids are listed.
  const topLevel: KrsNode[] = [
    ...krsFile.clients,
    ...krsFile.domains,
    ...krsFile.databases,
    ...krsFile.queues,
    ...krsFile.storages,
  ];
  for (const root of topLevel) yield* walkKrsNode(root, prefixOf(root));
  for (const block of krsFile.deploys) {
    const blockEntity: NamedEntity = { id: block.id, loc: block.loc, group: "deploy-block" };
    yield blockEntity;
    if (stopDescending?.(blockEntity)) continue;
    for (const node of block.nodes) {
      yield { id: node.id, loc: node.loc, group: "deploy" };
    }
  }
  for (const org of krsFile.organizations) {
    const orgEntity: NamedEntity = {
      id: org.id,
      loc: org.loc,
      description: org.properties.description,
      group: "org",
    };
    yield orgEntity;
    // Original `searchOrg` returned at a matching org without visiting teams.
    if (stopDescending?.(orgEntity)) continue;
    for (const team of org.teams) yield* walkTeam(team, [org.id]);
  }
}

/**
 * Collect all named nodes from the KrsFile AST into a flat list.
 * AST positions are 1-based.
 */
export function collectNodes(krsFile: KrsFile): NodeEntry[] {
  const entries: NodeEntry[] = [];
  for (const entity of visitNamedEntities(krsFile)) {
    // DRIFT (reproduced, not fixed — see issue #2017 point 5): the
    // organization block's own id is excluded here even though
    // `collectAllIdentifiers` includes it below. This means
    // findNodeAtPosition/findRangeOfNode cannot resolve an org's own id,
    // only its teams/members — a pre-existing inconsistency, not a
    // regression introduced by this refactor.
    if (entity.group === "org") continue;
    entries.push({
      id: entity.id,
      ...(entity.path ? { path: entity.path } : {}),
      start: entity.loc.start,
      end: entity.loc.end,
      ...(entity.group === "client-storage" ? { storage: true as const } : {}),
    });
  }
  return entries;
}

/**
 * Given an LSP position (0-based), find the innermost node that contains it.
 * Returns its id and full path, or null if no node covers the position.
 */
export function findNodeAtPosition(
  krsFile: KrsFile,
  position: LspPosition,
): Pick<NodeEntry, "id" | "path"> | null {
  // Convert LSP 0-based to AST 1-based
  const astLine = position.line + 1;
  const astCol = position.character + 1;

  const entries = collectNodes(krsFile);
  let best: NodeEntry | null = null;

  for (const entry of entries) {
    // A storage line sits inside its client, and the client is the node there:
    // the cursor sync highlights nodes, and a storage id is not one.
    if (entry.storage) continue;
    if (!containsPosition(entry, astLine, astCol)) continue;
    // Prefer the entry that starts latest (innermost node)
    if (
      best === null ||
      entry.start.line > best.start.line ||
      (entry.start.line === best.start.line && entry.start.column > best.start.column)
    ) {
      best = entry;
    }
  }
  return best;
}

function containsPosition(entry: NodeEntry, astLine: number, astCol: number): boolean {
  const { start, end } = entry;
  if (astLine < start.line || astLine > end.line) return false;
  if (astLine === start.line && astCol < start.column) return false;
  if (astLine === end.line && astCol > end.column) return false;
  return true;
}

/**
 * Given a node ID, find its source range in the AST.
 * Returns an LSP Range (0-based), or null if not found.
 */
export function findRangeOfNode(
  krsFile: KrsFile,
  nodeId: string,
  /** Skip client storage ids, so a caller can look for a node elsewhere first (#3794). */
  options: { nodesOnly?: boolean } = {},
): Range | null {
  const entries = collectNodes(krsFile).filter((e) => !(options.nodesOnly && e.storage));
  // A node of the id wins over a client storage of the same id (#3794).
  const entry =
    entries.find((e) => e.id === nodeId && !e.storage) ?? entries.find((e) => e.id === nodeId);
  if (!entry) return null;

  return toLspRange(entry);
}

/** The range of the one node `path` names (`findDeclaredNode` in core), or null. */
export function findRangeOfDeclaredPath(krsFile: KrsFile, path: DeclaredPath): Range | null {
  const node = findDeclaredNode(krsFile, path);
  return node ? toLspRange(node.loc) : null;
}

// ─── Phase 5 helpers ─────────────────────────────────────────────────────────

/**
 * Collect all defined node IDs from the KrsFile, including top-level services
 * (which collectNodes omits because they appear in krsFile.services, not as
 * children of systems).
 */
export function collectAllIdentifiers(krsFile: KrsFile): string[] {
  const ids: string[] = [];
  // Unfiltered: unlike `collectNodes`, this includes the organization
  // block's own id (group "org") — this asymmetry is the drift documented
  // on `collectNodes` above.
  for (const entity of visitNamedEntities(krsFile)) ids.push(entity.id);
  return ids;
}

/**
 * Find the description of a node by its ID.
 * Returns null if the node has no description or is not found.
 */
export function getNodeDescription(krsFile: KrsFile, nodeId: string): string | null {
  // Continue-on-null: the original `search*` helpers propagated `null` up
  // through their parent loops, so when the first entity matching `nodeId`
  // had no description the search kept going and could return a LATER
  // duplicate-id entity's description (duplicate ids are common mid-edit).
  // Reproduce that here by scanning matches in traversal order and returning
  // the first one that actually carries a description (`!= null` so an
  // empty-string description still counts, matching `description ?? null`),
  // returning null only if no matching entity has one. The `stopDescending`
  // argument reproduces the original stop-at-match pruning so the SAME
  // entity wins the tie (see visitNamedEntities) — without it, a matched
  // node's same-id descendant, or a later same-team child after a matched
  // member, could wrongly win.
  for (const entity of visitNamedEntities(krsFile, (e) => e.id === nodeId)) {
    // DRIFT (reproduced, not fixed — see issue #2017 point 5): deploy
    // blocks and deploy nodes are skipped entirely here, so this never
    // resolves a description for them even though `collectNodes`/
    // `collectAllIdentifiers` both include deploy entities. Skipping them
    // (rather than just relying on their `description` being absent) also
    // preserves the original search order: an id shared between a deploy
    // entity and a later system/service/org entity still resolves to the
    // later entity's description, exactly as the original per-container
    // loops (which never visited `krsFile.deploys` at all) did.
    if (entity.group === "deploy-block" || entity.group === "deploy") continue;
    if (entity.id !== nodeId) continue;
    if (entity.description != null) return entity.description;
  }
  return null;
}

/** What a dotted `<parent>.<child>` names in one file, for Go to Definition. */
export type DottedRefLookup =
  /** The declaration: the client storage's line or the infra leaf. */
  | { range: Range }
  /** The parent is an infra block here without that leaf: it names nothing else. */
  | { range: null; parentIsInfraHere: true }
  /** Nothing in this file; the parent may live in an imported file. */
  | null;

const INFRA_KINDS = new Set(["database", "queue", "storage"]);

/**
 * Resolve `<parent>.<child>` the way the model does (#3794): an infra block wins
 * a shared id, a client storage is found by its client, and two same-id clients
 * declaring the child name nothing. Returns where it is declared in this file.
 */
export function findRangeOfDottedRef(
  krsFile: KrsFile,
  parent: string,
  child: string,
): DottedRefLookup {
  const target = resolvePhysicalRef(physicalTargetsOf(krsFile), parent, child);
  if (target.kind === "client") return { range: toLspRange(target.storage.declaration.loc) };
  if (target.kind === "unresolved") {
    return target.parentKind === "infra" ? { range: null, parentIsInfraHere: true } : null;
  }
  const leaf = findInfraLeaf(krsFile, parent, child);
  return leaf ? { range: toLspRange(leaf.loc) } : null;
}

/** The leaf `child` of an infra block `parent` (a reopened block may hold it in any copy). */
function findInfraLeaf(krsFile: KrsFile, parent: string, child: string): KrsNode | undefined {
  const visit = (node: KrsNode): KrsNode | undefined => {
    if (INFRA_KINDS.has(node.kind)) {
      return node.id === parent ? node.children.find((leaf) => leaf.id === child) : undefined;
    }
    for (const c of node.children) {
      const found = visit(c);
      if (found) return found;
    }
    return undefined;
  };
  const roots = [...krsFile.systems, ...krsFile.databases, ...krsFile.queues, ...krsFile.storages];
  for (const root of roots) {
    const found = visit(root);
    if (found) return found;
  }
  return undefined;
}

/**
 * The parent segment of a dotted reference whose last segment is the word at
 * `position`: `WebApp` for the cursor on `Cache` in `resource WebApp.Cache`, or
 * the contents of a quoted parent (`"web-app".Cache`). Null when the word is not
 * preceded by a dot.
 */
export function getQualifierAtPosition(text: string, position: LspPosition): string | null {
  const line = text.split("\n")[position.line];
  if (!line || !/\w/.test(line[position.character] ?? "")) return null;
  let start = position.character;
  while (start > 0 && /\w/.test(line[start - 1])) start--;
  if (line[start - 1] !== ".") return null;
  const before = line.slice(0, start - 1);
  const quoted = /"([^"]*)"$/.exec(before);
  if (quoted) return quoted[1];
  const bare = /(\w+)$/.exec(before);
  return bare ? bare[1] : null;
}

/**
 * Extract the identifier-like word ([\w] characters) around the given position.
 */
export function getWordAtPosition(text: string, position: LspPosition): string | null {
  const lines = text.split("\n");
  const line = lines[position.line];
  if (!line) return null;

  const char = position.character;
  // Return null if cursor is not on a word character
  if (char >= line.length || !/\w/.test(line[char])) return null;

  let start = char;
  let end = char;

  while (start > 0 && /\w/.test(line[start - 1])) start--;
  while (end < line.length && /\w/.test(line[end])) end++;

  return start < end ? line.slice(start, end) : null;
}
