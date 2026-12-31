// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import {
  REVEAL_MARGIN,
  dismissReveal,
  requestReveal,
  revealDelta,
  useRevealNode,
  useRevealRequest,
} from "./preview-reveal.js";

afterEach(() => {
  cleanup();
  requestReveal(null);
});

const pane = { left: 0, top: 100, right: 600, bottom: 500 };

describe("revealDelta", () => {
  it("does not move a node that is already inside the pane", () => {
    expect(revealDelta({ left: 100, top: 200, right: 300, bottom: 300 }, pane)).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("brings a node cut off at the top down to the margin", () => {
    const node = { left: 100, top: 60, right: 300, bottom: 160 };
    expect(revealDelta(node, pane)).toEqual({ x: 0, y: pane.top + REVEAL_MARGIN - node.top });
  });

  it("brings a node below the pane up to the margin", () => {
    const node = { left: 100, top: 450, right: 300, bottom: 550 };
    expect(revealDelta(node, pane).y).toBe(pane.bottom - REVEAL_MARGIN - node.bottom);
  });

  it("shows the start of a node larger than the pane, where its name is", () => {
    const node = { left: -100, top: 0, right: 900, bottom: 900 };
    expect(revealDelta(node, pane)).toEqual({
      x: pane.left + REVEAL_MARGIN - node.left,
      y: pane.top + REVEAL_MARGIN - node.top,
    });
  });
});

describe("useRevealRequest", () => {
  it("hands each request to the pane as a new value, even for the same node", () => {
    const { result } = renderHook(() => useRevealRequest());
    expect(result.current).toBeNull();

    act(() => requestReveal("CommerceApp"));
    const first = result.current;
    expect(first?.nodeId).toBe("CommerceApp");

    act(() => requestReveal("CommerceApp"));
    expect(result.current?.nodeId).toBe("CommerceApp");
    expect(result.current?.seq).not.toBe(first?.seq);
  });

  it("withdraws the request when the user pans or zooms", () => {
    const { result } = renderHook(() => useRevealRequest());
    act(() => requestReveal("BillingDB"));
    act(() => dismissReveal());
    expect(result.current).toBeNull();
  });
});

type Pan = { scale: number; x: number; y: number };

const rect = (left: number, top: number, right: number, bottom: number) =>
  ({
    left,
    top,
    right,
    bottom,
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  }) as DOMRect;

/** A pane and a diagram holding one node, with fixed screen boxes. */
function mountPane(nodeBox: DOMRect, start = { x: 0, y: 0 }) {
  const container = document.createElement("div");
  const svgHost = document.createElement("div");
  const node = document.createElementNS("http://www.w3.org/2000/svg", "g");
  node.setAttribute("data-node-id", "CommerceApp");
  node.setAttribute("data-node-path", "Shop.CommerceApp");
  svgHost.append(node);
  container.append(svgHost);
  document.body.append(container);
  container.getBoundingClientRect = () => rect(0, 100, 600, 500);
  node.getBoundingClientRect = () => nodeBox;
  let pan: Pan = { scale: 1, ...start };
  const setTransform = vi.fn<(update: (prev: Pan) => Pan) => void>((update) => {
    pan = update(pan);
  });
  // One object each, as a component's refs are: a new one would re-run the effects.
  const containerRef = { current: container };
  const svgRef = { current: svgHost };
  const hook = renderHook(
    ({ scale }) => useRevealNode(containerRef, svgRef, setTransform, "<svg/>", "key", scale),
    { initialProps: { scale: 1 } },
  );
  return { container, node, setTransform, hook, pan: () => pan };
}

describe("useRevealNode", () => {
  afterEach(() => document.body.replaceChildren());

  it("leaves the pan alone while nothing is requested", () => {
    const { setTransform } = mountPane(rect(100, 60, 300, 160));
    expect(setTransform).not.toHaveBeenCalled();
  });

  it("pans a requested node cut off at the top down into the pane", () => {
    const { pan } = mountPane(rect(100, 60, 300, 160));
    act(() => requestReveal("CommerceApp"));
    expect(pan()).toEqual({ scale: 1, x: 0, y: 100 + REVEAL_MARGIN - 60 });
  });

  it("does not move a requested node that is already inside", () => {
    const { pan } = mountPane(rect(100, 200, 300, 300));
    act(() => requestReveal("CommerceApp"));
    expect(pan()).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it("starts a request with a path from the pan the reader left (#4479)", () => {
    const inside = mountPane(rect(100, 200, 300, 300), { x: 250, y: -80 });
    act(() => requestReveal("CommerceApp", "Shop.CommerceApp"));
    expect(inside.pan()).toEqual({ scale: 1, x: 250, y: -80 });
    inside.hook.unmount();
    act(() => requestReveal(null));

    const above = mountPane(rect(100, 60, 300, 160), { x: 250, y: -80 });
    act(() => requestReveal("CommerceApp", "Shop.CommerceApp"));
    expect(above.pan()).toEqual({ scale: 1, x: 250, y: -80 + 100 + REVEAL_MARGIN - 60 });
  });

  it.each([
    [400, 400 - REVEAL_MARGIN - 450],
    [600, 0],
    // Hardly any of the diagram is left: the document covers the card either way.
    [40, 0],
  ])("keeps a card clear of a document whose edge is at %d (#4479)", (edge, x) => {
    const { container, pan } = mountPane(rect(250, 200, 450, 300));
    const split = document.createElement("div");
    split.className = "document-split";
    const over = document.createElement("aside");
    over.className = "document-pane";
    over.getBoundingClientRect = () => rect(edge, 100, 600, 500);
    container.replaceWith(split);
    split.append(container, over);
    act(() => requestReveal("CommerceApp", "Shop.CommerceApp"));
    expect(pan()).toEqual({ scale: 1, x, y: 0 });
  });

  it("moves the node again when only the scale changes (#3883)", () => {
    const { node, hook, pan } = mountPane(rect(100, 200, 300, 300));
    act(() => requestReveal("CommerceApp"));
    expect(pan().y).toBe(0);
    // A redraw that kept its drawn size: the node now sits above the pane.
    node.getBoundingClientRect = () => rect(100, 60, 300, 160);
    hook.rerender({ scale: 2 });
    expect(pan().y).toBe(100 + REVEAL_MARGIN - 60);
  });

  it("withdraws the request on a press or a wheel in the pane", () => {
    const { container } = mountPane(rect(100, 200, 300, 300));
    const revealed = renderHook(() => useRevealRequest());
    act(() => requestReveal("CommerceApp"));
    act(() => {
      container.dispatchEvent(new Event("pointerdown"));
    });
    expect(revealed.result.current).toBeNull();

    act(() => requestReveal("CommerceApp"));
    act(() => {
      container.dispatchEvent(new Event("wheel"));
    });
    expect(revealed.result.current).toBeNull();
  });
});
