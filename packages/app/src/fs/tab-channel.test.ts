import { describe, expect, it } from "vitest";
import { parseOutsideEvent } from "./tab-channel.js";

// #4478: a tab on another version of the app may send anything.
describe("parseOutsideEvent", () => {
  it.each([
    { type: "create", path: "/a" },
    { type: "change", path: "/a" },
    { type: "delete", path: "/a" },
    { type: "delete", path: "/a", movedTo: "/b" },
  ])("takes %o", (event) => {
    expect(parseOutsideEvent({ ...event, extra: 1 })).toEqual(event);
  });

  it.each([
    [null],
    ["delete"],
    [{}],
    [{ type: "rename", path: "/a" }],
    [{ type: "change" }],
    [{ type: "change", path: 1 }],
    [{ type: "delete", path: "/a", movedTo: null }],
  ])("drops %o", (data) => {
    expect(parseOutsideEvent(data)).toBeNull();
  });
});
