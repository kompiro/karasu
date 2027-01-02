import type { KrsNode, KrsEdge, NodeIdPath } from "../types/ast.js";
import { nodePathIdentityKey } from "../parser/node-path.js";
import type { MappedTable } from "./mapped-table.js";

/**
 * A single constituent domain edge that was aggregated into an implicit service edge.
 * Used to populate the detail panel when the user clicks "N domain edges".
 */
export interface DomainEdgeDetail {
  fromDomainId: string;
  fromDomainLabel: string;
  toDomainId: string;
  toDomainLabel: string;
  label?: string;
  /**
   * Set only in diff mode: indicates whether this constituent edge was
   * added, removed, or unchanged between before/after. Consumed by
   * EdgeDetailPanel to render +/- markers.
   */
  diffState?: "unchanged" | "added" | "removed";
}

/**
 * ViewPath identifies the drill-down position in the hierarchy.
 * [] = root system view (shows systems[0])
 * ["ECPlatform", "ECommerce"] = ECommerce service inside ECPlatform system
 * ["ECPlatform", "ECommerce", "Order"] = Order domain inside ECommerce
 *
 * path[0] is the system ID when it matches a known system. A path with no
 * system segment names a top-level (Unassigned) node, e.g. ["Payment"], and
 * falls back to a real system's child only when no top-level node walks it
 * (`resolveContainerChain` in `view-path.ts`, #3113).
 */
export type ViewPath = string[];

/**
 * An external system referenced via a cross-system edge, along with the specific
 * services inside it that are referenced.
 */
/**
 * One node drawn inside a ghost system frame. Before #2577 this was the
 * `KrsNode` alone, because a ghost was always a system's *direct* child and
 * `SystemId.ChildId` reconstructed its path. Deep qualifiers (`Shop.Checkout.Payment`)
 * break that arithmetic, so the resolved path travels with the node.
 */
interface GhostService {
  node: KrsNode;
  /** Full path rooted at the frame's system id (#2548). */
  path: NodeIdPath;
  /**
   * Layout key, and the ghost's end of its edges: the path as `nodePathRefId`
   * writes it (`Shop.Api`), with more in front of it when that is taken: by
   * the service on the canvas, a child of it or a user (`"Shop.Api"`, #3490), or by
   * the card of the same service among the callers (#4347).
   */
  key: string;
  /**
   * Labels of the nodes between the frame and this one, joined with ` › `, shown
   * muted under the card. Absent for a direct child, which is every ghost that
   * existed before deep qualifiers — so existing frames are unchanged.
   */
  subLabel?: string;
}

export interface GhostSystem {
  systemNode: KrsNode;
  visibleServices: GhostService[];
}

/**
 * An edge with an end that a view renamed: it is a ghost there, or a domain of an
 * expanded service (#4383), named by the card's key (`Portal.Web`). `written` is the edge before that, as the page of
 * its source spells it or, for an edge to another system or to an entity, as the
 * model does. A
 * style rule matches either, so `edge[from=Web]` reaches the edge on both pages.
 * `idTo` is the target in the id of the edge, where the model may write it in more
 * than one way (#4502).
 */
export interface RespelledEdge extends KrsEdge {
  written?: KrsEdge;
  idTo?: string;
}

export interface GhostUser {
  node: KrsNode;
  /**
   * Layout key, and the user's end of its edges: the bare id, or `<system>.<user>`
   * when another card on the canvas holds that id (#4345), in a compare on either side (#4346).
   */
  key: string;
  /** Full path of the user, so the card is styled as that node whatever its {@link key}. */
  path: NodeIdPath;
}

export interface GhostDomain {
  node: KrsNode;
  /**
   * Layout key, and the ghost's end of its edges: the bare domain id, or
   * `<service>.<domain>` when another node on the canvas holds that id (#4038).
   */
  key: string;
  /** Full path of the domain, so the card is styled as that node whatever its {@link key}. */
  path: readonly string[];
  /** Label of the service that owns this domain — shown as sub-label on the ghost node. */
  parentServiceLabel: string;
  /**
   * Id of the service that owns this domain. The ghost band (#2823) groups
   * ghost domains per owning service by this, not by the label, which two
   * services may share.
   */
  parentServiceId: string;
}

export interface GhostEntity {
  /** The foreign entity node (its `id` is the bare entity id). */
  node: KrsNode;
  /**
   * Label of the domain that owns this entity, shown as the sub-label of the ghost
   * or as the title of its frame. Where another domain on the canvas shows the same
   * label from a service of another label, the service comes first (`Web › Account`).
   */
  parentDomainLabel: string;
  /**
   * Id of the domain that owns this entity. The ghost band (#2823) groups ghost
   * entities per owning domain by this, not by the label, which two domains may
   * share. The domains of two services may share an id too: the later one goes by
   * its path (`Billing.Order`), as far up as it takes to tell it apart (#3490).
   */
  parentDomainId: string;
  /**
   * Qualified `<domainId>.<entityId>` key. Ghost entities are keyed and laid out
   * by this (not the bare id) because entity ids are only warning-level unique
   * (`entity-anchor-collision`), so two foreign entities could share a bare id.
   * Where two share this too (a domain id used in two services), the later one's
   * key takes in more of its path (`Billing.Order.Item`, #3490).
   */
  key: string;
  /** Full path of the entity, so the card is styled as that node whatever its {@link key}. */
  path: readonly string[];
}

export interface ViewSlice {
  containerNode: KrsNode | null;
  childNodes: KrsNode[];
  childEdges: RespelledEdge[];
  ancestorChain: KrsNode[];
  /** Service view only: the users connected to this service. */
  ghostUsers: GhostUser[];
  /** Service view only: the edges between them and this service, the user's end being its `key`. */
  ghostUserEdges: RespelledEdge[];
  /** Root view only: all systems for parallel display. Empty at other levels. */
  systems: KrsNode[];
  /**
   * Edges that end in another system, or deeper than the children of their own:
   * all of them on the root view, the second sort on the page of one system.
   */
  crossSystemEdges: KrsEdge[];
  /** Service view only: external systems referenced via cross-system edges (outgoing). */
  ghostSystems: GhostSystem[];
  /** Service view only: the cross-system edges targeting ghost systems (outgoing). */
  ghostSystemEdges: RespelledEdge[];
  /** Service view only: external systems that call into this service (incoming). */
  callerGhostSystems: GhostSystem[];
  /**
   * Service view only: incoming cross-system edges from caller ghost systems.
   * Edge format: from = "CallerSystemId.CallerServiceId", to = containerId.
   */
  callerGhostSystemEdges: RespelledEdge[];
  /**
   * Service view only: domains in other services connected via cross-service domain edges.
   * Each entry pairs the foreign domain node with its parent service label for display.
   */
  ghostDomains: GhostDomain[];
  /**
   * Service view only: cross-service domain edges connecting this service's domains
   * to ghost domains in other services (both outgoing and incoming).
   */
  ghostDomainEdges: RespelledEdge[];
  /**
   * Entity view only: entities in other domains connected to this domain's
   * entities via a cross-domain relation (both outgoing and incoming), rendered
   * as muted ghosts. Cross-domain relations use qualified `DomainId.EntityId`
   * targets (bare ids are intra-domain only).
   */
  ghostEntities: GhostEntity[];
  /**
   * Entity view only: the cross-domain relation edges to/from ghost entities.
   * Endpoints are normalized so the foreign endpoint is the qualified
   * `DomainId.EntityId` key (`nodePathRefId`, so a dotted id is quoted) and the local endpoint is the bare local entity id,
   * matching how {@link GhostEntity} and local child nodes are keyed in layout.
   */
  ghostEntityEdges: RespelledEdge[];
  /** Entity view only: the table of each card that maps to one, ghosts included (#4532). */
  mappedTables?: ReadonlyMap<KrsNode, MappedTable>;
  /**
   * Maps dot-notation resource node IDs (e.g. "OrderDB.OrderTable") to the
   * resolved label of the referenced infra sub-resource (e.g. "注文テーブル").
   * Used to display the infra-defined label instead of the raw ID.
   */
  resourceLabelMap: ReadonlyMap<string, string>;
  /**
   * Maps dot-notation resource node IDs (e.g. "OrderDB.OrderTable") to the
   * inferred style tag (e.g. "table", "queue", "storage").
   * Used to automatically apply resource[table]/resource[queue]/resource[storage]
   * style rules to dot-notation resource nodes that have no explicit tags.
   */
  resourceInferredTagsMap: ReadonlyMap<string, string>;
  /**
   * Maps `edgeKindKey` of an implicit service edge to its constituent domain edges:
   * the ones aggregated into an "N domain edges" edge, or the one a single
   * passthrough re-anchors (#4179). The detail panel lists them from two rows on.
   */
  implicitEdgeDetails: Map<string, DomainEdgeDetail[]>;
  /**
   * Root view only: per-system-frame edge sets, keyed by {@link systemFrameKey} (#2756).
   *
   * The multi-system / `__unassigned__` root lays each system out in its own
   * frame and reads its entry here; {@link childEdges} is the union over all of
   * them, for the consumers that want the whole canvas (style resolution,
   * canonical edge ids, the compare-mode merge) rather than one frame.
   *
   * Absent on every other view, and a missing entry makes the layout fall back to
   * `withChildAnchoredEdges` (`anchored-edges.ts`) — so a hand-built slice keeps
   * working.
   */
  systemEdges?: ReadonlyMap<string, SystemFrameEdges>;
  /**
   * Containers expanded in place (#1921): each entry names a service whose
   * domain children were spliced into `childNodes` as a boundary-frame band.
   * The layout bands the members contiguously and draws a titled frame; empty
   * on every view except the root system view with expansion active. Of the first
   * system frame; {@link frameCardsOf} answers for each.
   */
  expandedFrames: ExpandedFrame[];
  /**
   * The domains those frames brought onto the canvas, by the id of their card in
   * `childNodes`. In a compare, the ones of both sides. Read it through
   * {@link splicedPath}, not from the card's id.
   */
  splicedCards?: ReadonlyMap<string, SplicedCard>;
}

/**
 * A domain drawn on the system view because its service is expanded in place.
 * Its card has the domain's id, or a key (`Order/Order`) where another card or an
 * expanded service has that id (#4383): the canvas knows each card by one id.
 */
export interface SplicedCard {
  serviceId: string;
  domainId: string;
  /** What the domain inherits when it has no annotation of its own. */
  serviceAnnotations: readonly string[];
}

/** The path of the card `id` below the canvas scope: through its service for a spliced domain. */
export function splicedPath(slice: Pick<ViewSlice, "splicedCards">, id: string): string[] {
  const card = slice.splicedCards?.get(id);
  return card === undefined ? [id] : [card.serviceId, card.domainId];
}

/**
 * One container expanded in place in the system view (#1921). Its `memberIds`
 * are the ids of the domain cards spliced into the sibling grid ({@link SplicedCard}); `label` titles the
 * boundary frame the layout draws around that contiguous band.
 */
export interface ExpandedFrame {
  containerId: string;
  label: string;
  memberIds: string[];
}

/** The cards of one system frame, and what in-place expansion made of its services. */
export interface FrameCards {
  childNodes: KrsNode[];
  expandedFrames: ExpandedFrame[];
  splicedCards: ReadonlyMap<string, SplicedCard>;
}

const NO_SPLICED_CARDS: ReadonlyMap<string, SplicedCard> = new Map();

/**
 * The cards of the `index`-th system frame of a root canvas. Those of the first one are
 * the slice's own, which the canvas of a lone system draws; the others are kept beside
 * their edges (#4096).
 */
export function frameCardsOf(
  slice: Pick<
    ViewSlice,
    "childNodes" | "expandedFrames" | "splicedCards" | "systemEdges" | "systems"
  >,
  index: number,
): FrameCards {
  if (index === 0) {
    const { childNodes, expandedFrames, splicedCards = NO_SPLICED_CARDS } = slice;
    return { childNodes, expandedFrames, splicedCards };
  }
  return (
    slice.systemEdges?.get(systemFrameKey(slice.systems, index))?.cards ?? {
      childNodes: slice.systems[index].children,
      expandedFrames: [],
      splicedCards: NO_SPLICED_CARDS,
    }
  );
}

/**
 * One root-view system frame's edge set, derived by `deriveCanvasEdges` in
 * `derived-edges.ts`.
 *
 * The root view is N frames, each drawing one system's direct children, and each
 * frame owns the edges derived from *its own* node set. Keeping the sets apart is
 * not tidiness: the root view's node map is keyed by bare id, so two systems may
 * each hold an `Api` and a `Store`, and a single flat edge list would let
 * Alpha's `Api->Store` pass Beta's id filter and draw a dependency Beta never
 * declared (#2756).
 */
export interface SystemFrameEdges {
  /**
   * The frame's edges in `childEdges` order: system-scope explicit, child-anchored
   * (#2223), infra-derived, implicit service, expanded-internal, `delivers`.
   */
  edges: KrsEdge[];
  /**
   * The constituent domain edges behind this frame's aggregated implicit service
   * edges (ADR-463's detail panel), keyed by `edgeKindKey` of the edge the
   * layout is drawing.
   *
   * Scoped to the frame rather than merged into {@link ViewSlice.implicitEdgeDetails}:
   * the key carries no system, so merging would make two systems that each
   * aggregate an `Api`→`Store` pair collide, and the last one extracted would
   * supply the details for both frames' lines. A per-frame map answers "whose
   * constituents are these" by construction instead of by key discipline.
   */
  implicitEdgeDetails: Map<string, DomainEdgeDetail[]>;
  /**
   * Compare mode only: this frame's edge diff states, keyed by the kind-less
   * `edgeKey` (#2756). Set by `diffSystemViewSlices`, never by
   * extraction, and scoped to the frame for the same reason the details are:
   * the key does not carry a system, so one shared map would let a change in
   * one system decide the state of an identically named edge in another.
   */
  edgeDiffState?: ReadonlyMap<string, string>;
  /** The cards of a frame after the first, read through {@link frameCardsOf}. */
  cards?: FrameCards;
}

/**
 * Build an empty {@link ViewSlice}. Callers that already resolved the
 * model-level resource maps pass them in; the rest default to empty maps.
 * Single-sources the empty-slice shape shared by `extractView`
 * (`view-extract.ts`) and `extractEntityView` (`entity-relations.ts`) so a new
 * field cannot be forgotten in one of them.
 */
export function emptySlice(
  resourceLabelMap: ReadonlyMap<string, string> = new Map(),
  resourceInferredTagsMap: ReadonlyMap<string, string> = new Map(),
): ViewSlice {
  return {
    containerNode: null,
    childNodes: [],
    childEdges: [],
    ancestorChain: [],
    ghostUsers: [],
    ghostUserEdges: [],
    systems: [],
    crossSystemEdges: [],
    ghostSystems: [],
    ghostSystemEdges: [],
    callerGhostSystems: [],
    callerGhostSystemEdges: [],
    ghostDomains: [],
    ghostDomainEdges: [],
    ghostEntities: [],
    ghostEntityEdges: [],
    resourceLabelMap,
    resourceInferredTagsMap,
    implicitEdgeDetails: new Map(),
    systemEdges: new Map(),
    expandedFrames: [],
  };
}

/**
 * The key of the `index`-th system in {@link ViewSlice.systemEdges}: its id, and
 * one of its own for a later block with an id used before. One file may hold two
 * `system` blocks with one id, and they stay two frames.
 */
export function systemFrameKey(systems: readonly KrsNode[], index: number): string {
  const { id } = systems[index];
  const before = systems.slice(0, index).filter((s) => s.id === id).length;
  return before === 0 ? id : nodePathIdentityKey([id, String(before)]);
}

/** The edges of a slice that a view spelled itself, to be styled with it. */
export type ViewSpelledEdges = Pick<
  ViewSlice,
  | "childEdges"
  | "crossSystemEdges"
  | "ghostUserEdges"
  | "ghostSystemEdges"
  | "callerGhostSystemEdges"
  | "ghostDomainEdges"
  | "ghostEntityEdges"
  | "systemEdges"
>;

/**
 * The edges a slice may spell in a way the model does not: the ones a view
 * derives, those to a ghost domain or entity, whose end is the ghost's key
 * (#4038), those of a ghost user, whose end is the user's key (#4345) and where a
 * whole path to the service is its id, and
 * those of a ghost system, whose service may share its id with one of this system.
 * Every caller of `resolveStyles` with a slice passes these as `extraEdges`.
 *
 * An edge that only a system frame has comes first. A compare makes one: it pairs the
 * edges of `childEdges` across the frames, so a removed line may be in its own frame
 * alone (#4493).
 */
export function viewSpelledEdges(slice: ViewSpelledEdges): RespelledEdge[] {
  const child = new Set(slice.childEdges);
  const onlyInFrame = [...(slice.systemEdges?.values() ?? [])].flatMap(({ edges }) =>
    edges.filter((edge) => !child.has(edge)),
  );
  return [...onlyInFrame, ...slice.childEdges, ...foreignEdges(slice)];
}

/** The edges of a slice that `childEdges` does not hold: one end is no card of the canvas. */
export function foreignEdges(slice: ViewSpelledEdges): RespelledEdge[] {
  return [
    ...slice.crossSystemEdges,
    ...slice.ghostUserEdges,
    ...slice.ghostSystemEdges,
    ...slice.callerGhostSystemEdges,
    ...slice.ghostDomainEdges,
    ...slice.ghostEntityEdges,
  ];
}
