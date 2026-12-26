// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AppAction } from "../state/app-reducer.js";
import { useHostHighlight } from "./useHostHighlight.js";

afterEach(cleanup);

const highlight = {
  nodeId: "Api",
  attribute: undefined,
  declaredAt: { path: { tree: "model" as const, segments: ["Api"] }, filePath: "/admin.krs" },
  seq: 1,
};
const indexOf = (path: string) => new Map([[path, "/admin.krs"]]);

function setup() {
  const dispatch = vi.fn<(action: AppAction) => void>();
  const initialProps = {
    highlight,
    highlightedNodeId: null as string | null,
    highlightedNodePath: null as string | null,
    highlightAttribute: "data-node-id",
    appResets: 0,
    nodeFileIndexByPath: indexOf("Admin.Api"),
    orgFileIndexByPath: new Map<string, string>(),
    systems: [],
  };
  const hook = renderHook((props) => useHostHighlight({ ...props, dispatch }), { initialProps });
  return {
    paths: () => dispatch.mock.calls.map(([a]) => "nodePath" in a && a.nodePath),
    rerender: (props: Partial<typeof initialProps>) => hook.rerender({ ...initialProps, ...props }),
  };
}

it("lights the declared node, and follows it into the model of a later compile (#2935)", () => {
  const { paths, rerender } = setup();
  expect(paths()).toEqual(["Admin.Api"]);
  // The host switched to the node's own file, whose model has no system.
  const lit = { highlightedNodeId: "Api", highlightedNodePath: "Admin.Api" };
  rerender({ ...lit, nodeFileIndexByPath: indexOf("Api") });
  expect(paths()).toEqual(["Admin.Api", "Api"]);
  // A compile that changes nothing for it asks for nothing.
  rerender({
    highlightedNodeId: "Api",
    highlightedNodePath: "Api",
    nodeFileIndexByPath: indexOf("Api"),
  });
  expect(paths()).toHaveLength(2);
});

it.each([
  ["cleared", { highlightedNodeId: null, highlightedNodePath: null }],
  ["replaced", { highlightedNodeId: "Api", highlightedNodePath: "Shop.Api" }],
])("does not light it again once the user has %s it", (_name, lit) => {
  const { paths, rerender } = setup();
  rerender({ ...lit, nodeFileIndexByPath: indexOf("Api") });
  expect(paths()).toEqual(["Admin.Api"]);
  // The next request does.
  rerender({ ...lit, nodeFileIndexByPath: indexOf("Api"), highlight: { ...highlight, seq: 2 } });
  expect(paths()).toEqual(["Admin.Api", "Api"]);
});

it("lights it again when opening the file cleared it, and corrects it after the compile (#2935)", () => {
  const { paths, rerender } = setup();
  // SELECT_FILE clears the highlight before the new file is compiled.
  rerender({ appResets: 1 });
  expect(paths()).toEqual(["Admin.Api", "Admin.Api"]);
  const lit = { appResets: 1, highlightedNodeId: "Api", highlightedNodePath: "Admin.Api" };
  rerender({ ...lit, nodeFileIndexByPath: indexOf("Api") });
  expect(paths()).toEqual(["Admin.Api", "Admin.Api", "Api"]);
});

it("does not light it again for an opened file when the user had cleared it (#2935)", () => {
  const { paths, rerender } = setup();
  rerender({ highlightedNodeId: "Api", highlightedNodePath: "Admin.Api" });
  rerender({});
  rerender({ appResets: 1 });
  rerender({ appResets: 1, nodeFileIndexByPath: indexOf("Api") });
  expect(paths()).toEqual(["Admin.Api"]);
});

it("remembers the clear after a second request for the node that was lit already (#2935)", () => {
  const { paths, rerender } = setup();
  const next = { highlight: { ...highlight, seq: 2 } };
  const lit = { highlightedNodeId: "Api", highlightedNodePath: "Admin.Api" };
  rerender(lit);
  rerender({ ...lit, ...next });
  expect(paths()).toHaveLength(2);
  rerender(next);
  rerender({ ...next, appResets: 1 });
  expect(paths()).toHaveLength(2);
});

it("takes the deploy container of the same id for a replacement (#2935)", () => {
  const { paths, rerender } = setup();
  // No single node has the declaration, so the id alone is lit.
  const next = { highlight: { ...highlight, seq: 2 }, nodeFileIndexByPath: new Map() };
  const lit = { highlightedNodeId: "Api", highlightedNodePath: null };
  rerender({ ...next, ...lit });
  const container = { ...next, ...lit, highlightAttribute: "data-realized-node-id" };
  rerender(container);
  rerender({ ...container, nodeFileIndexByPath: indexOf("Admin.Api") });
  rerender({ ...next, appResets: 1 });
  expect(paths()).toEqual(["Admin.Api", undefined]);
});
