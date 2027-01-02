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

// The definition a path import goes through is the one whose body the service
// there has. That service can be put together from several files, and then the
// declaration that arrived first need not be it.
describe("a path import through a service put together from two files (#4547)", () => {
  const inSystem = (service: string) => `system S {\n${service}}\n`;
  const part = (label?: string, description?: string) =>
    `service A {\n${lines(label, description)}domain P {}\n}\n`;
  const sources = {
    "part.krs": inSystem(part("Part", "From the part")),
    "d.krs": inSystem(definition("Def", "From the definition")),
    "top.krs": definition("Def", "From the definition"),
  };
  const toPart = `import { S.A.P } from "./part.krs"\n`;
  const middles: Record<string, string> = {
    "the whole file": `${toPart}import "./d.krs"\n`,
    "its system": `${toPart}import { S } from "./d.krs"\n`,
    "a path to the service": `${toPart}import { S.A } from "./d.krs"\n`,
    "a bare id in a system": `${toPart}import { A } from "./d.krs"\n`,
    "a bare id at the top level": `${toPart}import { A } from "./top.krs"\n`,
    "a bare id in a system, on the line before": `import { A } from "./d.krs"\n${toPart}`,
    "a bare id at the top level, on the line before": `import { A } from "./top.krs"\n${toPart}`,
  };
  const through = `import { S.A.D } from "./mid.krs"\n`;
  const entries: Record<string, Record<string, string>> = {
    "on its own": { "index.krs": through },
    "into a service without content, after it": { "index.krs": `${inSystem(stub())}${through}` },
    "through one more file": {
      "index.krs": `import { S.A.D } from "./hop.krs"\n`,
      "hop.krs": through,
    },
  };

  for (const [how, mid] of Object.entries(middles)) {
    for (const [name, entry] of Object.entries(entries)) {
      it(`a part, then the definition by ${how}: the definition's, ${name}`, async () => {
        const { a, diagnostics } = await resolveA({ ...sources, ...entry, "mid.krs": mid });
        expect(texts(a)).toEqual({ label: "Def", description: "From the definition" });
        expect(a.children.map((c) => c.id)).toEqual(["D"]);
        expect(diagnostics).toEqual([]);
      });
    }
  }

  // The service arrives whole, but there it is only what path imports reached.
  for (const [name, mid] of Object.entries({
    "the definition": `import { S.A.D } from "./d.krs"\n`,
    "a service put together from two files": `import { S.A.D } from "./assembled.krs"\n`,
  })) {
    for (const line of ["import ", "import { S } from ", "import { S.A } from "]) {
      it(`into a service without content, by ${line}a file whose path import goes through ${name}`, async () => {
        const { a, diagnostics } = await resolveA({
          ...sources,
          "assembled.krs": middles["the whole file"],
          "mid.krs": mid,
          "index.krs": `${inSystem(stub())}${line}"./mid.krs"\n`,
        });
        expect(texts(a)).toEqual({ label: "Def", description: "From the definition" });
        expect(a.children.map((c) => c.id)).toEqual(["D"]);
        expect(diagnostics).toEqual([]);
      });
      it(`on its own, by ${line}a file whose path import goes through ${name}`, async () => {
        const { a, diagnostics } = await resolveA({
          ...sources,
          "assembled.krs": middles["the whole file"],
          "mid.krs": mid,
          "index.krs": `${line}"./mid.krs"\n`,
        });
        expect(texts(a)).toEqual({ label: "Def", description: "From the definition" });
        expect(diagnostics).toEqual([]);
      });
    }
  }

  it("the part writes neither: the definition's, not none", async () => {
    for (const mid of Object.values(middles)) {
      const files = { ...sources, "part.krs": inSystem(part()), "mid.krs": mid };
      const { a } = await resolveA({ ...files, "index.krs": through });
      expect(texts(a)).toEqual({ label: "Def", description: "From the definition" });
    }
  });

  it("the definition writes neither: not the part's, and a stub's where there is one", async () => {
    const files = { ...sources, "d.krs": inSystem(definition()), "mid.krs": middles["its system"] };
    const own = await resolveA({ ...files, "index.krs": through });
    expect(texts(own.a)).toEqual({ label: undefined, description: undefined });
    const filled = await resolveA({
      ...files,
      "index.krs": `${through}${inSystem(stub("Stub", "From the stub"))}`,
    });
    expect(texts(filled.a)).toEqual({ label: "Stub", description: "From the stub" });
  });

  it("two path imports through two definitions: the first one's", async () => {
    const [toMid, both] = [through, { ...sources, "mid.krs": middles["the whole file"] }];
    const partFirst = await resolveA({ ...both, "index.krs": `${toPart}${toMid}` });
    expect(partFirst.a.label).toBe("Part");
    const midFirst = await resolveA({ ...both, "index.krs": `${toMid}${toPart}` });
    expect(midFirst.a.label).toBe("Def");
  });

  it("shows what the file it goes through shows, whichever two imports are there", async () => {
    const everyForm = (file: string, child: string) =>
      ["", "{ S } from ", "{ S.A } from ", "{ A } from ", `{ S.A.${child} } from `].map(
        (what) => `import ${what}"./${file}"\n`,
      );
    const imports = [
      ...everyForm("part.krs", "P"),
      ...everyForm("d.krs", "D"),
      `import { A } from "./top.krs"\n`,
    ];
    const differ: string[] = [];
    let partFirst = 0;
    for (const first of imports) {
      for (const second of imports) {
        // The edge asks for a top-level `A`, so each form puts one into `S`.
        const mid = `${first}${second}system S {\nA -> B\nservice B {}\n}\n`;
        const shown = (await resolveA({ ...sources, "index.krs": mid })).a;
        expect(shown.children).not.toHaveLength(0);
        const ids = shown.children.map((c) => c.id).join();
        if (ids === "P,D" && shown.label === "Def") partFirst++;
        for (const { id } of shown.children) {
          const index = `import { S.A.${id} } from "./mid.krs"\n`;
          const { a } = await resolveA({ ...sources, "mid.krs": mid, "index.krs": index });
          const [got, want] = [a, shown].map((node) => JSON.stringify(texts(node)));
          if (got !== want) differ.push(`${mid}${index}${got}, not ${want}`);
        }
      }
    }
    expect(differ).toEqual([]);
    // The shape of #4547 is among them: the part arrived first, and the
    // service shows the definition.
    expect(partFirst).toBeGreaterThan(0);
  });
});
