import { describe, expect, it } from "vitest";
import { classifyUrlArgument } from "./url-argument.js";

describe("classifyUrlArgument (#4501)", () => {
  it.each(["icons/pay.svg", "./icons/pay.svg", "../pay.SVG", "my icon.svg", ".svg"])(
    "takes %s for a file",
    (path) => {
      expect(classifyUrlArgument(path)).toEqual({ kind: "file", path });
    },
  );

  it.each(["database", "client-web", "icons/pay", "pay.svg.bak", "svg", ""])(
    "takes %j for the name of an icon",
    (name) => {
      expect(classifyUrlArgument(name)).toEqual({ kind: "name", name });
    },
  );

  it.each([
    ["data", "data:image/svg+xml,%3Csvg/%3E"],
    ["data", "DATA:image/svg+xml;base64,AAAA.svg"],
    ["remote", "https://example.com/pay.svg"],
    ["remote", "//example.com/pay.svg"],
    ["remote", "file:///etc/pay.svg"],
    ["remote", "C:\\icons\\pay.svg"],
    ["absolute-file", "/icons/pay.svg"],
  ])("tells %s from a file: %s", (kind, argument) => {
    expect(classifyUrlArgument(argument)).toEqual({ kind });
  });
});
