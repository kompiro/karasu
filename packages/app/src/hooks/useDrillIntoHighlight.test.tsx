// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { OutlineNode } from "../components/OutlineView.js";
import { CommandProvider, useCommandRegistry } from "../keyboard/command-context.js";
import type { HighlightAttribute } from "../state/app-reducer.js";
import { useDrillIntoHighlight } from "./useDrillIntoHighlight.js";

afterEach(cleanup);

const node = (id: string, ...children: OutlineNode[]): OutlineNode => ({
  id,
  kind: "service",
  children,
});
const NODES = [
  node("Shop", node("Api")),
  node("Admin", node("Api", node("Ord"))),
  node("__unassigned__", node("Parked", node("Part"))),
];

/** Runs the command and returns what it activated. */
function drill(
  highlightedNodeId: string | null,
  highlightedNodePath: string | null = null,
  highlightAttribute: HighlightAttribute = "data-node-id",
) {
  const onActivateNode = vi.fn<(id: string, ancestors: string[]) => void>();
  let run = () => {};
  function Palette() {
    useDrillIntoHighlight({
      nodes: NODES,
      highlightedNodeId,
      highlightedNodePath,
      highlightAttribute,
      onActivateNode,
    });
    const registry = useCommandRegistry();
    run = () =>
      registry
        .getCommands()
        .find((c) => c.id === "view.drillIntoHighlighted")!
        .run();
    return null;
  }
  render(
    <CommandProvider>
      <Palette />
    </CommandProvider>,
  );
  run();
  return onActivateNode.mock.calls;
}

it("activates the row of the highlighted node, among rows of one id (#3082)", () => {
  expect(drill("Api", "Admin.Api")).toEqual([["Api", ["Admin"]]]);
  expect(drill("Part", "Parked.Part")).toEqual([["Part", ["__unassigned__", "Parked"]]]);
});

it("takes the first row of the id when the highlight carries no path", () => {
  expect(drill("Api")).toEqual([["Api", ["Shop"]]]);
});

it("does nothing without a highlight, or for one that names no row", () => {
  expect(drill(null)).toEqual([]);
  expect(drill("Api", "Gone.Api")).toEqual([]);
  // A deploy container is lit by the id of the node it realizes, not by a row's.
  expect(drill("Api", null, "data-realized-node-id")).toEqual([]);
});
