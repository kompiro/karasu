// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { runFromPalette } from "../keyboard/palette-origin.js";
import { keepReturnPlace } from "../keyboard/return-place.js";
import { useNodeDetailsRequest } from "./useNodeDetailsRequest.js";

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
