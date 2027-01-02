import { DEFAULT_EMPTY_STATE_LABELS, type EmptyStateLabels } from "./empty-state-labels.js";

/** The names of what a card draws to be pressed (its corner icons and its chips), and of a label that lists. */
type CardControlLabel =
  | "controlEdgeList"
  | "controlDetails"
  | "controlDeploy"
  | "controlDocuments"
  | "controlLinks"
  | "controlTeam";

/** The attributes that make a drawn control a button for a screen reader and the keyboard. */
export type ControlAttributes = { role?: "button"; tabindex?: "0"; "aria-label"?: string };

/**
 * Names a control of a card (#4495), or the label of a line (#4539). `undefined` stands for a viewer that answers none
 * (a static SVG): the chips are drawn there too, as text and not as buttons.
 */
export type NameCardControl =
  | ((label: CardControlLabel, values: Record<string, string>) => ControlAttributes)
  | undefined;

export function cardControlNames(
  nodeControls: boolean | undefined,
  labels: EmptyStateLabels | undefined,
): NameCardControl {
  if (!nodeControls) return undefined;
  return (label, values) => ({
    role: "button",
    tabindex: "0",
    "aria-label": (labels?.[label] ?? DEFAULT_EMPTY_STATE_LABELS[label]).replace(
      /\{(\w+)\}/g,
      (whole, key: string) => values[key] ?? whole,
    ),
  });
}
