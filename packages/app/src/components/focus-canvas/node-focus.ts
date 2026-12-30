/**
 * Node focus (#3022 slice B, #3031): the hover tier between the canvas and the
 * focus canvas.
 *
 * Hovering a card keeps that node's edges at full strength and dims every
 * other edge, so one node's dependencies read on their own. A `⇄ Relations N`
 * pill appears across the card's top edge; pressing it opens the node's focus
 * canvas. The card itself cannot be the entry: clicking it is drill-down.
 *
 * Plain DOM, no React: the dim rule lives in a `<style>` element and the pill
 * is one `<button>` beside the diagram. Neither is React state and neither
 * touches the SVG's own DOM, so hovering never re-renders the pane and both
 * survive the diagram being re-injected (AT-1186 AT-D).
 *
 * The crossing marks (hops, count chips, trunk bands) are drawn in layers of
 * their own, outside the edge groups, so a rule on `.krs-edge` leaves them
 * bright. Each mark names its edges in `data-edges` and those edges carry the
 * index in `data-edge-index`, so the rule dims the marks of the dimmed edges
 * too (#3090). The same goes for edge hover (#1186): `edge-hover.css` dims the
 * peer edges with `:hover`, which cannot reach the marks, so this module dims
 * theirs.
 */

import { CARD_EDGE, cardKeyOf, edgeEndOf, edgesAtCard } from "./edge-selectors.js";
import { movedPastClick, type Point } from "../../utils/pane-transform.js";

export interface NodeFocusOptions {
  /** The pill's text for a node with `count` edges. */
  relationsLabel: (count: number) => string;
  /** The pill was pressed on node `id`. */
  onRelations: (id: string) => void;
  /** While true, hovering does nothing: the focus canvas is open over the diagram. */
  isSuspended: () => boolean;
}

export interface NodeFocus {
  /**
   * Looks again at what is under the pointer. For the caller to run after it
   * moved or scaled the diagram, which the browser reports with no `mouseover`.
   */
  refresh: () => void;
  detach: () => void;
}

let nextScope = 0;

/** A CSS string body for use inside double quotes. */
const quote = (value: string): string => value.replace(/["\\]/g, "\\$&");

/**
 * The edges whose hover dims their peers (#1186): every drawn edge, with or
 * without a canonical id (#2632). `edge-hover.css` dims the peer edges on the
 * same selector and this module dims their marks, so changing it means
 * changing both (`edge-hover-trigger.test.ts` reads the stylesheets to hold
 * them together).
 */
export const EDGE_HOVER_TRIGGER = ".krs-edge";

/** What node focus dims the other edges to. */
const NODE_FOCUS_DIM = 0.12;
/** What edge hover dims the other edges to; `edge-hover.css` uses the same value. */
export const EDGE_HOVER_DIM = 0.25;

/**
 * A rule dimming, inside `scope`, every crossing mark that belongs to none of
 * the edges in `keep` (their `data-edge-index` values). A chip or band carries
 * several edges and stays bright while any of them is kept: it is part of the
 * path in focus. With nothing to keep, every mark dims.
 */
function marksDimRule(scope: string, keep: readonly string[], opacity: number): string {
  const kept =
    keep.length > 0 ? `:not(:is(${keep.map((i) => `[data-edges~="${quote(i)}"]`).join(",")}))` : "";
  return `${scope} [data-edges]${kept}{opacity:${opacity} !important}`;
}

/**
 * Edge hover's half of the crossing marks for the all-layers diagram `svg`, as
 * CSS: its iframe runs no script, and Safari does not run a listener put there
 * from outside either (WebKit bug 218086), so nothing can write the rule for
 * the hovered edge on the spot (#3253).
 *
 * Every mark dims, and one rule per edge index lifts that edge's own marks. The
 * diagram stacks one `<svg>` per layer in an outer one and an index is unique
 * within a layer only, so a lift stays in the layer of the hovered edge. The
 * layers share the rules: there are never more than the largest layer has
 * edges, however many layers there are.
 */
export function edgeMarkHoverCss(svg: string): string {
  const indexes = new Set([...svg.matchAll(/ data-edge-index="(\d+)"/g)].map((m) => m[1]));
  if (indexes.size === 0) return "";
  const scope = ".preview-container svg";
  const lift = (i: string) =>
    `${scope} > svg:has(${EDGE_HOVER_TRIGGER}[data-edge-index="${i}"]:hover) [data-edges~="${i}"]{opacity:1 !important}`;
  return (
    marksDimRule(`${scope}:has(${EDGE_HOVER_TRIGGER}:hover)`, [], EDGE_HOVER_DIM) +
    [...indexes].map(lift).join("")
  );
}

/** Where the card's own buttons start: the pill stays left of them (#4479). */
function buttonLefts(card: Element): number[] {
  const buttons = [...card.querySelectorAll(".krs-node-controls")];
  return buttons.map((button) => button.getBoundingClientRect().left);
}

/**
 * Attaches node focus to `container` (the element the diagram's `<svg>` is
 * injected into, or an ancestor of it). `options` is read on every event, so
 * a caller may pass an object it mutates. The pill is placed inside
 * `container` and kept within its box, so a `container` that clips never cuts
 * the pill off.
 */
export function attachNodeFocus(container: HTMLElement, options: NodeFocusOptions): NodeFocus {
  const doc = container.ownerDocument;
  // Scope the rule to this container: two diagrams on one page share node
  // ids, and focusing a node in one must not dim the other.
  const scopeId = String(nextScope++);
  container.setAttribute("data-node-focus", scopeId);
  const scope = `[data-node-focus="${scopeId}"] svg:not(.focus-canvas__svg)`;

  const style = doc.createElement("style");
  doc.head.appendChild(style);
  const pill = doc.createElement("button");
  pill.type = "button";
  pill.className = "node-focus-pill";
  pill.hidden = true;
  container.appendChild(pill);

  /** What the rule is for: `node:<id>` or `edge:<index>`. */
  let focused: string | null = null;

  const clear = () => {
    focused = null;
    style.textContent = "";
    pill.hidden = true;
  };

  /** Hovering an edge dims the other edges' marks; the edges dim in CSS. */
  const focusEdge = (edge: Element) => {
    if (!edge.matches(`${scope} ${EDGE_HOVER_TRIGGER}`)) {
      clear();
      return;
    }
    // An edge with no index has no marks, so every mark belongs to a peer.
    const index = edge.getAttribute("data-edge-index");
    const key = `edge:${index ?? ""}`;
    if (key === focused) return;
    focused = key;
    pill.hidden = true;
    style.textContent = marksDimRule(scope, index === null ? [] : [index], EDGE_HOVER_DIM);
  };

  /**
   * The node's edges on the canvas on screen that the focus canvas can draw:
   * self-loops aside, and only between two cards (an edge to something that is
   * not a card has no card to place at its other end). The pill shows this
   * number, so it must count what the canvas will draw.
   */
  const countEdges = (id: string): number => {
    const cards = new Set(
      [...container.querySelectorAll(`${scope} [data-node-id]`)].map(cardKeyOf),
    );
    let n = 0;
    for (const g of container.querySelectorAll(`${scope} ${CARD_EDGE}`)) {
      const from = edgeEndOf(g, "from");
      const to = edgeEndOf(g, "to");
      if (from === to || !cards.has(from) || !cards.has(to)) continue;
      if (from === id || to === id) n++;
    }
    return n;
  };

  const onOver = (e: MouseEvent) => {
    const target = e.target as Element | null;
    if (!target?.closest || target === pill) return;
    // A pressed button is a pan in progress, not a reader pausing on a card.
    if (options.isSuspended() || e.buttons !== 0) {
      clear();
      return;
    }
    // After a click that drills down, the browser reports the card now under the
    // still pointer with this event alone.
    pointer = { x: e.clientX, y: e.clientY };
    focusAt(target);
  };

  const focusAt = (target: Element) => {
    const edge = target.closest(EDGE_HOVER_TRIGGER);
    if (edge) {
      focusEdge(edge);
      return;
    }
    const card = target.closest(`${scope} [data-node-id]`);
    const id = card && cardKeyOf(card);
    if (!card || !id) {
      clear();
      return;
    }
    if (`node:${id}` === focused) {
      // The same card, drawn elsewhere or larger: only the pill moves. Counting
      // the edges and dimming the others again on every wheel step would make
      // zooming a large diagram slow.
      if (pill.hidden) placePill(card);
      return;
    }
    const count = countEdges(id);
    if (count === 0) {
      clear();
      return;
    }
    focused = `node:${id}`;
    const mine = edgesAtCard(quote(id));
    const keep = [...container.querySelectorAll(`${scope} .krs-edge${mine}[data-edge-index]`)].map(
      (g) => g.getAttribute("data-edge-index")!,
    );
    style.textContent =
      `${scope} .krs-edge:not(${mine}){opacity:${NODE_FOCUS_DIM} !important}` +
      marksDimRule(scope, keep, NODE_FOCUS_DIM);
    pill.textContent = options.relationsLabel(count);
    // Not `data-node-id`: the pill is not a card, and every query that finds
    // cards by that attribute (the pane's, the e2e suite's) must not find it.
    pill.dataset.focusTarget = id;
    placePill(card);
  };

  const placePill = (card: Element) => {
    // Shown first: a hidden pill has no size to measure.
    pill.hidden = false;
    const box = card.getBoundingClientRect();
    // The pill keeps its size at every zoom, so on a card drawn lower than
    // itself it would cover the card and take the clicks meant for it (#3883).
    const size = pill.getBoundingClientRect();
    if (box.height < size.height) {
      pill.hidden = true;
      return;
    }
    // Across the card's top edge at the right: reachable from the card without
    // crossing anything else, and clear of the card's own text. On a card that
    // runs past the pane, the same corner of the part on screen.
    const host = container.getBoundingClientRect();
    const right = Math.min(box.right, host.right, ...buttonLefts(card)) - host.left;
    pill.style.left = `${Math.max(0, right - size.width - 8)}px`;
    const top = Math.min(box.top - host.top, host.height - size.height / 2);
    pill.style.top = `${Math.max(0, top - size.height / 2)}px`;
  };

  // Where the pointer rests, for `refresh`. Forgotten from a press on: a tap
  // sends no move after it, so a touch screen never gets the pill back over a
  // card that was only tapped (#3569).
  let pointer: Point | null = null;
  let press: Point | null = null;
  let panned = false;
  const onPoint = (e: MouseEvent) => {
    const at = { x: e.clientX, y: e.clientY };
    if (e.buttons === 0) pointer = at;
    else if (press && movedPastClick(press, at)) panned = true;
  };

  const refresh = () => {
    if (options.isSuspended()) return;
    // Out of the way first, so what is found is the card and not the pill.
    pill.hidden = true;
    const target = pointer && doc.elementFromPoint(pointer.x, pointer.y);
    if (target && container.contains(target)) focusAt(target);
    else clear();
  };

  // The end of a pan: the transform settled during the last move, so nothing
  // else asks again. A click is left alone, since it acts on the card itself.
  const onRelease = (e: MouseEvent) => {
    const from = press;
    press = null;
    const at = { x: e.clientX, y: e.clientY };
    if (!from || !(panned || movedPastClick(from, at))) return;
    pointer = at;
    refresh();
  };

  const onLeave = () => {
    pointer = null;
    press = null;
    clear();
  };
  // A press on the diagram ends the hover it began from: it drills down or
  // pans, and either way the card the pill sits on is no longer what the
  // reader is reading. A tap brings no `mouseleave` after it, and the pill
  // survives the next level's SVG, so without this it would stay over that
  // level pointing at a card it no longer has (#3569). The pill stops its own
  // presses, so pressing it still opens the canvas.
  const onPress = (e: MouseEvent) => {
    press = { x: e.clientX, y: e.clientY };
    panned = false;
    pointer = null;
    clear();
  };

  // The pill is not part of the diagram: a press on it must not pan the
  // diagram or reach the pane's click handling underneath. The wheel does go
  // through: zooming must not stop where a pill happens to be.
  const stop = (e: Event) => e.stopPropagation();
  const onPill = (e: MouseEvent) => {
    e.stopPropagation();
    const id = pill.dataset.focusTarget;
    clear();
    if (id) options.onRelations(id);
  };

  for (const type of ["mousedown", "mouseup", "dblclick", "contextmenu"]) {
    pill.addEventListener(type, stop);
  }
  pill.addEventListener("click", onPill);
  container.addEventListener("mouseover", onOver);
  container.addEventListener("mousemove", onPoint);
  container.addEventListener("wheel", onPoint, { passive: true });
  container.addEventListener("mouseup", onRelease);
  container.addEventListener("mouseleave", onLeave);
  container.addEventListener("mousedown", onPress);
  // A resized pane moves and rescales the cards under a still pointer.
  // jsdom has no ResizeObserver, and lays nothing out to resize.
  const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refresh);
  resized?.observe(container);
  const detach = () => {
    resized?.disconnect();
    container.removeEventListener("mouseover", onOver);
    container.removeEventListener("mousemove", onPoint);
    container.removeEventListener("wheel", onPoint);
    container.removeEventListener("mouseup", onRelease);
    container.removeEventListener("mouseleave", onLeave);
    container.removeEventListener("mousedown", onPress);
    container.removeAttribute("data-node-focus");
    style.remove();
    pill.remove();
  };
  return { refresh, detach };
}
