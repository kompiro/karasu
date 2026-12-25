// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindMouseButtons, createMemoryHistory } from "./navigation-history.js";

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

describe("bindMouseButtons", () => {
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
    unbind = bindMouseButtons(window, history);
    expect(press(3)).toEqual([false, false, false]);
    expect(history.hash()).toBe("#a");
    expect(press(3)).toEqual([false, false, false]);
    press(4);
    expect(history.hash()).toBe("#b");
    expect(press(0)).toEqual([true, true, true]);
  });
});
