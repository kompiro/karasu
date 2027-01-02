/**
 * Localized labels for the text the renderers embed on their own: placeholder
 * messages, captions, and the accessible names of the canvas controls.
 * The app supplies these via its i18n layer so the core renderers stay
 * locale-agnostic. All fields are optional; English fallbacks are used
 * when a label is omitted.
 */
export interface EmptyStateLabels {
  /** Title text for the deploy view when no deploy block is defined. */
  deployTitle?: string;
  /** Secondary hint text below the deploy empty-state title. */
  deployHint?: string;
  /** Caption for the deploy view job band wrapper (#1738). */
  deployJobBand?: string;
  /** Caption for the deploy view container holding units with no `realizes`. */
  deployUnclassified?: string;
  /** Text for the org view when no teams have been defined yet. */
  orgNoTeams?: string;
  /** Text for the system view when the layout has no nodes or containers. */
  systemNoNodes?: string;
  /**
   * Text for the org all-layers / drill-down placeholder rendered when the
   * `.krs` file has no organization block (or compiled to no levels).
   */
  orgPlaceholder?: string;
  /**
   * Text for the system all-layers / drill-down placeholder rendered when
   * the `.krs` file produces no system-side root content.
   */
  systemNoDiagram?: string;
  /** Footer line for the team-dependency graph when the join produced no pair (#2636). */
  teamDependencyNone?: string;
  /**
   * Footer line naming how many endpoints reached no team, with `{count}`
   * substituted. Always shown when there are any: the derivation is only as
   * complete as `owns`, and a graph without its remainder reads as the whole
   * model (TPL-2075).
   */
  teamDependencyUnowned?: string;
  /**
   * Footer line naming how many nodes are owned by a team other than the one
   * owning what encloses them, with `{count}` substituted (#2637). No edge
   * crosses that boundary, so the graph cannot draw it — saying nothing would
   * leave the stronger of the two signals invisible on the visual surface.
   */
  teamDependencyOverlap?: string;
  /**
   * Accessible name of a canvas control that opens what it stands on, with
   * `{name}` substituted by the service, team, boundary or category (#4027).
   */
  controlExpand?: string;
  /** The same for a control that folds it. */
  controlCollapse?: string;
  /** `{name}` of the infra band's control. */
  controlInfra?: string;
  /** `{name}` of the external band's control. */
  controlExternal?: string;
  /** Accessible name of a card's ⓘ, with `{name}` substituted by the node (#4495). */
  controlDetails?: string;
  /** The same for its `D`, which goes to the node in the Deploy view. */
  controlDeploy?: string;
  /** The same for the button of the documents it links to. */
  controlDocuments?: string;
  /** The same for the chip that counts its links, with `{count}` as well. */
  controlLinks?: string;
  /** Accessible name of the chip of a card's team, with `{team}` substituted. */
  controlTeam?: string;
  /**
   * Accessible name of the label of a line that stands for several edges, with `{from}`,
   * `{to}` and the drawn `{label}` substituted (#4539).
   */
  controlEdgeList?: string;
  /**
   * Title of a folded card, with `{count}` substituted by the relations between its
   * members, which no line shows (#4539).
   */
  foldedInside?: string;
}

export const DEFAULT_EMPTY_STATE_LABELS = {
  deployTitle: "No deploy block defined",
  deployHint: "Add a deploy block to your .krs file",
  deployJobBand: "Scheduled jobs",
  deployUnclassified: "Unclassified",
  orgNoTeams: "No teams defined",
  systemNoNodes: "No nodes to render",
  orgPlaceholder: "No org diagram",
  systemNoDiagram: "No diagram",
  teamDependencyNone: "No team dependencies derived",
  teamDependencyUnowned: "{count} endpoint(s) owned by no team",
  teamDependencyOverlap: "{count} node(s) owned across a containment boundary",
  controlExpand: "Expand {name}",
  controlCollapse: "Collapse {name}",
  controlInfra: "infrastructure",
  controlExternal: "external systems",
  controlDetails: "Details of {name}",
  controlDeploy: "Show {name} in the Deploy view",
  controlDocuments: "Documents of {name}",
  controlLinks: "Links of {name}: {count}",
  controlTeam: "Show {team} in the Org view",
  controlEdgeList: "Relations from {from} to {to}: {label}",
  foldedInside: "Relations inside: {count}",
} as const satisfies Required<EmptyStateLabels>;
