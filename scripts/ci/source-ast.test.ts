import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { astroTemplate, lineOf, parseFile, walk, type Node } from "./source-ast.js";

// The scans that use `parseFile` fail on a file that does not parse, so a
// valid file it cannot read would be a false red across all of them.

const work = mkdtempSync(join(tmpdir(), "karasu-source-ast-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const write = (name: string, text: string) => {
  writeFileSync(join(work, name), text);
  return join(work, name);
};

describe("parseFile", () => {
  it("reads what TypeScript and Node accept: decorators, accessor fields, a CommonJS top-level return", () => {
    expect(() =>
      parseFile(
        write(
          "deco.ts",
          "function d(t: unknown, c: unknown) {}\nexport class A {\n  @d accessor x = 1;\n  @d m() {}\n}\n",
        ),
      ),
    ).not.toThrow();
    expect(() =>
      parseFile(write("ret.cjs", "if (process.env.X) return;\nmodule.exports = 1;\n")),
    ).not.toThrow();
  });

  it("reads an .astro file's frontmatter and the scripts the browser runs, not data scripts", () => {
    const text = [
      `---`,
      `const a = 1;`,
      `---`,
      `<script type="application/ld+json">{ "@context": "https://schema.org" }</script>`,
      `<script type="text/template"><p>{{ x }}</p></script>`,
      `<script>const b = 2;</script>`,
      `<script type="module">const c = 3;</script>`,
      `<p data-k="v">{a}</p>`,
    ].join("\n");
    const file = write("page.astro", text);
    const names: string[] = [];
    walk(parseFile(file).program, (n: Node) => {
      if (n.type === "VariableDeclarator")
        names.push(`${(n.id as Node).name as string}@${lineOf(n)}`);
    });
    expect(names).toEqual(["a@2", "b@6", "c@7"]);
    // The template is what is left: code blanked, lines kept.
    const template = astroTemplate(text).split("\n");
    expect(template).toHaveLength(8);
    expect(template[1].trim()).toBe("");
    expect(template[3]).toContain("schema.org");
    expect(template[5]).toBe(`<script>${" ".repeat("const b = 2;".length)}</script>`);
    expect(template[7]).toBe(`<p data-k="v">{a}</p>`);
  });

  it("throws with the path on a file that does not parse", () => {
    expect(() => parseFile(write("bad.ts", "const = ;\n"))).toThrow(/bad\.ts does not parse/);
  });
});
