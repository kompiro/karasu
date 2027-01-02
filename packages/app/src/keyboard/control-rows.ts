/** Whether a drawing has any control. Only the System view draws them in the diagram. */
export const hasControls = (svg: string): boolean => svg.includes('role="button"');

/** Everything in a drawing that Enter and Space press. */
const controlsIn = (layer: Element): Element[] => [...layer.querySelectorAll('[role="button"]')];

/**
 * Which of `now`, the controls of a new drawing that could each stand for `control`, does:
 * the one at its place among its equals. `sameIn` finds those equals. The drawing that
 * `control` was in is off the page, but whole.
 */
export function twinOf(
  control: Element,
  layer: Element | null,
  sameIn: (drawing: Element) => Element[],
): Element | undefined {
  if (!layer) return undefined;
  const now = sameIn(layer);
  const before = control.closest("svg");
  return now[before ? sameIn(before).indexOf(control) : 0] ?? now.at(-1);
}

/** The controls of a drawing by what they belong to, in the order the arrow keys go through them. */
export type ControlRows = Element[][];

const isBefore = (a: Element, b: Element) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/**
 * One row for each card of the diagram that has controls, and one for each ⊖ of a frame.
 * The labels of the lines come last: they are drawn first, under the cards.
 */
export function diagramRows(layer: Element): ControlRows {
  const rows = new Map<Element, { at: Element; controls: Element[] }>();
  const cards = [...layer.querySelectorAll("[data-node-path]")];
  for (const control of controlsIn(layer)) {
    // ⊕/⊖ are drawn after all the cards. A ⊕ belongs to the card it is on, and the ⊖ of
    // an expanded service comes just before the first card in its frame.
    const path = control.getAttribute("data-expand-path");
    const own = path
      ? cards.find((card) => card.getAttribute("data-node-path") === path)
      : control.closest("[data-node-id]");
    const inside =
      path && !own
        ? cards.find((card) => card.getAttribute("data-node-path")!.startsWith(`${path}.`))
        : undefined;
    const key = own ?? control;
    const row = rows.get(key) ?? { at: own ?? inside ?? control, controls: [] };
    row.controls.push(control);
    rows.set(key, row);
  }
  const isOfLine = (key: Element) => key.closest(".krs-edge") !== null;
  return [...rows]
    .sort(([keyA, a], [keyB, b]) => {
      if (isOfLine(keyA) !== isOfLine(keyB)) return isOfLine(keyA) ? 1 : -1;
      if (a.at === b.at) return keyA === a.at ? 1 : keyB === b.at ? -1 : 0;
      return isBefore(a.at, b.at) ? -1 : 1;
    })
    .map(([, row]) => row.controls);
}

/** One row for each card and line of the focus canvas: what it is drawn with comes right after it. */
export function canvasRows(layer: Element): ControlRows {
  const rows: ControlRows = [];
  let from: Element | null = null;
  for (const control of controlsIn(layer)) {
    let start: Element | null = control;
    while (start && !start.matches(".focus-canvas__card, .focus-canvas__lane")) {
      start = start.previousElementSibling;
    }
    if (rows.length === 0 || start !== from) rows.push([]);
    from = start;
    rows.at(-1)!.push(control);
  }
  return rows;
}

/** Where `key` leads from `control`: itself at an end, and `undefined` for a key that does not move. */
export function controlAfter(
  rows: ControlRows,
  control: Element,
  key: string,
): Element | undefined {
  const at = rows.findIndex((row) => row.includes(control));
  const row = rows[at];
  if (!row) return undefined;
  const nth = row.indexOf(control);
  switch (key) {
    case "ArrowRight":
      return row[nth + 1] ?? control;
    case "ArrowLeft":
      return row[nth - 1] ?? control;
    case "ArrowDown":
      return rows[at + 1]?.[0] ?? control;
    case "ArrowUp":
      return rows[at - 1]?.[0] ?? control;
    case "Home":
      return rows[0]![0];
    case "End":
      return rows.at(-1)!.at(-1);
    default:
      return undefined;
  }
}
