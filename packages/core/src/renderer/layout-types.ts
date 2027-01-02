import type { GroupAxis } from "../types/group-key.js";
import type { StoreDomains } from "../view/entity-relations.js";
import type { FoldedGroup, FrameEnd, MergedLine } from "./card-edge.js";
import type {
  LogicalNodeKind,
  DeployNodeKind,
  CommonProperties,
  ClientResource,
  ClientCapability,
  LinkEntry,
} from "../types/ast.js";
import type { DomainEdgeDetail } from "../view/view-slice.js";
import type { EdgeDirection, ResolvedLayoutHints } from "../types/style.js";
import type { CategoryId } from "./category-collapse.js";
import type { GroupLabelIndex } from "./group-labels.js";
import type { CrossingMarks } from "./crossing-mark-types.js";
export type { HopMark, JunctionMark, TrunkBand, CrossingMarks } from "./crossing-mark-types.js";
import type { RealizedNode } from "./realized-node.js";
import type { WithheldLabel } from "./withheld-label.js";
export type { WithheldLabel } from "./withheld-label.js";

export type LayoutNodeProperties = CommonProperties & {
  role?: string;
  /** Owning team id (the `data-team-button`) and its full path, organization first (#4237). */
  team?: string;
  teamPath?: readonly string[];
  /**
   * Owning team's declared `label`; the chip falls back to {@link team}, so a card
   * and a `Group by: team` frame title name a team the same way (Issue #2157).
   */
  teamLabel?: string;
  /** Client-only: operation-tied storage resources rendered inline on the card. */
  resources?: ClientResource[];
  /** Client-only: device / browser capabilities rendered inline on the card. */
  capabilities?: ClientCapability[];
};

/**
 * Org-chart node kinds that appear in layouts produced for the org view
 * (currently only the draw.io org exporter emits them as `LayoutNode`s;
 * the main SVG org renderer has its own tree renderer). Kept as a named
 * union so `kind` switches can handle org nodes explicitly instead of
 * receiving smuggled strings via casts.
 */
type OrgLayoutNodeKind = "member" | "team";

export interface LayoutNode {
  kind: LogicalNodeKind | DeployNodeKind | OrgLayoutNodeKind;
  id: string;
  /**
   * Full path of the node this card stands for (canvas scope plus the node's
   * own id), set by the layout for the cards of a logical-view canvas. Ghosts
   * carry none; a collapse stub's names no declared node (#4356). The renderer
   * emits it as `data-node-path` in the `nodePathRefId` text form so a click
   * can name exactly one node where `data-node-id` names a set (#2917): two
   * systems may both declare `Api`, and the multi-system root draws both.
   */
  path?: readonly string[];
  /** Path of the node a ghost card shows, as its id may be a key (#4038): `data-source-node-path`. */
  sourcePath?: readonly string[];
  /** What its edges call the card, where one of another system has its id (#4411): `data-node-key`. */
  key?: string;
  label: string;
  /** Source-node tags (e.g. `external`, the collapse-stub marker). Used by the
   * renderer to detect collapsible categories and stubs (Issue #1821). */
  tags?: string[];
  annotations?: string[];
  properties: LayoutNodeProperties;
  descriptionSummary?: string;
  linkCount: number;
  /** What the table of an entity links to (#4532). Its documents share the card's 📖. */
  tableLinks?: readonly LinkEntry[];
  hasChildren: boolean;
  hasDescription: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  ghost?: boolean;
  folded?: FoldedGroup;
  /**
   * Set on a ghost card placed in the ghost band (#2823), with the side of the
   * focus frame it sits on. Such a card counts as a card of a row for routing
   * (`isRowCard`); ghost users and ghost systems leave it unset.
   */
  ghostBand?: "above" | "below";
  /** Optional sub-label rendered below the main label (e.g., parent service name for ghost domains). */
  subLabel?: string;
  /**
   * Boundaries this node belongs to whose frame could **not** be widened to
   * enclose it (#2179) — the 縮退 fallback. The renderer draws one `◇ <label>`
   * tab per entry on the card's bottom edge, in that frame's stroke language, so
   * a membership the geometry cannot show is still readable on the card.
   *
   * Expect this to be the common outcome rather than the exception: reaching is
   * refused whenever the corridor to the card holds a non-member (縮退規則 4).
   */
  degradedBoundaries?: readonly { id: string; label: string; hueIndex: number }[];
  /**
   * The card's top-right corner lane — the annotation chip plus the i / D
   * buttons (#2420). Stamped by the renderer, which is where resolved styles
   * (and so the chip's measured width) are known; consumers read it to keep
   * clear of the corner, notably the edge-port keep-outs of #2422.
   *
   * The reservation assumes the buttons this node's data allows, whether or
   * not a given render draws them, so it does not move between the app and a
   * static export.
   */
  chipZone?: Rect;
}

export interface LayoutEdge extends MergedLine {
  from: string;
  to: string;
  label?: string;
  /** `KrsEdge.to`, when it is a path into the card at `to`; what style and diff state key on. */
  writtenTo?: string;
  /** `edgeOwnStyleKey` of the edge. A collapse stub finds no entry under it. */
  styleKey?: string;
  fromPoint: { x: number; y: number };
  toPoint: { x: number; y: number };
  /** "sync" (`->`) or "async" (`-->`); needed to disambiguate canonicalId in the SVG output. */
  kind?: "sync" | "async";
  /**
   * Derived between two services from their domain edges (`tags: ["implicit"]`):
   * its label is one domain edge's or `N domain edges`, so `edgeDiffKey` leaves it out (#4102).
   */
  implicit?: boolean;
  /**
   * The resolver-derived canonical id for `edge#<id>` style selectors. Mirrors
   * `KrsEdge.canonicalId`; left undefined for edges that lost their id to a
   * base collision or for synthetic layout-only edges (ghosts, delivers, etc.)
   * that aren't represented as a single KrsEdge.
   */
  canonicalId?: string;
  ghost?: boolean;
  /** A routed loop of the deploy view, whose edges are all `ghost` (`routeDeployLoops`). */
  loop?: boolean;
  /** Set where one end is the service this page is of: its frame, not a card. */
  frameEnd?: FrameEnd;
  /**
   * A ghost band edge (#2823): a ghost entity or ghost domain relation. It is
   * still drawn muted (`ghost`), but the routing chain routes it like any other
   * edge (`isPeripheralEdge`). Ghost user and ghost system edges leave it unset.
   */
  band?: boolean;
  cyclic?: boolean;
  /** Constituent domain edges for aggregated "N domain edges" implicit service edges. */
  domainEdges?: DomainEdgeDetail[];
  /**
   * This edge's compare-mode state, resolved while the edge was laid out rather
   * than looked up later by `edgeKey` (#2756).
   * Only the multi-system root sets it, and it exists because that key is not
   * unique there: two system frames may each draw an `Api->Store`, so one shared
   * keyed map has to answer for both and the last writer decides. A removal in
   * one system then reads back as `unchanged` and disappears from the diff.
   * Unset elsewhere, where the keyed lookup stays the answer.
   */
  diffState?: string;
  /**
   * The `LayoutResult.nodes` keys of this edge's endpoints, set on every edge
   * of the multi-system root (#2934, #4139). There the map is keyed by (system,
   * id), so the bare `from` / `to` cannot name the card when two systems both
   * hold an `Api`; the draw.io exporter and the mutual-pair search resolve the
   * endpoints through these. Elsewhere `from` / `to` are the map keys.
   */
  fromKey?: string;
  toKey?: string;
  /** Mirrors `KrsEdge.description`: prose from the edge property block (#2543). */
  description?: string;
  /** Mirrors `KrsEdge.links`: `link` rows from the edge property block (#2543). */
  links?: LinkEntry[];
  /**
   * Mirrors `KrsEdge.facets`: the facets this edge belongs to (#2544).
   *
   * The overlay resolves an edge's membership from **this field**, never from a
   * membership map keyed by id: an edge's `canonicalId` is `undefined` whenever
   * its base form collided and no `#id` disambiguated it (ADR-1096), so an
   * id-keyed lookup silently loses exactly those edges.
   *
   * On a derived edge — an aggregated `"N domain edges"`, a collapse stub —
   * this holds the **union** over what it folds, so a fold never makes the
   * overlay go dark on membership the reader can no longer see individually.
   */
  facets?: string[];
  /** Mirrors `KrsEdge.syntheticLabel`: `label` is machine-generated (W/R markers, aggregation counts), not authored. */
  syntheticLabel?: boolean;
  /**
   * Optional intermediate points for orthogonal routing (skip-layer edges).
   * When set, the edge renders as a polyline `fromPoint → ...waypoints → toPoint`.
   * When unset/empty, renders as a straight line `fromPoint → toPoint`.
   * See ADR-968.
   */
  waypoints?: { x: number; y: number }[];
  /**
   * 0-based index inside a parallel-edge bundle (edges sharing `(from, to)`).
   * Set together with `bundleSize` only when `bundleSize >= 2`. Used by the
   * renderer to slide labels along the edge so parallel labels don't stack.
   * See ADR-1185.
   */
  bundleIndex?: number;
  /** Total number of edges in this edge's parallel bundle; ≥ 2 when set. */
  bundleSize?: number;
  /**
   * Set by the Group-by router (`routeGroupedEdges`, #1859) when an edge runs
   * against the top-to-bottom group flow (its target band sits above its source
   * band). The renderer dashes such edges — unless the author set an explicit
   * `stroke-style` — so backward inter-group dependencies stand out (a Conway
   * observation). See ADR-1859.
   */
  groupBackward?: boolean;
  /**
   * Set by the aggregation-trunk pass (`aggregateGroupTrunks`, #1859 P2c-B) to
   * the shared target's id (`bundleEnd`) when this edge is merged onto a target's trunk spine
   * with ≥ 1 other edge. Edges sharing a `trunkId` run down one vertical lane
   * and enter the target once; the elbow (`waypoints[0]`) where each stub meets
   * the spine is the merge point P2c-C marks with a junction dot. Edge identity
   * is preserved (the line is still its own `LayoutEdge`).
   */
  trunkId?: string;
  /**
   * The mirror of `trunkId` (#2885): set by `aggregateGroupSourceTrunks` to the
   * shared source's id (`bundleEnd`) when this edge leaves that source on one spine with ≥ 1
   * other edge and branches off at its own target's row. Siblings share the
   * source exit and the spine down to where each leaves; the branch
   * (`waypoints[last]` onward) is the edge's own. Never set together with
   * `trunkId`: a shared target is claimed first.
   */
  outTrunkId?: string;
  /**
   * Index into `waypoints` of the elbow where this edge meets its shared
   * spine: where it joins (`trunkId`) or leaves (`outTrunkId`) it. Set by the
   * lane bundles of `distributeGutterLanes` (#2958), whose routes may carry
   * channel elbows before or after the spine. Unset for the trunk passes'
   * 2-waypoint routes, where the elbow is `waypoints[0]` (fan-in) or the last
   * waypoint (fan-out).
   */
  trunkJoin?: number;
  /**
   * One half of a mutual pair drawn as one line (#3027, `mutual-pair.ts`): the
   * route runs from the split, not the source card, to this edge's own target.
   */
  pairHalf?: boolean;
}

/** Axis-aligned box. The unit `ContainerRect.coverage` is built from. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ContainerRect extends RealizedNode {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  ghost: boolean;
  /**
   * The rects this frame actually covers (#2179): its band body first, then one
   * strip per out-of-band member it reaches. Set only when a frame reaches — a
   * plain frame leaves it `undefined`, its single rect being the degenerate case.
   *
   * The recorded `x/y/width/height` stay the **band body** even when this is set.
   * The title is drawn from them, and growing them drops it onto the very card
   * the strip wraps (measured on the prototype). Anything asking "what does this
   * frame cover?" — the renderer's outline, routing obstacles, the
   * false-containment guard — must read this, not the bounding box: an L-shaped
   * frame's bbox includes rows it does not enclose.
   */
  coverage?: readonly Rect[];
  /**
   * Position of this boundary in the declared group order (#2179), which the
   * renderer maps to a hue in `DiagramPalette.boundaryHues`. Set on the boundary
   * axis only; team frames leave it `undefined` and stay monochrome.
   *
   * Boundary frames overlap by design, and with one shared stroke colour the
   * overlap reads as *nesting* — the prototype's two plates differed in colour
   * alone. The hue is what makes multi-containment legible, not decoration.
   */
  hueIndex?: number;
  /**
   * Kind band marker (deploy view, #1738). Set on the job band wrapper and its
   * member containers so the renderer can emit `data-kind-band` for styling /
   * e2e hooks. `undefined` for ordinary containers.
   */
  kindBand?: "job";
  /**
   * Ghost band frame marker (#2823): a muted frame grouping two or more ghosts
   * of one foreign domain (entity view) or foreign service (service view) on
   * one side of the focus frame. A band frame is not a ghost *ancestor*, so it
   * keeps `ghost: false`; anything that looks for the focus frame as the
   * container that is not a ghost must also skip this marker. It has no
   * `path`: it is not a node, so it takes no node style and is not a drill
   * target. `renderBandFrame` draws it.
   */
  ghostBand?: "above" | "below";
  /**
   * Group boundary-frame marker (system-view Group by, #1858). When set, the
   * renderer draws this container as a dashed group frame (full opacity, unlike
   * a ghost) with the group label. `undefined` for ordinary containers.
   */
  group?: boolean;
  /**
   * The team/group id this frame encloses (system-view Group by, #1858). Set
   * together with `group`; drives the ⊖/⊕ collapse control's
   * `data-collapse-group` so the app can toggle this group.
   */
  groupId?: string;
  /**
   * Which "Group by" axis minted this frame (#2269). Set together with `group`.
   *
   * The renderer needs it to know which id space `groupId` names before it looks
   * a style override up: a boundary id on the boundary axis, an org team id on
   * the team axis. Inferring the axis from `hueIndex` being absent would be
   * wrong — a boundary frame on an expanding canvas carries no hue either, and a
   * `#<id>` rule naming a node would then leak onto it.
   */
  groupAxis?: "team" | "boundary";
  /**
   * In-place expansion marker (#1921). Set together with `group` when this frame
   * is a container expanded in place (its domain children shown inside). Drives
   * the ⊖ collapse control's `data-expand-node` so the app can un-expand it.
   */
  expanded?: boolean;
  /** The expanded container's own node id (#1921), carried by `data-expand-node`. */
  nodeId?: string;
  /** Full path of `nodeId`: a card on the canvas may share its id (#4383). */
  nodePath?: readonly string[];
  /** On the root of several systems, the key `nodeId`'s card would have (`LayoutEdge.fromKey`). */
  nodeKey?: string;
  /**
   * Full path of the logical node this frame stands for: a root-view system
   * frame, a drilled view's focused container, or one of its ancestors. The
   * renderer resolves the frame's style by it, so a system named like a service
   * elsewhere keeps its own frame style (#2934). Unset on frames that are not a
   * node of the model (group, boundary, deploy, ghost-system frames).
   */
  path?: readonly string[];
}

export interface LayoutResult {
  nodes: Map<string, LayoutNode>;
  edges: LayoutEdge[];
  containers: ContainerRect[];
  width: number;
  height: number;
  /**
   * Where the renderer takes a card's element id (`data-node-id` and every
   * per-node lookup keyed by it) from. Unset: `LayoutNode.id`, the node's own
   * bare id. `"key"`: the `nodes` Map key, which the deploy layout uses as the
   * identity (`<container>::<unit>`, one card per placement). The multi-system
   * root scopes its Map key by system so two same-named nodes both survive the
   * merge (#2917), but keeps emitting the bare id, so it leaves this unset.
   */
  nodeIdentity?: "key";
  /**
   * Row-width budget the canvas search settled on (#2593), reported so a test
   * or a debugging session can see *which* candidate produced this canvas.
   *
   * Deliberately an output and never an input: ADR-2521 rejected
   * canvas-dimension flags on the shared helpers, and a `widthBudget` a caller
   * could pass in would be one — two contracts hiding behind one function.
   * Equal to the mode's `MAX_LAYER_WIDTH` whenever no wider budget produced a
   * smaller canvas, which is the observable form of "this view kept the layout
   * it already had".
   */
  widthBudget?: number;
  /**
   * Whether any row break came from the width budget rather than from the
   * balanced-grid column count (#2593). False means a wider budget produces
   * the identical placement, so the search stops instead of re-laying out
   * every candidate — the common case, since most views never fill a row.
   */
  widthBound?: boolean;
  /**
   * How many times the placement ran after the width-budget search (#2608):
   * 1, plus one when the first pass through the routing chain found a channel,
   * a row or a frame side short of room, so the rows were re-placed with that
   * room reserved, plus one for each label-room candidate (#3036). At most 4:
   * every reservation and candidate is measured on the first pass alone, so
   * the count is an upper bound stated by construction, not a convergence
   * loop. An output, like `widthBudget`, so a test can pin "the default gaps
   * sufficed" without a flag that could steer the layout (ADR-2521).
   */
  placementPasses?: 1 | 2 | 3 | 4;
  /**
   * The label room this placement kept (#3036): `"channels"` when the channels
   * between rows were opened by the labels the first pass could not seat,
   * `"channels+rows"` when the gaps inside rows were opened as well (with
   * whatever channel room those labels asked for, none included). Unset when no
   * candidate seated strictly more labels than the placement without it. An
   * output, like `placementPasses` (ADR-2521).
   */
  labelRoom?: "channels" | "channels+rows";
  /**
   * True when measurement compensated for shape content insets (#2366 F):
   * a shapeForNode hook was supplied and the display mode is not the
   * fixed-card icon mode. renderFromLayout applies inset-aware text layout
   * only when set — a hook-less layout (deploy view, drawio, bare tests)
   * measured padding-only, and drawing with insets anyway would re-wrap
   * text into space the card never reserved.
   */
  shapeInsetsApplied?: boolean;
  /**
   * Diff state re-keyed onto the stub edges of a collapsed group or category,
   * keyed by the render lookup form `edgeKey` (#1886). Present only when
   * something collapses in compare/diff mode; `renderEdgeLayer` (edge-layer.ts) merges it over
   * `edgeDiffState` so a re-targeted stub edge keeps its diff decoration.
   */
  foldedEdgeDiffState?: Map<string, string>;
  /**
   * Selected-facet membership re-derived onto collapse stubs, keyed by stub id
   * (#2174). Present only when something collapsed while the overlay was on.
   * Without it a collapsed group would drop its overlay entirely, reading as
   * "nothing here belongs" rather than "the members are folded away" — the same
   * re-derivation `foldedEdgeDiffState` does for diff state (TPL-1886).
   */
  foldedFacetMembership?: Map<string, string[]>;
  /**
   * Hop/junction crossing marks for the system view (#1859 P2c-C). Set by every
   * single-system layout — grouped and, since #1956, ungrouped (Group by: none) —
   * from final coordinates. Junction dots and bands appear wherever edges share a
   * spine: the trunk passes run grouped only, and the lane bundles of #2958 run
   * in both modes.
   * Multi-system (`layoutMultipleSystems`) leaves it unset (straight-line edges,
   * out of scope). The renderer emits a `crossing-marks` layer on top of the edges
   * when present. See ADR-1859.
   */
  crossingMarks?: CrossingMarks;
  /**
   * Memberships this canvas resolved to a 縮退 tab instead of a frame (#2179),
   * in the order the frames were built. The renderer turns each into the info
   * diagnostic `boundary-membership-not-drawn`.
   *
   * Kept alongside `LayoutNode.degradedBoundaries` rather than derived from it
   * because the diagnostic names the boundary by **id** while the tab shows its
   * label, and only the geometry pass knows both (TPL-2167).
   */
  degradedMemberships?: readonly { nodeId: string; boundaryId: string }[];
}

export type DisplayMode = "shape" | "icon";

/**
 * Optional render toggles for the `layout()` entry point (layout.ts). Every field is optional; a bare
 * `layout(viewSlice)` lays out with defaults. An object rather than positionals,
 * so that no two alike params can be slot-swapped (#1875).
 */
export interface LayoutOptions {
  /** `KrsFile.ownerTeamKeys`; a bare team id as the value is read too. */
  ownerIndex?: Map<string, string>;
  /**
   * Resolved shape name for a node (from the style cascade). measureNode
   * uses it to grow cards whose shape insets exceed the base padding
   * (#2366 proposal F — practically the hexagon's 20% notches and wide
   * clouds). Callers without resolved styles (drawio export, bare-layout
   * tests) omit it; measurement then assumes padding-only clearance,
   * matching the pre-F behavior.
   */
  shapeForNode?: (
    id: string,
    annotations: readonly string[],
    /** The card's full path, when it has one, so a shared id measures its own shape (#2934). */
    path?: readonly string[],
  ) => string | undefined;
  /** A node's border width, looked up like {@link shapeForNode}: a medallion is stroked with it. */
  borderWidthFor?: (id: string, annotations: readonly string[], path?: readonly string[]) => number;
  /**
   * The corner lane a node's chrome occupies (#2420), so ports can keep out of
   * it (#2422). Injected rather than computed here because the lane's width
   * comes from the resolved badge style, which layout does not resolve; the
   * renderer supplies it, and callers without styles simply get no keep-out.
   */
  chipZoneFor?: (node: LayoutNode) => Rect | undefined;
  /**
   * A key over how an edge's line is drawn (colour, width, stroke style, diff
   * state), which only the renderer resolves (#3027). A mutual pair with equal
   * keys is drawn as one line (TPL-3027); omitted (draw.io, bare layout), none is.
   */
  edgeLineKey?: (edge: LayoutEdge) => string | undefined;
  /**
   * The renderer's label pass, run on a placement: the labels it could not seat
   * under `label-display: auto`, at their default anchors, with the box the pass
   * tested (#3036). `layout()` opens room for them and keeps a candidate only
   * when it seats strictly more; omitted (draw.io, bare layout), none is tried.
   */
  withheldLabels?: (result: LayoutResult) => readonly WithheldLabel[];
  /**
   * The renderer's label pass, run on the canvas's own edges: the boxes of the
   * labels it draws, at the places it seats them (#3889). A canvas with a loop is
   * sized by them (#4098), and the ghost band's lines, routed after the canvas's,
   * keep off them. A band line is no obstacle to a canvas label (#2360), so the
   * boxes are the drawn ones except where a band line moves a mutual pair's split or
   * a loop, or a band label an author positioned is in the way (`canvasLabelsOf`).
   * Omitted (draw.io, bare layout), nothing looks at labels.
   */
  canvasLabelBoxes?: (result: LayoutResult) => readonly Rect[];
  /**
   * `teamKey` → declared `label`, from `buildTeamLabelIndex`. Supplies the chip's
   * display string on every axis (the group-frame titles get theirs from
   * `groupLabels`, which only exists when grouping by team). Omitted → the chip
   * falls back to the team id (Issue #2157).
   */
  teamLabels?: ReadonlyMap<string, string>;
  /**
   * Declared-boundary axis (P2b): node id → every boundary it is declared in
   * (#2178). Selected as the grouping axis when `groupBy === "boundary"`;
   * `ownerIndex` remains the team badge source regardless of axis. The banded
   * layout places each node in its primary boundary (`primaryBoundaryOf`),
   * except where a boundary with no band of its own claims one of its shared
   * members (`resolvePlacementAxis`, #2176); the rest of the membership is
   * carried for the views that draw it (#2179).
   * See ADR-2161 (docs/adr/2161-boundary-membership-1n.md).
   */
  boundaryMembership?: Map<string, string[]>;
  /**
   * Membership from `boundary` blocks declared inside a node block (#2036),
   * keyed by declaring scope (see `boundaryScopeKey`). Only the entry for the
   * canvas being drawn applies, so a scoped boundary frames its own level and
   * nowhere else — unlike `boundaryMembership`, which is model-wide.
   */
  scopedBoundaryMembership?: Map<string, Map<string, string[]>>;
  /**
   * Selected-facet membership per node id, already resolved against the
   * selection (`resolveFacetOverlay`). Layout needs it only to re-derive the
   * decoration onto collapse stubs — placement and geometry never read it, which
   * is what keeps the overlay orthogonal to the Group-by axis.
   */
  facetMembership?: ReadonlyMap<string, readonly string[]>;
  /**
   * The same per node full path (`FacetOverlay.membershipByPath`). A folded
   * card contributes what *it* declared to its stub, read by its path (#2934);
   * omitted → by bare id from {@link facetMembership}.
   */
  facetMembershipByPath?: ReadonlyMap<string, readonly string[]>;
  /** Known-facet order, so a stub's folded membership stacks like every other element's. */
  facetOrder?: readonly string[];

  /**
   * Every group id the model *declares* on the active axis, in declaration
   * order (`declaredGroupOrderOf` in group-labels.ts). Groups the axis map cannot
   * name — a boundary whose members are all claimed by an earlier one, or one
   * with no `contains` at all — would otherwise not exist for the band
   * machinery at all, because their order was derived from the axis map's
   * values (TPL-2161, #2178). Appended after the axis order, so the order of
   * groups that do have members is exactly what it was before.
   *
   * On the boundary axis this also drives the claim in `resolvePlacementAxis`
   * (#2176): a group named here but absent from the axis is one that may take a
   * shared member, so what changes is no longer only the order — which groups
   * end up with members can change too.
   */
  declaredGroupOrder?: readonly string[];
  /**
   * Node id → diff state in compare/diff mode, from `nodeDiffState` upstream.
   * Only the boundary axis reads it, and only to cut a `removed` node back to
   * its primary membership before placement (`placementMembership`, #2176): the
   * rest of its membership was backfilled purely so it could return to its
   * former frame (ADR-1886), and a node the model no longer has must not decide
   * where the live ones go.
   */
  nodeDiffState?: ReadonlyMap<string, string>;
  /**
   * The same keyed by each card's full path (`nodePathRefId`), from
   * `nodeDiffMetaByPath` upstream. Read first, so on the multi-system root a
   * card is cut back by its own state rather than a same-named card's in
   * another frame (#3126).
   */
  nodeDiffMetaByPath?: ReadonlyMap<string, { readonly state: string }>;
  /**
   * Declared group labels for the active axis (#2133), from
   * `buildGroupLabelIndex`. Resolved per canvas via `groupLabelsFor`; scoped
   * entries are keyed by their scope-qualified group id (#2036), so the model
   * and scoped maps never contend. Titles the group frames; omitted → frames
   * fall back to the (display) group id.
   */
  groupLabels?: GroupLabelIndex;
  displayMode?: DisplayMode;
  layoutHints?: Map<string, ResolvedLayoutHints>;
  /**
   * `ResolvedStyles.layoutHintsByPath`: each logical node's own hints by full
   * path, so a card sharing its id with another is placed by its own `column`
   * (#2934). Read through `canvasLayoutHints`; omitted → the bare map alone.
   */
  layoutHintsByPath?: Map<string, ResolvedLayoutHints>;
  edgeDirections?: Map<string, EdgeDirection>;
  collapsedCategories?: ReadonlySet<CategoryId>;
  groupBy?: GroupAxis;
  /** What `groupBy: "domain"` groups by: each table of a `database` canvas (#4540). */
  storeDomains?: StoreDomains;
  collapsedGroups?: ReadonlySet<string>;
  /**
   * Per-edge diff state keyed by `edgeKey` (compare/diff mode). Passed
   * through to `collapseGroups` so a collapsed team's re-targeted stub edges
   * keep their diff decoration, re-keyed onto the stub id (#1886).
   */
  edgeDiffState?: ReadonlyMap<string, string>;
}
