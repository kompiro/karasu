// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindBackAndForward, createMemoryHistory } from "./navigation-history.js";

describe("createMemoryHistory (#4285)", () => {
  it("moves between entries, tells the listener, and stops at both ends", () => {
    const history = createMemoryHistory();
    const listener = vi.fn<() => void>();
    history.subscribe(listener);
    history.replace("#a");
    history.push("#b");
    expect(listener).not.toHaveBeenCalled();
    history.go(-1);
    expect(history.hash()).toBe("#a");
    history.go(-1);
    expect(history.hash()).toBe("#a");
    history.go(1);
    history.go(1);
    expect(history.hash()).toBe("#b");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("drops the forward entries on push", () => {
    const history = createMemoryHistory();
    history.replace("#a");
    history.push("#b");
    history.go(-1);
    history.push("#c");
    history.go(1);
    expect(history.hash()).toBe("#c");
    history.go(-1);
    expect(history.hash()).toBe("#a");
  });
});

describe("bindBackAndForward", () => {
  let unbind = () => {};
  afterEach(() => unbind());

  const press = (button: number) =>
    ["mousedown", "mouseup", "auxclick"].map((type) =>
      document.body.dispatchEvent(
        new MouseEvent(type, { button, bubbles: true, cancelable: true }),
      ),
    );

  it("moves once per press and keeps the browser from moving, at the first entry too", () => {
    const history = createMemoryHistory();
    history.replace("#a");
    history.push("#b");
    unbind = bindBackAndForward(window, history);
    expect(press(3)).toEqual([false, false, false]);
    expect(history.hash()).toBe("#a");
    expect(press(3)).toEqual([false, false, false]);
    press(4);
    expect(history.hash()).toBe("#b");
    expect(press(0)).toEqual([true, true, true]);
  });

  it("takes the key chords some mice send, and leaves other keys", () => {
    const history = createMemoryHistory();
    history.replace("#a");
    history.push("#b");
    unbind = bindBackAndForward(window, history);
    const key = (init: KeyboardEventInit) =>
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }),
      );
    expect(key({ key: "ArrowLeft" })).toBe(true);
    expect(key({ key: "ArrowLeft", altKey: true })).toBe(false);
    expect(history.hash()).toBe("#a");
    expect(key({ key: "]", metaKey: true })).toBe(false);
    expect(history.hash()).toBe("#b");
  });
});
