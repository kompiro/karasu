import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMapFile } from "./realizes.js";
import { translateInfraConfig } from "./translate.js";

afterEach(() => vi.restoreAllMocks());

// An unknown tag, and a list as a key: the library warns about each with the
// text it stands in.
const LOUD = "x-note: !vault hunter2\nx-map:\n  ? [hunter2]\n  : 1\n";

describe("YAML the library would warn about", () => {
  it.each([
    [
      "compose",
      () =>
        translateInfraConfig(`services: { web: { image: nginx } }\n${LOUD}`, { from: "compose" }),
    ],
    [
      "k8s",
      () =>
        translateInfraConfig(`kind: Deployment\nmetadata: { name: web }\n${LOUD}`, { from: "k8s" }),
    ],
    [
      "openapi",
      () =>
        translateInfraConfig(
          `openapi: 3.0.0\ninfo: { title: Web, version: "1" }\npaths: {}\n${LOUD}`,
          { from: "openapi" },
        ),
    ],
    ["the map file", async () => parseMapFile(`web: Desk\n${LOUD}`)],
  ])("is read without printing a line of it: %s", async (_name, read) => {
    const printed = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
    await read();
    expect(printed).not.toHaveBeenCalled();
  });
});
