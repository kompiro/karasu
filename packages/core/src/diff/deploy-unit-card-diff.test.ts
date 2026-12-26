import { describe, expect, it } from "vitest";
import { compileDeployDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";

// #4355: one deploy unit is one card per container it realizes, but the compare
// kept one state per unit id, so the container processed last decided for every
// card. A unit moved from `Api` to `Pay` read as removed in both.

const model = (units: string) => `
system S {
  service Api {}
  service Pay {}
}
deploy P {
${units}
  oci "api" { realizes Api }
}
`;

async function compare(before: string, after: string) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile("/b/index.krs", model(before));
  await fs.writeFile("/a/index.krs", model(after));
  return compileDeployDiff({
    beforeEntryPath: "/b/index.krs",
    afterEntryPath: "/a/index.krs",
    fs,
  });
}

/** `data-diff-state` of each drawn card, by its `data-node-id`. */
function drawn(svg: string): Record<string, string | undefined> {
  return Object.fromEntries(
    [...svg.matchAll(/<g [^>]*data-node-id="([^"]*)"[^>]*>/g)].map((m) => [
      m[1],
      /data-diff-state="([^"]*)"/.exec(m[0])?.[1],
    ]),
  );
}

const inApi = `  oci "web" { realizes Api }`;
const inPay = `  oci "web" { realizes Pay }`;
const inBoth = `  oci "web" { realizes Api, Pay }`;
const inNone = `  oci "web" {}`;

describe("the deploy compare view gives each card of a unit its own state (#4355)", () => {
  it.each([
    ["moved to another service", inApi, inPay, { "Api::web": "removed", "Pay::web": "added" }],
    ["moved back", inPay, inApi, { "Api::web": "added", "Pay::web": "removed" }],
    ["gained a service", inApi, inBoth, { "Api::web": "unchanged", "Pay::web": "added" }],
    ["gained an earlier service", inPay, inBoth, { "Api::web": "added", "Pay::web": "unchanged" }],
    ["lost a service", inBoth, inApi, { "Api::web": "unchanged", "Pay::web": "removed" }],
    ["lost an earlier service", inBoth, inPay, { "Api::web": "removed", "Pay::web": "unchanged" }],
    ["lost every service", inApi, inNone, { "Api::web": "removed", web: "added" }],
    ["gained its first service", inNone, inApi, { "Api::web": "added", web: "removed" }],
    ["stayed in one service", inPay, inPay, { "Pay::web": "unchanged" }],
    ["stayed without a service", inNone, inNone, { web: "unchanged" }],
  ])("%s", async (_name, before, after, cards) => {
    const { svg } = await compare(before, after);
    expect(drawn(svg)).toEqual({ ...cards, "Api::api": "unchanged" });
  });

  it("reads as changed under the bare unit id when its cards differ", async () => {
    const moved = await compare(inApi, inPay);
    expect(moved.nodeDiff.get("web")).toEqual({ state: "changed" });
    expect(moved.nodeDiff.get("api")?.state).toBe("unchanged");
  });

  it("keeps the label change under the bare unit id when a service is gained too", async () => {
    const { svg, nodeDiff } = await compare(
      inApi,
      `  oci "web" {\n    label "Web"\n    realizes Api, Pay\n  }`,
    );
    expect(drawn(svg)).toMatchObject({ "Api::web": "changed", "Pay::web": "added" });
    expect(nodeDiff.get("web")).toEqual({
      state: "changed",
      changes: { label: { before: undefined, after: "Web" } },
    });
  });
});
