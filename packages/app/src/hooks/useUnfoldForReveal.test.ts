// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestReveal } from "../state/preview-reveal.js";
import { useCollapsibleSet } from "./useCollapsibleSet.js";
import { useUnfoldForReveal } from "./useUnfoldForReveal.js";

const FOLDED = `
  <g data-collapse-group="Ops" data-collapsed=""></g>
  <g data-collapse-group="Web"></g>
  <g class="krs-cat-collapse" data-collapse-category="external"></g>
  <g class="krs-category-stub" data-collapse-category="infra"></g>`;
const CARD = `<g data-node-id="Admin" data-node-path="Shop.Admin"></g>`;

function mountPane(svg: string, svgViewPath: string[] | null = []) {
  const root = document.createElement("div");
  root.innerHTML = `<svg>${svg}</svg>`;
  const onGroupToggle = vi.fn<(id: string, folded?: boolean) => void>();
  const onCategoryToggle = vi.fn<(id: string, folded?: boolean) => void>();
  const svgRef = { current: root };
  const hook = renderHook(() =>
    useUnfoldForReveal({ svgRef, svg, svgViewPath, onCategoryToggle, onGroupToggle }),
  );
  return { ...hook, onGroupToggle, onCategoryToggle };
}

afterEach(() => {
  cleanup();
  requestReveal(null);
});

describe("useUnfoldForReveal (#4479)", () => {
  it("opens what is folded on the level of a card that is not drawn", () => {
    const pane = mountPane(FOLDED);
    act(() => requestReveal("Admin", "Shop.Admin"));
    expect(pane.onGroupToggle.mock.calls).toEqual([["Ops", false]]);
    expect(pane.onCategoryToggle.mock.calls).toEqual([["infra", false]]);
  });

  it("leaves another level and a request without a path alone", () => {
    const other = mountPane(FOLDED, ["Shop", "Orders"]);
    act(() => requestReveal("Admin", "Shop.Admin"));
    const pane = mountPane(FOLDED);
    pane.onGroupToggle.mockClear();
    act(() => requestReveal("Admin"));
    expect(other.onGroupToggle).not.toHaveBeenCalled();
    expect(pane.onGroupToggle).not.toHaveBeenCalled();
  });

  it("takes back a fold that is not drawn yet, and leaves the drawn ones folded", () => {
    const groups = renderHook(() => useCollapsibleSet<string>()).result;
    act(() => groups.current.toggle("Ops"));
    const pane = mountPane(FOLDED + CARD);
    pane.onGroupToggle.mockImplementation((id, folded) => groups.current.toggle(id, folded));
    // The diagram still draws the card in its open group.
    act(() => groups.current.toggle("Web"));
    act(() => requestReveal("Admin", "Shop.Admin"));
    expect([...groups.current.set]).toEqual(["Ops"]);
    expect(pane.onCategoryToggle.mock.calls).toEqual([["external", false]]);
    // The reader folds it after that: the request is over.
    act(() => groups.current.toggle("Web"));
    pane.rerender();
    expect([...groups.current.set]).toEqual(["Ops", "Web"]);
  });

  it("answers a request made before the pane is there, and only once", () => {
    act(() => requestReveal("Admin", "Shop.Admin"));
    const first = mountPane(FOLDED);
    expect(first.onGroupToggle).toHaveBeenCalledOnce();
    first.unmount();
    // The reader folded the group again and came back from another view.
    expect(mountPane(FOLDED).onGroupToggle).not.toHaveBeenCalled();
  });

  it("asks for them open, so a double click does not fold them again", () => {
    const groups = renderHook(() => useCollapsibleSet<string>()).result;
    act(() => groups.current.toggle("Ops"));
    const pane = mountPane(FOLDED);
    pane.onGroupToggle.mockImplementation((id, folded) => groups.current.toggle(id, folded));
    act(() => requestReveal("Admin", "Shop.Admin"));
    expect([...groups.current.set]).toEqual([]);
    act(() => requestReveal("Admin", "Shop.Admin"));
    expect([...groups.current.set]).toEqual([]);
  });

  it("opens nothing for a node that no group can hold", () => {
    const pane = mountPane(FOLDED, ["Shop", "Orders", "Billing"]);
    act(() => requestReveal("Invoice", "Shop.Orders.Billing.Invoice", { folds: false }));
    expect(pane.onGroupToggle).not.toHaveBeenCalled();
  });
});
