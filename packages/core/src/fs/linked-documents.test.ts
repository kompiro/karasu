import { describe, expect, it } from "vitest";
import { compileProject } from "../compile/compile.js";
import { compileSystemDiff } from "../compile/compile-diff.js";
import { format } from "../formatter/formatter.js";
import { Parser } from "../parser/parser.js";
import type { DocumentStatus } from "../types/common.js";
import { ImportResolver } from "./import-resolver.js";
import { InMemoryFileSystemProvider } from "./in-memory-provider.js";
import { documentLinksOf } from "./linked-documents.js";

/** A host whose project is `/p`, asked only about an entry inside it. */
class ProjectFs extends InMemoryFileSystemProvider {
  readonly asked: string[] = [];
  async documentStatus(path: string, entryPath: string): Promise<DocumentStatus | undefined> {
    if (!entryPath.startsWith("/p/")) return undefined;
    this.asked.push(path);
    if (!path.startsWith("/p/")) return "outside";
    return this.readFile(path).then(
      () => "found" as const,
      () => "missing" as const,
    );
  }
}

async function project(files: Record<string, string>, fs = new ProjectFs()) {
  for (const [path, content] of Object.entries(files)) await fs.writeFile(path, content);
  return fs;
}

const codes = (diagnostics: { code: string }[]) => diagnostics.map((d) => d.code);

describe("a link to a document of the project (#4479)", () => {
  it.each([
    "./notes/A.md",
    "notes/A.md",
    "../notes/A.md",
    "./notes/設計 メモ.md",
    "./v1.2/release-notes.md",
  ])("accepts %s", (url) => {
    const { value, diagnostics } = Parser.parse(`service A { link "${url}" }`);
    expect(diagnostics).toEqual([]);
    expect(value.services[0].properties.links[0].document).toBeDefined();
  });

  it.each([
    "/etc/notes.md",
    "//host/notes.md",
    "C:/notes.md",
    "javascript:alert(1)//x.md",
    "java\tscript:alert(1)//x.md",
    "notes\\\\A.md",
    "./A.md?raw",
    "./A.md#cycles",
    "./A%2e.md",
    "./A.MD",
    "./A.txt",
  ])("keeps the warning on %s", (url) => {
    const { value, diagnostics } = Parser.parse(`service A { link "${url}" }`);
    expect(codes(diagnostics)).toEqual(["link-url-scheme-not-allowed"]);
    expect(value.services[0].properties.links[0].document).toBeUndefined();
  });

  it("is accepted where a panel shows the link, and nowhere else (TPL-1503)", () => {
    const link = `link "./A.md"`;
    const accepted = `
      system S {
        ${link}
        user U { ${link} }
        service A { ${link}
          domain D { ${link} usecase C { ${link} resource R { ${link} } } }
        }
        client B { ${link} }
        A -> B { ${link} }
      }
      database X { ${link} table T { ${link} } }
      queue Q { ${link} queue-item I { ${link} } }
      storage Y { ${link} bucket K { ${link} } }
      facet pii { ${link} }`;
    const file = Parser.parse(accepted);
    expect(codes(file.diagnostics)).not.toContain("link-url-scheme-not-allowed");
    expect(documentLinksOf(file.value)).toHaveLength(accepted.split(link).length - 1);

    const refusals = [
      `domain D { entity E { ${link} } }`,
      `domain D { entity E { -> F { ${link} } } entity F {} }`,
      `domain D { entity E { E -> F { ${link} } } entity F {} }`,
      `organization O { ${link} }`,
      `organization O { team T { ${link} } }`,
      `organization O { team T { member M { ${link} } } }`,
      `service A {} boundary B { ${link} contains A }`,
    ];
    expect(refusals.map((refused) => codes(Parser.parse(refused).diagnostics))).toEqual(
      refusals.map(() => expect.arrayContaining(["link-url-scheme-not-allowed"])),
    );
  });

  it("is formatted as it was written (TPL-1101)", () => {
    const source = `service A {\n  link "../notes/A.md" "Notes"\n}\n`;
    expect(format(source)).toContain(`link "../notes/A.md" "Notes"`);
  });

  it("is resolved against the file that declares it", async () => {
    const fs = await project({
      "/p/index.krs": `import "./services/order.krs"\nsystem S { service A { link "./notes/A.md" } }`,
      "/p/services/order.krs": `system S { service B { link "../notes/B.md" } }`,
      "/p/notes/A.md": "",
      "/p/notes/B.md": "",
    });
    const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
    expect(diagnostics).toEqual([]);
    expect(documentLinksOf(krsFile).map((l) => l.document)).toEqual([
      { path: "/p/notes/A.md", status: "found" },
      { path: "/p/notes/B.md", status: "found" },
    ]);
  });

  it("keeps two folders' documents of one spelling, on a host that checks and one that does not", async () => {
    const files = {
      "/p/index.krs": `import "./a/a.krs"\nimport "./b/b.krs"\nimport "./c.krs"`,
      "/p/a/a.krs": `system S { link "./README.md" }`,
      "/p/b/b.krs": `system S { link "./README.md" }`,
      "/p/c.krs": `system S { link "./a/README.md" }`,
      "/p/a/README.md": "",
      "/p/b/README.md": "",
    };
    for (const fs of [new ProjectFs(), new InMemoryFileSystemProvider()]) {
      for (const [path, content] of Object.entries(files)) await fs.writeFile(path, content);
      const { krsFile } = await new ImportResolver(fs).resolve("/p/index.krs");
      expect(krsFile.systems[0].properties.links.map((l) => l.document?.path).sort()).toEqual([
        "/p/a/README.md",
        "/p/b/README.md",
      ]);
    }
  });

  it("warns on the line of a link whose file is missing or outside, and asks once per path", async () => {
    const fs = await project({
      "/p/index.krs": `system S {
  service A { link "./none.md" }
  service B { link "none.md" "again" }
  service C { link "../q/other.md" }
}`,
      "/q/other.md": "",
    });
    const { diagnostics } = await new ImportResolver(fs).resolve("/p/index.krs");
    expect(diagnostics.map((d) => [d.code, d.params, d.loc?.start.line])).toEqual([
      ["link-file-not-found", { url: "./none.md", reason: "missing" }, 2],
      ["link-file-not-found", { url: "none.md", reason: "missing" }, 3],
      ["link-file-not-found", { url: "../q/other.md", reason: "outside" }, 4],
    ]);
    expect(fs.asked).toEqual(["/p/none.md", "/q/other.md"]);
  });

  it("fails once when the host fails for every document", async () => {
    const fs = await project({ "/p/index.krs": `system S { link "./a.md" link "./b.md" }` });
    fs.documentStatus = async () => Promise.reject(new Error("the entry is gone"));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    await expect(new ImportResolver(fs).resolve("/p/index.krs")).rejects.toThrow(
      "the entry is gone",
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off("unhandledRejection", onUnhandled);
    expect(unhandled).toEqual([]);
  });

  it("says nothing where the host cannot tell", async () => {
    const fs = await project({ "/elsewhere/index.krs": `system S { link "./none.md" }` });
    const { krsFile, diagnostics } = await new ImportResolver(fs).resolve("/elsewhere/index.krs");
    expect(diagnostics).toEqual([]);
    expect(krsFile.systems[0].properties.links[0].document).toEqual({
      path: "/elsewhere/none.md",
    });
  });
});

describe("a document on the diagram (#4479)", () => {
  const KRS = `system S {
  service A { link "./A.md" "Notes <1>" link "https://example.com" }
  service B { link "./none.md" }
  service C
  A -> B "calls" { link "./A.md" }
  B -> C
}`;
  const render = async (nodeControls: boolean) => {
    const fs = await project({ "/p/index.krs": KRS, "/p/A.md": "" });
    return compileProject("/p/index.krs", fs, { nodeControls, viewPath: ["S"] });
  };
  const card = (svg: string, id: string) => {
    const start = svg.indexOf(`<g data-node-id="${id}"`);
    const next = svg.indexOf("<g data-node-id=", start + 1);
    return svg.slice(start, next === -1 ? undefined : next);
  };

  it("has a button where it can be opened, and leads to the panel where it cannot", async () => {
    const { svg } = await render(true);
    expect(card(svg, "A")).toContain(`data-document-button="A"`);
    expect(card(svg, "A")).toContain("<title>Notes &lt;1&gt;</title>");
    expect(card(svg, "B")).not.toContain("data-document-button");
    expect(card(svg, "B")).toContain(`data-info-button="B"`);
    expect(card(svg, "C")).not.toContain("data-info-button");
  });

  it("is not in the 🔗 count", async () => {
    const { svg } = await render(true);
    expect(card(svg, "A")).toContain(`data-link-count="1"`);
    expect(card(svg, "B")).not.toContain("data-link-count");
  });

  it("leaves no button and no path of the disk in a static SVG", async () => {
    const { svg } = await render(false);
    expect(svg).not.toContain("data-document-button");
    expect(svg).not.toContain("/p/");
    expect(svg).toContain("./A.md");
    expect((await render(true)).svg).toContain("/p/A.md");
  });

  it("draws the lines alike with and without the buttons (ADR-2366)", async () => {
    const lines = (svg: string) => svg.match(/<path[^>]*marker-end[^>]*>/g);
    expect(lines((await render(true)).svg)).toEqual(lines((await render(false)).svg));
  });

  it("is on a card of a compare only when the after side is one the host checks", async () => {
    const fs = await project({ "/p/index.krs": KRS, "/p/A.md": "", "/old/index.krs": KRS });
    const diff = (beforeEntryPath: string, afterEntryPath: string) =>
      compileSystemDiff({
        beforeEntryPath,
        afterEntryPath,
        fs,
        viewPath: ["S"],
        nodeControls: true,
      });
    const current = await diff("/old/index.krs", "/p/index.krs");
    expect(current.svg).toContain("data-document-button");
    const swapped = await diff("/p/index.krs", "/old/index.krs");
    expect(swapped.svg).not.toContain("data-document-button");
    for (const { diagnostics } of [current, swapped]) {
      expect(codes(diagnostics)).toEqual(["link-file-not-found"]);
    }
  });
});
