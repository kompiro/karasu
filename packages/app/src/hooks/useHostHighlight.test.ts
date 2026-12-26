// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { AppAction } from "../state/app-reducer.js";
import { useHostHighlight } from "./useHostHighlight.js";

afterEach(cleanup);

const declaredAt = {
  path: { tree: "model" as const, segments: ["Api"] },
  filePath: "/admin.krs",
};

it("lights the declared node, and does not light it again when a compile ends (#2935)", () => {
  const dispatch = vi.fn<(action: AppAction) => void>();
  const orgFileIndexByPath = new Map<string, string>();
  const highlight = { nodeId: "Api", attribute: undefined, declaredAt, seq: 1 };
  const { rerender } = renderHook((props) => useHostHighlight({ ...props, dispatch }), {
    initialProps: {
      highlight,
      nodeFileIndexByPath: new Map([["Admin.Api", "/admin.krs"]]),
      orgFileIndexByPath,
    },
  });
  expect(dispatch.mock.calls).toEqual([
    [
      {
        type: "SET_HIGHLIGHTED_NODE",
        nodeId: "Api",
        highlightAttribute: undefined,
        nodePath: "Admin.Api",
      },
    ],
  ]);

  // The compile that follows an edit: the user may have cleared the highlight.
  rerender({ highlight, nodeFileIndexByPath: new Map(), orgFileIndexByPath });
  expect(dispatch).toHaveBeenCalledTimes(1);

  // The next request reads the new index, and falls back to the id.
  rerender({
    highlight: { ...highlight, seq: 2 },
    nodeFileIndexByPath: new Map(),
    orgFileIndexByPath,
  });
  expect(dispatch).toHaveBeenLastCalledWith(
    expect.objectContaining({ nodeId: "Api", nodePath: undefined }),
  );
});
