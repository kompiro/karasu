// Every button the app renders needs visible text, not only an icon or an
// `aria-label` (TPL-1399 item 3; ADR-9009 states the rule for the toolbar).
// "Visible text" is the text a sighted user reads: the button's text with
// `aria-hidden` parts (decorative icons) and `sr-only` parts (screen-reader
// text) taken out, holding at least one letter or digit, so a lone glyph such
// as "×" or "▾" does not pass.

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export const BUTTON_SELECTOR = 'button, [role="button"]';

/** The text of `el` a reader sees: no aria-hidden subtrees, and no tooltip (`title`) of an SVG. */
function visibleText(el: Element): string {
  let text = "";
  for (const node of el.childNodes) {
    if (node.nodeType === 3) text += node.textContent ?? "";
    else if (node.nodeType === 1) {
      const child = node as Element;
      if (
        child.getAttribute("aria-hidden") === "true" ||
        child.hasAttribute("hidden") ||
        child.localName === "title" ||
        child.classList.contains("sr-only")
      ) {
        continue;
      }
      text += visibleText(child);
    }
  }
  return text;
}

/**
 * The buttons allowed to stay icon-only, each with why. A button matching none
 * of these selectors needs a text label. Two kinds may be added here without
 * asking: the × in the corner of a panel, and an icon on a card or a line where a
 * label would take the room of the node's or the line's own text. The reason says
 * which text (.claude/rules/app-ui.md, Label rule; ADR-4495). Each still needs an
 * `aria-label`.
 * The guard's own test checks that every class in a selector is still written
 * in the app or the renderer; an attribute part is not checked.
 */
export const BUTTON_LABEL_EXEMPTIONS: readonly { selector: string; reason: string }[] = [
  {
    selector: '.toolbar-btn-group > [aria-haspopup="menu"]',
    reason:
      "The caret half of a split button: its text label is the main half beside it (.claude/rules/app-ui.md, Split buttons).",
  },
  {
    selector: ".krs-expand-control, .krs-cat-collapse, .krs-group-collapse",
    reason:
      "The ⊕/⊖ controls the core renderer draws inside the diagram SVG, on a service card, the infra / external band and a team frame: no room for text on a card corner or a frame border. Named by aria-label (#4027).",
  },
  {
    selector: ".krs-node-controls",
    reason:
      "The ⓘ, D and 📖 in the top-right corner of a card on the main canvas: text there would take the row of the node's title and badge. Named by aria-label (#4495).",
  },
  {
    selector: ".focus-canvas__info",
    reason:
      "The ⓘ of a card or a line on the focus canvas: the same control as on the main canvas, with no room for text on a card corner or beside a label. Named by aria-label (#3932, #3058).",
  },
  {
    selector: ".node-detail-close",
    reason:
      "The × in the corner of the node and edge detail panels; labelled by aria-label. A corner × may stay icon-only by decision (https://github.com/kompiro/karasu/pull/3833#issuecomment-6919618256, .claude/rules/app-ui.md).",
  },
  {
    selector: ".facet-overview-close",
    reason:
      "The × in the corner of the facet overview panel; allowed by the same decision as .node-detail-close.",
  },
];

/** Whether `el` is a button a user can see. */
function isShownButton(el: Element): boolean {
  if (el.closest('[hidden], [aria-hidden="true"]')) return false;
  if (el.localName === "button") {
    const role = el.getAttribute("role");
    return !role || role === "button";
  }
  return el.getAttribute("role") === "button";
}

/** A problem with this button's label, or null when it reads fine. */
export function buttonLabelProblem(el: Element): string | null {
  if (!isShownButton(el)) return null;
  if (LETTER_OR_DIGIT.test(visibleText(el))) return null;
  if (BUTTON_LABEL_EXEMPTIONS.some((x) => el.matches(x.selector))) {
    return el.getAttribute("aria-label")?.trim() ? null : "icon-only button has no aria-label";
  }
  return "button has no visible text label (an icon or aria-label alone is not enough)";
}
