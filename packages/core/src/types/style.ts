import type { SourceRange, Trivia } from "./tokens.js";
import type { ValueNode } from "./value-node.js";
import type { PictureProblem } from "../shapes/svg-picture.js";

export type { ValueNode };

/**
 * Trivia attached to a single declaration. `leading` is everything that
 * precedes the property name on a line of its own (or starts with a blank
 * line); `trailing` is comments that share the same line as the closing
 * `;` (or the property if `;` was omitted).
 */
export interface DeclarationTrivia {
  leading: Trivia[];
  trailing: Trivia[];
}

export interface StyleSelector {
  nodeType?: string;
  tags: string[];
  annotations: string[];
  id?: string;
  /**
   * Edge canonical id targeted by an `edge#<id>` selector. Compared against
   * `KrsEdge.canonicalId` (set by the canonical-id pass after view extract).
   * Either an author-supplied identifier (`#criticalWrite`) or a base form
   * (`#A->B` / `#A-->B`). See ADR-1096.
   */
  edgeId?: string;
  /**
   * Boundary id targeted by a `boundary#<id>` selector (#2234). Compared against
   * the `boundary` block's declared id.
   *
   * Spelled with `#` after the keyword rather than bare, for the same reason
   * `edge#<id>` is: `#<id>` already addresses a *node*, and a boundary is not a
   * node, so the keyword is what says which id space is meant. See
   * `docs/spec/style.md` §Boundary frame selectors.
   */
  boundaryId?: string;
  /**
   * Source node id targeted by an `edge[from=<id>]` selector — matches every
   * edge whose `KrsEdge.from` equals this id. `<id>` may be a dot-notation
   * endpoint (e.g. `OrderDB.OrderTable`) for synthesized usecase→resource
   * edges, consistent with the base form used by `edge#<from>-><to>`.
   * See `docs/spec/style.md` §Source/target edge selectors.
   */
  edgeFrom?: string;
  /**
   * Target node id targeted by an `edge[to=<id>]` selector — matches every
   * edge whose `KrsEdge.to` equals this id. Same dot-notation rules as
   * {@link edgeFrom}.
   */
  edgeTo?: string;
  /**
   * Facet ids targeted by `[facets=<id>]` selectors (#2175). Repeatable and
   * ANDed, like {@link tags}: `[facets=pii][facets=gdpr]` matches an element
   * in both. Matched against the element-side `facets` property — on nodes
   * (`BaseNodeFields.facets`) and, since #2544, on edges (`KrsEdge.facets`) —
   * which is why no facet index has to be threaded here: membership is written
   * on the element (the locality property the by-reference form was rejected
   * for).
   */
  facets: string[];
  loc: SourceRange;
}

export interface StyleRule {
  selector: StyleSelector;
  properties: Record<string, string>;
  specificity: number;
  sourceIndex: number;
  /** Range from `{` through `}`. */
  loc: SourceRange;
  /** Range covering each property declaration (name through trailing `;` if present). */
  declarationLocs: Record<string, SourceRange>;
  /**
   * Identifier of the originating sheet — typically a `.krs.style` file path,
   * or a sentinel like `"<builtin>"` for `BUILTIN_STYLE_SOURCE` and
   * `"<anonymous>"` when callers parse without specifying a path.
   */
  sheetId: string;
  /**
   * Comments / blank lines that immediately precede this rule on lines of
   * their own. Optional so consumers that build rules in code (test
   * fixtures, builtin sheets) can omit it; the parser always sets it.
   */
  leadingTrivia?: Trivia[];
  /**
   * Trivia on the same line as the closing `}` (typically a trailing
   * inline comment). Multi-line trivia after the rule lives in the
   * following construct's `leadingTrivia` instead.
   */
  trailingTrivia?: Trivia[];
  /**
   * Per-declaration leading / trailing trivia keyed by property name.
   * Only present for declarations the parser observed; missing keys
   * mean "no trivia attached". The Tidy formatter reads this to keep
   * comments glued to their declarations across reordering.
   */
  declarationTrivia?: Record<string, DeclarationTrivia>;
  /**
   * Structured value AST keyed by property name. Phase 3 of
   * ADR-1178. Optional so consumers that
   * build rules in code (test fixtures, builtin sheets) can omit it; the
   * parser always sets it. The string value in `properties` remains
   * canonical for resolver / Tidy / svg-builder.
   */
  valueNodes?: Record<string, ValueNode>;
}

export interface StyleSheet {
  rules: StyleRule[];
  /**
   * Identifier of this sheet, attached by the parser. Optional on the
   * `StyleSheet` envelope (test fixtures often build rules directly), but
   * required on each `StyleRule`. The resolver propagates the rule-level
   * `sheetId` and ignores any envelope-level value.
   */
  sheetId?: string;
  /**
   * The SVG files a `shape` names that were read and cannot be drawn, by `url()` argument
   * (#4501). One that is drawn has its data URI in the rule instead; a file named by a
   * rule and absent here was not found.
   */
  unusableShapeFiles?: ReadonlyMap<string, PictureProblem>;
  /**
   * Trivia after the last rule (and after EOF if the file ends with
   * comments / blank lines). Used by the Tidy formatter to preserve
   * trailing notes / footer comments.
   */
  trailingTrivia?: Trivia[];
}

export type ShapeKind = "box" | "user" | "cylinder" | "queue" | "hexagon" | "cloud";

/** An author's SVG as a data URI, and the id of its one definition in a drawing. */
export interface ShapePicture {
  id: string;
  dataUri: string;
}

export interface ResolvedNodeStyle {
  backgroundColor: string;
  color: string;
  borderColor: string;
  borderWidth: number;
  borderStyle: "solid" | "dashed" | "dotted";
  borderRadius: number;
  fontSize: number;
  fontWeight: "normal" | "bold";
  fontFamily: string;
  opacity: number;
  /**
   * A keyword, or the registered shape `url`. With `picture`, an author's SVG (#4501),
   * `url` is the `box` it is drawn on.
   */
  shape: ShapeKind | { url: string; picture?: ShapePicture };
  badgeColor?: string;
  badgeIcon?: string;
  badgeLabel?: string;
}

/**
 * Direction hint for the `direction` edge property in `.krs.style`.
 *
 * Hints the layout engine toward routing the edge in the given visual
 * direction. The engine treats it as advisory and may override when
 * honoring it would create a cycle. `auto` (default) leaves the engine
 * free to choose.
 *
 * NOTE: in the current MVP the value is parsed and surfaces in
 * `ResolvedEdgeStyle.direction`, but the karasu layout engine does not
 * yet bias routing on it. Tracked separately — see
 * ADR-9019.
 */
export type EdgeDirection = "auto" | "up" | "down" | "left" | "right";

/**
 * Position of an edge's label along the edge's path.
 *
 * Stored as a normalized fraction in `[0, 1]` after resolution: `0`
 * places the label at the source end, `1` at the target end, `0.5` at
 * the midpoint. The keyword forms `start | middle | end` are accepted in
 * `.krs.style` and translated to `0`, `0.5`, `1` respectively. Values
 * outside `[0, 1]` are clamped.
 *
 * Default: `0.5` (matches the historical midpoint behaviour).
 */
type LabelPosition = number;

export interface ResolvedEdgeStyle {
  color: string;
  strokeWidth: number;
  fontSize: number;
  strokeStyle: "solid" | "dashed" | "dotted";
  direction: EdgeDirection;
  /**
   * Where along the edge the label anchor sits, normalised to `[0, 1]`.
   * `0` = source end, `1` = target end. See `LabelPosition`.
   */
  labelPosition: LabelPosition;
  /**
   * Screen-axis x-offset of the label relative to its computed anchor,
   * in pixels. Positive shifts right, negative shifts left.
   *
   * In `.krs.style` users write a CSS-like shorthand:
   *   `label-offset: <dy>px`           → x=0, y=<dy>
   *   `label-offset: <dx>px <dy>px`    → x=<dx>, y=<dy>
   *
   * Screen-axis (not edge-perpendicular) is intentional: a global rule
   * `edge { label-offset: 0 8px; }` should shift every label down by
   * the same visual amount regardless of each edge's slope.
   */
  labelOffsetX: number;
  /**
   * Screen-axis y-offset of the label relative to its computed anchor,
   * in pixels. Positive shifts down, negative shifts up. Independent of
   * the existing `-6px` typographic lift the renderer applies above the
   * anchor — that lift stays in place so the offset adds on top.
   */
  labelOffsetY: number;
  /**
   * How many characters of the label the canvas draws (`label-max-chars`,
   * #3022). A longer label is drawn truncated with an ellipsis; the authored
   * text stays on the edge group (`data-edge-label`, and a `<title>`), so a
   * viewer can still read all of it. `Infinity` (`none`) draws it whole.
   */
  labelMaxChars: number;
  /**
   * Whether the canvas draws the label at all (`label-display`, #3022).
   *
   * - `auto`: only when the placement pass can seat it clear of node cards,
   *   other labels and other edges' lines. A label it cannot seat is left off
   *   the canvas instead of being drawn into the collision.
   * - `always`: wherever it lands, the behaviour before this property existed.
   * - `hover`: never; the viewer discloses it on demand.
   */
  labelDisplay: "always" | "auto" | "hover";
}

/**
 * Layout hint values for the `column` property in `.krs.style`.
 *
 * Buckets a node into one of three columns within its layer in system view.
 * Bucket order is left → unspecified (center) → right; bucket-internal order
 * preserves the existing ordering (declaration order for forced system
 * layouts, barycenter elsewhere).
 *
 * Honored only by the system view. Deploy / org views emit a
 * `style-column-ignored-non-system-view` warning when a column hint
 * resolves on one of their nodes.
 */
export type LayoutColumn = "left" | "center" | "right";

export interface ResolvedLayoutHints {
  column?: LayoutColumn;
  /**
   * `grid-columns: N` — explicit column count for wrapping this container's
   * direct children into a grid. A positive integer. Unlike {@link column},
   * this hint is honored across all sibling-placement views (system,
   * drill-down, deploy, org member grid), not just the system view. When
   * absent, the layout auto-balances toward a square (see `gridColumnCount`).
   */
  gridColumns?: number;
}

/**
 * What a `.krs.style` sheet said about a group frame — a `boundary` frame
 * (#2234) or a team frame (#2269). Every field is optional: absent means "the
 * renderer's own answer stands", which is the cycled hue #2179 assigns by
 * declaration order on the boundary axis, and the muted dashed frame ADR-1858
 * gave the team axis.
 *
 * That "absent" is load-bearing on the team axis in a way it is not on the
 * boundary axis. A team is also a *card* in the org tree view, and the built-in
 * sheet styles that card (`team { background-color: #D1FAE5; … }`). Resolving a
 * frame from a fully-merged `ResolvedNodeStyle` would take those defaults too
 * and repaint every team frame green, so only what a rule actually declared is
 * recorded here — see `resolveTeamFrames`.
 *
 * Deliberately not a `ResolvedNodeStyle` for a second reason as well. A frame is
 * not a card, and most node properties (`shape`, `opacity`, the `badge-*`
 * family) have no meaning on one; carrying them would promise an effect the
 * renderer does not deliver (TPL-1503). `docs/spec/style.md` lists exactly this
 * set.
 */
export interface ResolvedFrameStyle {
  /**
   * The frame's identifying colour. Drives the stroke, the low-alpha fill and
   * the title together, because #2179 established one colour per boundary as a
   * legibility condition rather than a preference: split them and two
   * overlapping frames stop reading as an overlap. `backgroundColor` / `color`
   * override the derived fill and title individually.
   */
  borderColor?: string;
  backgroundColor?: string;
  color?: string;
  borderWidth?: number;
  borderStyle?: "solid" | "dashed" | "dotted";
}

/** The frame colours a rule named for one node. See `ResolvedStyles.paintedColors`. */
export interface PaintedNodeColors {
  /** A rule set `color`, so the node's resolved `color` is a painted one. */
  color: boolean;
  /** A rule set `border-color`, likewise for `borderColor`. */
  borderColor: boolean;
}

/** Boundary frame styles, in the two tiers `boundary` / `boundary#<id>` produce. */
export interface ResolvedBoundaryFrames {
  /** From bare `boundary { }` rules. Applies to every frame. */
  base: ResolvedFrameStyle;
  /** From `boundary#<id>` rules, already merged over {@link base}. */
  byId: Map<string, ResolvedFrameStyle>;
}

/**
 * Team frame styles (#2269), in the two tiers `team` / `#<id>` produce. Same
 * shape as {@link ResolvedBoundaryFrames}, kept as its own map rather than
 * folded into a shared "group frame" one: the two axes key by different things
 * (a boundary id vs. an org node id) and only the boundary axis has a cycled
 * default to fall back to.
 */
export interface ResolvedTeamFrames {
  /** From bare `team { }` rules in an author sheet. Applies to every team frame. */
  base: ResolvedFrameStyle;
  /**
   * From `#<id>` / `team#<id>` rules in an author sheet, already merged over
   * {@link base}. Keyed by the team's org node id, which is what the team axis
   * puts on `ContainerRect.groupId`.
   */
  byId: Map<string, ResolvedFrameStyle>;
}

export interface ResolvedStyles {
  /**
   * Resolved node styles by bare id, plus `id@annotation` keys for nodes that
   * share an id but differ in annotations, plus deploy units and org nodes.
   * Where two logical nodes share a bare id, the bare entry is the
   * `nodePathRanking` winner's (#2934): a card that knows its path reads
   * {@link nodesByPath} instead, so it is drawn with its own style.
   */
  nodes: Map<string, ResolvedNodeStyle>;
  /**
   * The logical nodes' resolved styles keyed by full path (`nodePathRefId`).
   * A separate map from {@link nodes}, not extra keys in it: a quoted bare id
   * `"Shop.Api"` and the path `Shop.Api` spell the same text.
   */
  nodesByPath: Map<string, ResolvedNodeStyle>;
  edges: Map<string, ResolvedEdgeStyle>;
  /**
   * Boundary frame styles (#2234). Keyed by boundary id, which is a different
   * space from `nodes` — a boundary is not a node, so `#pci` and `boundary#pci`
   * never collide.
   */
  boundaryFrames: ResolvedBoundaryFrames;
  /**
   * Team frame styles (#2269) for the system view under *Group by: team*. Keyed
   * by the team's org node id — the same id space as `nodes`, because a team
   * *is* a node: the card in the org tree view and the frame here are two
   * renderings of one entity, so one selector addresses both.
   *
   * Separate from `nodes` all the same, because the two renderings do not share
   * a default. `nodes` carries the card's built-in defaults merged in; this
   * carries only what an author sheet declared, so a team no sheet names keeps
   * the muted dashed frame instead of taking the card's fill.
   */
  teamFrames: ResolvedTeamFrames;
  /**
   * Which of a node's two frame colours some rule in the cascade actually named
   * (#2662). Only nodes with at least one are present.
   *
   * `nodes` cannot answer this: every entry there is seeded from
   * `DEFAULT_NODE_STYLE`, so a property no rule set is indistinguishable by
   * value from one a rule set to the same hex. A surface whose default is not
   * the card default has to know which it is looking at, and a container frame
   * is that surface: it has no fill, so the card base's "light label on a dark
   * fill" pair is the wrong reference for it, and following it drew a near-white
   * title on the light theme's white canvas.
   *
   * The built-in sheet counts, the same as an author's: the question is whether
   * anything painted this node, not who did.
   */
  paintedColors: Map<string, PaintedNodeColors>;
  /**
   * {@link paintedColors} for logical nodes by full path, read together with
   * {@link nodesByPath}: a path present there and absent here was painted by
   * nothing (#2934).
   */
  paintedColorsByPath: Map<string, PaintedNodeColors>;
  defaultNodeStyle: ResolvedNodeStyle;
  defaultEdgeStyle: ResolvedEdgeStyle;
  /**
   * How a line that stands for several relations is drawn (#4539), by its kind and mark
   * (`mergedStyleKey`). Only rules that hold for any such relation reach it: one that
   * names an edge, or another tag, is about a relation and not about the line.
   */
  mergedEdges: ReadonlyMap<string, ResolvedEdgeStyle>;
  /**
   * Per-node layout hints (e.g. `column`). Only nodes that resolved at
   * least one hint property are present. Empty when no `.krs.style` rule
   * produced a recognized layout hint.
   */
  layoutHints: Map<string, ResolvedLayoutHints>;
  /**
   * {@link layoutHints} for logical nodes, keyed by full path like
   * {@link nodesByPath}. Unlike the bare map it has an entry for every logical
   * node the style pass reached, `{}` when none resolved: a card whose own entry
   * is empty must not take a same-named node's hint from the bare map.
   */
  layoutHintsByPath: Map<string, ResolvedLayoutHints>;
  /**
   * Team and member styles by full path, organization first (`nodePathRefId`).
   * Two organizations can each have a team of one id, and {@link nodes} holds
   * one of them (#4237). Not part of {@link nodesByPath}: the org path `Shop.Api`
   * and the logical path `Shop.Api` spell the same text.
   */
  orgNodesByPath: Map<string, ResolvedNodeStyle>;
  /** {@link layoutHints} for teams, keyed like {@link orgNodesByPath}; `{}` when none resolved. */
  orgLayoutHintsByPath: Map<string, ResolvedLayoutHints>;
  /**
   * Warnings produced during style resolution itself — e.g. an invalid
   * `column` value. These are surfaced separately from the schema-level
   * warnings produced by `analyze()` so the compile pipeline can merge
   * both into a single user-facing warning list.
   */
  warnings: ResolvedStyleWarning[];
}

/** Plain warning objects emitted by the resolver, kept structural to avoid
 * circular imports with the `Warning` discriminated union. The compile
 * pipeline widens these into the canonical `Warning` shape. */
export type ResolvedStyleWarning = {
  kind: "style-column-ignored-non-system-view";
  nodeId: string;
  viewType: "deploy" | "org";
};
