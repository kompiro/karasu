// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestReveal } from "../state/preview-reveal.js";
import { useUnfoldForReveal } from "./useUnfoldForReveal.js";

const FOLDED = `<g data-collapse-group="Ops" data-collapsed=""></g>`;
const CARD = `<g data-node-id="Admin" data-node-path="Shop.Admin"></g>`;
const ask = () => act(() => requestReveal("Admin", "Shop.Admin"));

function mountPane(first: { svg: string; areDrawn?: boolean; svgViewPath?: string[] | null }) {
  const root = document.createElement("div");
  const svgRef = { current: root };
  const unfold = vi.fn<(nodeId: string, nodePath: string | null) => void>();
  const hook = renderHook(
    ({ svg, areDrawn = true, svgViewPath = [] }: typeof first) => {
      root.innerHTML = `<svg>${svg}</svg>`;
      useUnfoldForReveal({
        svgRef,
        svg,
        svgViewPath,
        folds: { areDrawn, unfold, cardState: () => undefined, axis: undefined },
      });
    },
    { initialProps: first },
  );
  return { ...hook, unfold };
}

afterEach(() => {
  cleanup();
  requestReveal(null);
});

describe("useUnfoldForReveal (#4479)", () => {
  it("opens the folds of a level that is drawn without the card", () => {
    const pane = mountPane({ svg: FOLDED });
    ask();
    expect(pane.unfold).toHaveBeenCalledExactlyOnceWith("Admin", "Shop.Admin");
  });

  it("leaves another level, a drawn card and a request without a path alone", () => {
    const other = mountPane({ svg: FOLDED, svgViewPath: ["Shop", "Orders"] });
    ask();
    expect(other.unfold).not.toHaveBeenCalled();
    other.unmount();
    const drawn = mountPane({ svg: FOLDED + CARD });
    ask();
    act(() => requestReveal("Admin"));
    expect(drawn.unfold).not.toHaveBeenCalled();
  });

  it("waits for the level of the card", () => {
    const pane = mountPane({ svg: "", svgViewPath: null });
    ask();
    expect(pane.unfold).not.toHaveBeenCalled();
    pane.rerender({ svg: FOLDED });
    expect(pane.unfold).toHaveBeenCalledOnce();
  });

  it("opens a fold that was made before the request and is drawn after it", () => {
    // The group is folded, and the diagram still draws the card in it.
    const pane = mountPane({ svg: CARD, areDrawn: false });
    ask();
    expect(pane.unfold).not.toHaveBeenCalled();
    pane.rerender({ svg: FOLDED });
    expect(pane.unfold).toHaveBeenCalledOnce();
  });

  it("is over once the card was drawn, whatever takes the card away later", () => {
    const pane = mountPane({ svg: CARD });
    ask();
    pane.rerender({ svg: FOLDED });
    expect(pane.unfold).not.toHaveBeenCalled();
  });

  it("does not take a drawing that failed for one without the card", () => {
    const pane = mountPane({ svg: "" });
    ask();
    expect(pane.unfold).not.toHaveBeenCalled();
  });

  it("answers a request made before the pane is there, and only once", () => {
    ask();
    const first = mountPane({ svg: FOLDED });
    expect(first.unfold).toHaveBeenCalledOnce();
    first.unmount();
    // The reader folded the group again and came back from another view.
    expect(mountPane({ svg: FOLDED }).unfold).not.toHaveBeenCalled();
  });

  it("opens nothing for a node that no group can hold", () => {
    const pane = mountPane({ svg: FOLDED, svgViewPath: ["Shop", "Orders", "Billing"] });
    act(() => requestReveal("Invoice", "Shop.Orders.Billing.Invoice", { folds: false }));
    expect(pane.unfold).not.toHaveBeenCalled();
  });
});
