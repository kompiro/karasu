import { describe, expect, it } from "vitest";
import { compileDeployDiff } from "../compile/compile-diff.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { edgeKey } from "../view/edge-key.js";

// #4175: the deploy compare view paired its ghost lines by their two containers,
// so a relabel or a change of arrow kind of the one line a pair draws, or
// losing that pair's first edge, read as unchanged with the new label. Lines are
// now paired one by one, as the system view (#4102): a changed one reads as
// removed and added (kompiro's decision on #4175). A ghost line is drawn
// without its kind, so each line carries its own state to the renderer.

const model = (edges: string) => `
system Shop {
  service Api {}
  database Db {}
${edges}
}
deploy Prod {
  oci api { realizes Api }
  oci db { realizes Db }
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

/** `<label>:<state>` of each ghost line drawn from `Api` to `Db`, sorted. */
function drawn(svg: string): string[] {
  return [...svg.matchAll(/<g [^>]*data-edge-from="Api"[^>]*data-edge-to="Db"[^>]*>/g)]
    .map(
      (m) =>
        `${/data-edge-label="([^"]*)"/.exec(m[0])?.[1] ?? ""}:${/data-diff-state="([^"]*)"/.exec(m[0])?.[1] ?? ""}`,
    )
    .sort();
}

const pair = edgeKey({ from: "Api", to: "Db" });

describe("the deploy compare view pairs its ghost lines one by one (#4175)", () => {
  it("draws a relabelled line twice, removed and added", async () => {
    const r = await compare(`  Api -> Db "reads"`, `  Api -> Db "writes"`);
    expect(drawn(r.svg)).toEqual(["reads:removed", "writes:added"]);
    expect(r.edgeDiff.get(pair)?.state).toBe("changed");
  });

  it("draws a line whose arrow kind changed twice, removed and added", async () => {
    const r = await compare(`  Api -> Db "reads"`, `  Api --> Db "reads"`);
    expect(drawn(r.svg)).toEqual(["reads:added", "reads:removed"]);
  });

  it("draws the old line removed when the first of two edges goes", async () => {
    // The pair drew `reads`, its first edge; now it draws `writes`.
    const r = await compare(`  Api -> Db "reads"\n  Api -> Db "writes"`, `  Api -> Db "writes"`);
    expect(drawn(r.svg)).toEqual(["reads:removed", "writes:added"]);
  });

  it("keeps an untouched line unchanged", async () => {
    const r = await compare(`  Api -> Db "reads"`, `  Api -> Db "reads"`);
    expect(drawn(r.svg)).toEqual(["reads:unchanged"]);
    expect(r.edgeDiff.get(pair)?.state).toBe("unchanged");
  });

  it("leaves a pair's line unchanged when only an edge it does not draw is added", async () => {
    // The deploy view draws one line per pair, its first edge; a second edge
    // between the same two services is not drawn on either side.
    const r = await compare(`  Api -> Db "reads"`, `  Api -> Db "reads"\n  Api -> Db "writes"`);
    expect(drawn(r.svg)).toEqual(["reads:unchanged"]);
  });
});
