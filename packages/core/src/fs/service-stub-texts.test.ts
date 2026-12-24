import { describe, it, expect } from "vitest";
import type { KrsNode } from "../types/ast";
import { ImportResolver } from "./import-resolver";
import { InMemoryFileSystemProvider } from "./in-memory-provider";

// S3, a `service` without content (#3720): where the definition writes no
// `label` or `description`, the declaration without content fills it. What the
// definition writes wins, also where a path import only went through it, and a
// value filled in from elsewhere does not count. Among declarations without
// content, the first that has each.

async function resolveA(files: Record<string, string>) {
  const fs = new InMemoryFileSystemProvider();
  for (const [name, src] of Object.entries(files)) await fs.writeFile(`/p/${name}`, src);
  const result = await new ImportResolver(fs).resolve("/p/index.krs");
  const s = result.krsFile.systems.find((n) => n.id === "S");
  const found = s?.children.filter((c) => c.id === "A") ?? [];
  expect(found).toHaveLength(1);
  return { a: found[0] as KrsNode, diagnostics: result.diagnostics };
}

const texts = ({ label, properties }: KrsNode) => ({ label, description: properties.description });

/** The `label` / `description` lines of a block, for those that are given. */
const lines = (label?: string, description?: string) =>
  `${label ? `label "${label}"\n` : ""}${description ? `description "${description}"\n` : ""}`;
const stub = (label?: string, description?: string) =>
  `service A {\n${lines(label, description)}}\n`;
const definition = (label?: string, description?: string) =>
  `service A {\n${lines(label, description)}domain D {}\n}\n`;

/**
 * The stub in the entry's `system S`, and the definition in `d.krs`, brought in
 * by each import form, with the import line before and after the system.
 */
function forms(stubBlock: string, definitionBlock: string): Record<string, Record<string, string>> {
  const entry = (line: string, before: boolean) => {
    const system = `system S {\n${stubBlock}}\n`;
    return before ? `${line}\n${system}` : `${system}${line}\n`;
  };
  const result: Record<string, Record<string, string>> = {};
  for (const before of [true, false]) {
    const at = before ? "import first" : "import last";
    result[`bare-id import, ${at}`] = {
      "index.krs": entry(`import { A } from "./d.krs"`, before),
      "d.krs": definitionBlock,
    };
    result[`whole-file import, ${at}`] = {
      "index.krs": entry(`import "./d.krs"`, before),
      "d.krs": `system S {\n${definitionBlock}}\n`,
    };
    result[`path import through the definition, ${at}`] = {
      "index.krs": entry(`import { S.A.D } from "./d.krs"`, before),
      "d.krs": `system S {\n${definitionBlock}}\n`,
    };
  }
  return result;
}

describe("a service without content fills what its definition does not write (#3720)", () => {
  for (const [name, files] of Object.entries(forms(stub("Stub", "From the stub"), definition()))) {
    it(`the definition writes neither: the stub's, ${name}`, async () => {
      const { a, diagnostics } = await resolveA(files);
      expect(texts(a)).toEqual({ label: "Stub", description: "From the stub" });
      expect(a.children.map((c) => c.id)).toEqual(["D"]);
      expect(diagnostics).toEqual([]);
    });
  }

  for (const [name, files] of Object.entries(
    forms(stub("Stub", "From the stub"), definition("Def", "From the definition")),
  )) {
    it(`the definition writes both: the definition's, ${name}`, async () => {
      const { a, diagnostics } = await resolveA(files);
      expect(texts(a)).toEqual({ label: "Def", description: "From the definition" });
      expect(diagnostics).toEqual([]);
    });
  }

  for (const [name, files] of Object.entries(forms(stub("Stub"), definition(undefined, "Def")))) {
    it(`each is decided on its own: the stub's label, the definition's description, ${name}`, async () => {
      const { a } = await resolveA(files);
      expect(texts(a)).toEqual({ label: "Stub", description: "Def" });
    });
  }

  for (const [name, files] of Object.entries(
    forms(stub(), definition("Def", "From the definition")),
  )) {
    it(`the stub writes neither: the definition's, ${name}`, async () => {
      const { a } = await resolveA(files);
      expect(texts(a)).toEqual({ label: "Def", description: "From the definition" });
    });
  }

  it("the stub in an imported file, the definition in the entry", async () => {
    for (const before of [true, false]) {
      const line = `import { S.A } from "./s.krs"\n`;
      const system = `system S {\n${definition()}}\n`;
      const { a, diagnostics } = await resolveA({
        "index.krs": before ? `${line}${system}` : `${system}${line}`,
        "s.krs": `system S {\n${stub("Stub", "From the stub")}}\n`,
      });
      expect(texts(a)).toEqual({ label: "Stub", description: "From the stub" });
      expect(diagnostics).toEqual([]);
    }
  });

  it("a value the imported file filled in from its own stub is the stub's, not the definition's", async () => {
    // x.krs's `S.A` is its stub, filled by the definition it imports. The entry
    // reaches it through a path import, which only goes through `A`.
    const x = `import { A } from "./d.krs"\nsystem S {\n${stub("FromX")}}\n`;
    for (const line of [`import { S.A.D } from "./x.krs"`, `import "./x.krs"`]) {
      const own = await resolveA({
        "index.krs": `${line}\nsystem S {\n${stub("Entry")}}\n`,
        "x.krs": x,
        "d.krs": definition(),
      });
      expect(own.a.label).toBe("Entry");
      const none = await resolveA({
        "index.krs": `${line}\nsystem S {\n${stub()}}\n`,
        "x.krs": x,
        "d.krs": definition(),
      });
      expect(none.a.label).toBe("FromX");
    }
  });
});

describe("services without content: the first that has each (#3720)", () => {
  const files = (first: string, second: string) => ({
    "index.krs": `import "./one.krs"\nimport "./two.krs"\n`,
    "one.krs": `system S {\n${first}}\n`,
    "two.krs": `system S {\n${second}}\n`,
  });

  it("only the second has a label: the second's, not dropped as adding nothing", async () => {
    const { a, diagnostics } = await resolveA(files(stub(), stub("Second", "Also second")));
    expect(texts(a)).toEqual({ label: "Second", description: "Also second" });
    expect(diagnostics).toEqual([]);
  });

  it("both have a label: the first's", async () => {
    const { a } = await resolveA(files(stub("First"), stub("Second", "From the second")));
    expect(texts(a)).toEqual({ label: "First", description: "From the second" });
  });

  it("then a definition without them: still the first stub's", async () => {
    const { a } = await resolveA({
      ...files(stub(), stub("Second")),
      "index.krs": `import "./one.krs"\nimport "./two.krs"\nimport { A } from "./d.krs"\n`,
      "d.krs": definition(),
    });
    expect(a.label).toBe("Second");
    expect(a.children.map((c) => c.id)).toEqual(["D"]);
  });

  it("at the top level, two in one file", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile(
      "/p/index.krs",
      `import { A } from "./d.krs"\nsystem S {\n  A -> B\n  service B {}\n}\n`,
    );
    await fs.writeFile("/p/d.krs", `${stub()}${stub("Second")}${definition()}`);
    const result = await new ImportResolver(fs).resolve("/p/index.krs");
    const [a] = result.krsFile.systems[0].children.filter((c) => c.id === "A");
    expect(a.label).toBe("Second");
  });
});
