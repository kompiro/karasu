import type { FileSystemProvider } from "../../fs/types.js";
import { ImportResolver } from "../../fs/import-resolver.js";
import type { Diagnostic } from "../../types/ast.js";
import type { Warning } from "../../types/warnings.js";
import type { KrsFile, KrsNode, OrganizationBlock, SystemNode, TeamNode } from "../../types/ast.js";
import { extractView } from "../../view/view-extract.js";
import { extractModelDeployView } from "../../view/deploy-view-extract.js";
import { bareIdView, nodePathRefId } from "../../parser/node-path.js";
import {
  chainPathOf,
  isUnassignedSystem,
  modelPathIn,
  withUnassignedSystem,
} from "../../view/unassigned-system.js";
import { resolveContainerChain } from "../../view/view-path.js";
import { layout } from "../../renderer/layout.js";
import type { ContainerRect } from "../../renderer/layout-types.js";
import { layoutDeploy } from "../../renderer/deploy-layout.js";
import { collectModelWarnings } from "../../resolver/model-warnings.js";
import { getBuiltinStyleSheet } from "../../builtins/default-style.js";
import { exportDrawio, type DrawioNodeMeta, type DrawioPage } from "./drawio-exporter.js";
import { layoutOrganization } from "./org-layout.js";
import { physicalTargetsOf, type PhysicalTargetIndex } from "../../spec/infra-index.js";

/**
 * The top-level nodes of the model, each with the system whose frame it stands in
 * and its path from there. The "Unassigned" frame is no node of the model, so what
 * it holds are roots.
 */
function rootsOf(
  systems: readonly SystemNode[],
): { system: SystemNode; node: KrsNode; path: readonly string[] }[] {
  return systems.flatMap((system) =>
    isUnassignedSystem(system)
      ? system.children.map((node) => ({ system, node, path: [system.id, node.id] }))
      : [{ system, node: system, path: [system.id] }],
  );
}

function metaOfNode(node: KrsNode): DrawioNodeMeta {
  return {
    tags: node.tags.length > 0 ? [...node.tags] : undefined,
    annotations: node.annotations.length > 0 ? [...node.annotations] : undefined,
  };
}

/**
 * Walk the logical node trees of `systems` and collect tags/annotations for every
 * node, keyed by its full path under `nodePathRefId` — the encoding a deploy
 * container's id already uses when it is qualified (#2549) or quoted (#2714).
 * Used so the draw.io exporter can show badges on both leaf nodes (LayoutNode)
 * and containers (ContainerRect) that do not carry these fields directly.
 *
 * The bare-id map cannot serve those containers: two same-named services
 * collide in it, so the last one walked would hand its tags to both. Keying by
 * path makes the container's own id the lookup key, with no aliasing needed.
 */
function collectLogicalMetaByPath(systems: readonly SystemNode[]): Map<string, DrawioNodeMeta> {
  const byPath = new Map<string, DrawioNodeMeta>();
  for (const { system, node: root, path: rootPath } of rootsOf(systems)) {
    const walk = (node: KrsNode, path: readonly string[]): void => {
      byPath.set(nodePathRefId(modelPathIn(system, path)), metaOfNode(node));
      for (const child of node.children) walk(child, [...path, child.id]);
    };
    walk(root, rootPath);
  }
  return byPath;
}

/**
 * The bare-id view of {@link collectLogicalMetaByPath}: one entry per id, the
 * `nodePathRanking` winner's where two nodes share it (#2934), for the lookups
 * that only have an id (ghost cards, broadcast deploy containers).
 */
function logicalMetaById(
  byPath: ReadonlyMap<string, DrawioNodeMeta>,
  krsFile: KrsFile,
): Map<string, DrawioNodeMeta> {
  return bareIdView(byPath, krsFile.nodePathRanking);
}

/**
 * The metadata of each frame, from the node it is drawn from: the last of one of
 * `chains`, or a system of `ghosts`. Two nodes can have one path, such as two `system`
 * blocks of one id, and a map by path holds one of them. The first page draws their
 * frames in the order of the blocks. The frame of a ghost system has no path, and the
 * layout adds these in the order of `ghosts`: the callers, then the others.
 */
function metaOfFrames(
  frames: readonly ContainerRect[],
  chains: readonly (readonly KrsNode[])[],
  ghosts: readonly KrsNode[],
): Map<ContainerRect, DrawioNodeMeta> {
  const left = chains.map((c) => ({ key: nodePathRefId(chainPathOf(c)), node: c.at(-1)! }));
  const ghostsLeft = [...ghosts];
  const byFrame = new Map<ContainerRect, DrawioNodeMeta>();
  for (const frame of frames) {
    const { path } = frame;
    if (path !== undefined) {
      const at = left.findIndex((l) => l.key === nodePathRefId(path));
      if (at >= 0) byFrame.set(frame, metaOfNode(left.splice(at, 1)[0]!.node));
    } else if (frame.ghost) {
      const at = ghostsLeft.findIndex((g) => g.id === frame.id);
      if (at >= 0) byFrame.set(frame, metaOfNode(ghostsLeft.splice(at, 1)[0]!));
    }
  }
  return byFrame;
}

/**
 * What the names of a model point at, without the kinds of the tables, queues and
 * buckets. The view tags the card of an untagged resource by that kind, for the
 * styles that draw.io does not carry, and a card would show it as the author's tag.
 */
function targetsWithoutKinds(krsFile: KrsFile): PhysicalTargetIndex {
  const targets = physicalTargetsOf(krsFile);
  const infra = [...targets.infra].map(
    ([id, block]) => [id, { ...block, leafKinds: new Map<string, string>() }] as const,
  );
  return { ...targets, infra: new Map(infra) };
}

/** Which karasu views to emit as draw.io pages. Defaults to all supported views. */
export type DrawioViewSelection = "all" | "system" | "deploy" | "org";

export interface BuildDrawioOptions {
  /** Which view(s) to include. Defaults to "all". */
  view?: DrawioViewSelection;
}

export interface DrawioBuildResult {
  xml: string;
  diagnostics: Diagnostic[];
  warnings: Warning[];
}

/**
 * Build a draw.io (mxGraph XML) export from a parsed/resolved `KrsFile`.
 * Emits a page per karasu view, including drill-down levels under the
 * system view so each layer becomes its own tab in draw.io.
 */
export function buildDrawio(krsFile: KrsFile, options: BuildDrawioOptions = {}): string {
  const view = options.view ?? "all";
  const pages: DrawioPage[] = [];

  if (view === "all" || view === "system") {
    pages.push(...buildSystemPages(krsFile));
  }

  if (view === "all" || view === "deploy") {
    const deployPage = buildDeployPage(krsFile);
    if (deployPage) pages.push(deployPage);
  }

  if (view === "all" || view === "org") {
    pages.push(...buildOrgPages(krsFile));
  }

  return exportDrawio({ pages });
}

export async function buildDrawioProject(
  entryPath: string,
  fs: FileSystemProvider,
  options: BuildDrawioOptions = {},
): Promise<DrawioBuildResult> {
  const resolver = new ImportResolver(fs);
  const resolved = await resolver.resolve(entryPath);
  const diagnostics = [...resolved.diagnostics];
  // draw.io carries no styles, but the warnings are the model's: the sheets it
  // `@import`s are checked as every other `karasu render` checks them (#3097).
  const warnings = collectModelWarnings(resolved.krsFile, [
    getBuiltinStyleSheet(),
    ...resolved.styleSheets,
  ]);
  const xml = buildDrawio(resolved.krsFile, options);
  return { xml, diagnostics, warnings };
}

/**
 * Emit a page per drill-down level. The top-level page shows all systems, and the
 * nodes outside every system in the "Unassigned" frame (#4484); for every node that
 * has children to draw, a further page is emitted showing its inner view, for the same
 * nodes as the SVG has a level. The frame has no page of its own, and a page below it
 * is named from the node, as in the SVG. Where two nodes have one path, the page is
 * the first one's.
 */
function buildSystemPages(krsFile: KrsFile): DrawioPage[] {
  const systems = withUnassignedSystem(krsFile);
  if (systems.length === 0) return [];
  const pages: DrawioPage[] = [];
  const targets = targetsWithoutKinds(krsFile);

  /**
   * `chain` holds the nodes `viewPath` resolves to, the ones the frames are drawn from,
   * and `labels` are those of the nodes on it that the model declares.
   */
  const emit = (
    viewPath: readonly string[],
    chain: readonly KrsNode[],
    labels: readonly string[],
  ): void => {
    const slice = extractView(systems, [...viewPath], [], [], undefined, targets);
    // As in the SVG, no page for a view without a card: a domain of entities only.
    if (viewPath.length > 0 && slice.childNodes.length === 0) return;
    const layoutResult = layout(slice, { ownerIndex: krsFile.ownerTeamKeys });
    if (layoutResult.nodes.size === 0 && layoutResult.containers.length === 0) return;
    const id = viewPath.length === 0 ? "system" : `system:${viewPath.join(".")}`;
    const name = ["System", ...labels].join(" ▸ ");
    const ghosts = [...slice.callerGhostSystems, ...slice.ghostSystems].map((g) => g.systemNode);
    // The first page has a frame for each system.
    const chains =
      chain.length > 0 ? chain.map((_, i) => chain.slice(0, i + 1)) : systems.map((s) => [s]);
    const frameMetadata = metaOfFrames(layoutResult.containers, chains, ghosts);
    pages.push({ id, name, layout: layoutResult, frameMetadata });
  };

  // Top-level view
  emit([], [], []);

  // Recursively emit a page for each node that has children.
  for (const { system, node: root, path: rootPath } of rootsOf(systems)) {
    const walk = (node: KrsNode, path: readonly string[], above: readonly string[]): void => {
      if (node.children.length === 0) return;
      const labels = [...above, node.label ?? node.id];
      const viewPath = modelPathIn(system, path);
      // Where another node has this path and comes first, the view is that one's.
      const chain = resolveContainerChain(systems, [...viewPath])?.ancestorChain;
      if (chain?.at(-1) === node) emit(viewPath, chain, labels);
      for (const child of node.children) walk(child, [...path, child.id], labels);
    };
    walk(root, rootPath, []);
  }

  return pages;
}

function buildDeployPage(krsFile: KrsFile): DrawioPage | null {
  if (krsFile.deploys.length === 0) return null;
  const slice = extractModelDeployView(krsFile);
  const layoutResult = layoutDeploy(slice);
  // The exporter looks metadata up by the container's id, which is not always
  // the realized node's id — it is quoted when a segment carries the path
  // separator (#2714) and qualified when two containers share a bare id
  // (#2549). Give each such container an entry under the id the lookup uses. The
  // nodes outside every system are in the map too.
  const metaByPath = collectLogicalMetaByPath(withUnassignedSystem(krsFile));
  // Deploy containers are keyed by the realized service id, so the logical
  // tree provides their tags/annotations.
  const metadata = logicalMetaById(metaByPath, krsFile);
  for (const container of slice.containers) {
    // The node's path finds its own metadata rather than a same-named node's. A
    // broadcast ref has none, and takes the entry of the id it names.
    const meta =
      container.nodePath !== undefined
        ? metaByPath.get(nodePathRefId(container.nodePath))
        : container.nodeId !== undefined
          ? metadata.get(container.nodeId)
          : undefined;
    if (meta) metadata.set(container.serviceId, meta);
  }
  // By frame only: a unit can have the id of the service it realizes.
  const frameMetadata = new Map(
    layoutResult.containers.map((c) => [c, metadata.get(c.id) ?? {}] as const),
  );
  return { id: "deploy", name: "Deploy", layout: layoutResult, frameMetadata };
}

function buildOrgPages(krsFile: KrsFile): DrawioPage[] {
  if (krsFile.organizations.length === 0) return [];
  return krsFile.organizations.map((org) => {
    const layoutResult = layoutOrganization(org);
    const id = krsFile.organizations.length === 1 ? "org" : `org:${org.id}`;
    const name =
      krsFile.organizations.length === 1 ? "Organization" : `Organization ▸ ${org.label ?? org.id}`;
    return { id, name, layout: layoutResult, metadata: collectOrgMeta(org) };
  });
}

function collectOrgMeta(org: OrganizationBlock): Map<string, DrawioNodeMeta> {
  const meta = new Map<string, DrawioNodeMeta>();
  const walk = (team: TeamNode): void => {
    // Team nodes in the AST don't carry tags/annotations today, so we just
    // register presence (empty meta) to avoid undefined lookups.
    meta.set(team.id, {});
    for (const child of team.children) {
      if (child.kind === "team") walk(child);
      else meta.set(child.id, {});
    }
  };
  for (const team of org.teams) walk(team);
  return meta;
}
