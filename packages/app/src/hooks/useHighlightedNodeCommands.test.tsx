// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { OutlineNode } from "../components/OutlineView.js";
import { CommandProvider, useCommandRegistry } from "../keyboard/command-context.js";
import type { ActiveView, HighlightAttribute } from "../state/app-reducer.js";
import { useHighlightedNodeCommands } from "./useHighlightedNodeCommands.js";

afterEach(cleanup);

const node = (id: string, ...children: OutlineNode[]): OutlineNode => ({
  id,
  kind: "service",
  children,
});
const NODES = [
  node("Shop", node("Buyer"), node("Api")),
  node(
    "Admin",
    node("Buyer"),
    node("Api", node("Ord", node("Pay", node("T"))), node("Bill", node("Send", node("T")))),
  ),
  node("__unassigned__", node("Parked", node("Part"))),
];

/** Runs the command and returns what it activated. */
function drill(
  highlightedNodeId: string | null,
  highlightedNodePath: string | null = null,
  highlightAttribute: HighlightAttribute = "data-node-id",
  {
    activeView = "system",
    viewPath = [],
    nodes = NODES,
    showsEntities = false,
  }: {
    activeView?: ActiveView;
    viewPath?: string[];
    nodes?: OutlineNode[];
    showsEntities?: boolean;
  } = {},
  command = "view.drillIntoHighlighted",
) {
  const onActivateNode = vi.fn<(id: string, ancestors: string[]) => void>();
  const onShowDetails = vi.fn<(id: string, ancestors: string[]) => void>();
  let run = () => {};
  function Palette() {
    useHighlightedNodeCommands({
      activeView,
      viewPath,
      showsEntities,
      nodes,
      highlightedNodeId,
      highlightedNodePath,
      highlightAttribute,
      onActivateNode,
      onShowDetails,
    });
    const registry = useCommandRegistry();
    run = () =>
      registry
        .getCommands()
        .find((c) => c.id === command)!
        .run();
    return null;
  }
  render(
    <CommandProvider>
      <Palette />
    </CommandProvider>,
  );
  run();
  return (command === "view.showDetails" ? onShowDetails : onActivateNode).mock.calls;
}

it("activates the row of the highlighted node, among rows of one id (#3082)", () => {
  expect(drill("Api", "Admin.Api")).toEqual([["Api", ["Admin"]]]);
  expect(drill("Part", "Parked.Part")).toEqual([["Part", ["__unassigned__", "Parked"]]]);
});

it("takes the first row of the id when the highlight carries no path", () => {
  expect(drill("Api")).toEqual([["Api", ["Shop"]]]);
});

it("prefers the row on the level on screen, where the preview lights a link's node", () => {
  const nodes = (viewPath: string[]) => drill("Api", null, "data-node-id", { viewPath });
  expect(nodes(["Admin"])).toEqual([["Api", ["Admin"]]]);
  expect(nodes(["Gone"])).toEqual([["Api", ["Shop"]]]);
  // Cards drawn away from their row: a resource beside its usecase, a user beside the frame.
  const at = (id: string) =>
    drill(id, null, "data-node-id", { viewPath: ["Admin", "Api", "Bill"] })[0][1];
  expect(at("T")).toEqual(["Admin", "Api", "Bill", "Send"]);
  expect(at("Buyer")).toEqual(["Admin"]);
});

it("takes the shallowest row among those that share as much of the open path", () => {
  const nodes = [node("Shop", node("Api", node("Pay")), node("Pay"))];
  expect(drill("Pay", null, "data-node-id", { nodes })).toEqual([["Pay", ["Shop"]]]);
});

it("takes the entity or the resource of one id, whichever the view on screen draws (#4532)", () => {
  const sales = node("Sales", node("Place", node("Order")), {
    ...node("Order"),
    kind: "entity",
  });
  const details = (showsEntities: boolean) =>
    drill(
      "Order",
      null,
      "data-node-id",
      { nodes: [node("Shop", sales)], viewPath: ["Shop", "Sales"], showsEntities },
      "view.showDetails",
    );
  expect(details(false)).toEqual([["Order", ["Shop", "Sales", "Place"]]]);
  expect(details(true)).toEqual([["Order", ["Shop", "Sales"]]]);
});

it("finds the row under an open top-level node, whose path leaves the pseudo-system out", () => {
  const nodes = [node("Shop", node("Part")), ...NODES.slice(2)];
  expect(drill("Part", null, "data-node-id", { nodes, viewPath: ["Parked"] })).toEqual([
    ["Part", ["__unassigned__", "Parked"]],
  ]);
});

it("takes the service of a system's id, unless the highlight names the system or nothing else has the id", () => {
  const nodes = [{ ...node("Shop", node("Shop", node("Orders"))), kind: "system" }];
  expect(drill("Shop", null, "data-node-id", { nodes })).toEqual([["Shop", ["Shop"]]]);
  expect(drill("Shop", "Shop", "data-node-id", { nodes })).toEqual([["Shop", []]]);
  expect(drill("Shop")).toEqual([["Shop", []]]);
});

it("does nothing in the deploy view, where the first block's unit of the id would open", () => {
  expect(drill("Api", null, "data-node-id", { activeView: "deploy" })).toEqual([]);
});

it("does nothing without a highlight, or for one that names no row", () => {
  expect(drill(null)).toEqual([]);
  expect(drill("Api", "Gone.Api")).toEqual([]);
  // A deploy container is lit by the id of the node it realizes, not by a row's.
  expect(drill("Api", null, "data-realized-node-id")).toEqual([]);
});

it("asks for the details of the same row (#3083)", () => {
  const details = (id: string | null, path: string | null = null) =>
    drill(id, path, "data-node-id", {}, "view.showDetails");
  expect(details("Api", "Admin.Api")).toEqual([["Api", ["Admin"]]]);
  expect(details(null)).toEqual([]);
});
