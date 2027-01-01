// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { runFromPalette } from "../keyboard/palette-origin.js";
import { keepReturnPlace } from "../keyboard/return-place.js";
import { useEntityViewForDetails, useNodeDetailsRequest } from "./useNodeDetailsRequest.js";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

const ASKED = { nodeId: "Api", nodePath: "Shop.Api", level: ["Shop"] };

function setup() {
  document.body.innerHTML = `
    <button id="row"></button>
    <button id="files"></button>
    <div class="node-detail-panel"><button id="inside"></button></div>`;
  const focus = (id: string) => document.getElementById(id)!.focus();
  focus("row");
  const { result } = renderHook(() => useNodeDetailsRequest(vi.fn<(path: string[]) => void>()));
  return { focus, result, returnTo: () => result.current.request?.returnTo?.id };
}

it("ends a waiting request on the reader's next key or press, not on the held one", () => {
  const { result } = setup();
  act(() => result.current.ask(ASKED));
  fireEvent.keyDown(document.body, { key: "Enter", repeat: true });
  expect(result.current.request).not.toBeNull();
  fireEvent.keyDown(document.body, { key: "a" });
  expect(result.current.request).toBeNull();
  act(() => result.current.ask(ASKED));
  fireEvent.pointerDown(document.body);
  expect(result.current.request).toBeNull();
  act(() => result.current.ask(ASKED));
  fireEvent.popState(window);
  expect(result.current.request).toBeNull();
});

it("returns to where the reader was, before the palette too, and past a panel it replaces", () => {
  const { focus, result, returnTo } = setup();
  act(() => result.current.ask(ASKED));
  expect(returnTo()).toBe("row");
  const fromPalette = (id: string) =>
    act(() => runFromPalette(document.getElementById(id), () => result.current.ask(ASKED)));
  fromPalette("files");
  expect(returnTo()).toBe("files");
  const panel = document.querySelector(".node-detail-panel")!;
  keepReturnPlace(panel, document.getElementById("files"));
  fromPalette("inside");
  expect(returnTo()).toBe("files");
  // A panel the pointer opened has no place, and an earlier one is not its own.
  keepReturnPlace(panel, null);
  fromPalette("inside");
  expect(returnTo()).toBeUndefined();
  // The palette's place is not kept for a request that comes later.
  focus("row");
  act(() => result.current.ask(ASKED));
  expect(returnTo()).toBe("row");
});

it.each<[string, Parameters<typeof toggled>[0], boolean[]]>([
  ["on for an entity of the level on screen", { inEntityView: true }, [true]],
  ["not before the level of the entity", { inEntityView: true, viewPath: [] }, []],
  ["not where the drawing has none", { inEntityView: true, hasEntityView: false }, []],
  ["not under all layers", { inEntityView: true, isAllLayersOpen: true }, []],
  ["no second time", { inEntityView: true, isOpen: true }, []],
  ["off for another node, once its level is open", { openedLevel: true, isOpen: true }, [false]],
  ["not off while the level on screen may have the node", { isOpen: true }, []],
])("turns the entity view %s (#4532)", (_, args, calls) => {
  expect(toggled(args)).toEqual(calls);
});

function toggled({
  inEntityView = false,
  openedLevel = false,
  isOpen = false,
  viewPath = ["Shop"],
  isAllLayersOpen = false,
  hasEntityView = true,
}): boolean[] {
  const request = {
    ...{ ...ASKED, inEntityView, returnTo: null },
    openLevel: vi.fn<() => void>(),
    done: vi.fn<() => void>(),
  };
  const setIsOpen = vi.fn<(isOpen: boolean) => void>();
  renderHook(() =>
    useEntityViewForDetails({ request, openedLevel }, [isOpen, setIsOpen], {
      ...{ viewPath, isAllLayersOpen, hasEntityView },
    }),
  );
  return setIsOpen.mock.calls.map(([to]) => to);
}
