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

/** Each variable a file declares, as `name@line`. */
function declaredNames(file: string): string[] {
  const names: string[] = [];
  walk(parseFile(file).program, (n: Node) => {
    if (n.type !== "VariableDeclarator") return;
    const id = n.id as Node;
    if (id.type === "Identifier") names.push(`${id.name as string}@${lineOf(n)}`);
    for (const p of (id.properties as Node[] | undefined) ?? []) {
      names.push(`${(p.key as Node).name as string}@${lineOf(n)}`);
    }
  });
  return names;
}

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

  it("looks for <script> blocks after the frontmatter only, as oxlint's Astro loader does", () => {
    const text = [
      `---`,
      `const example = "<script>const = ;</script>";`,
      `---`,
      `<script>const real = 1;</script>`,
    ].join("\n");
    expect(declaredNames(write("fence.astro", text))).toEqual(["example@2", "real@4"]);
  });

  it("reads a <script> as the browser does: an empty or legacy JavaScript type is code, a data- attribute is not its type", () => {
    const text = [
      `<script type="">const { compile } = await import("@karasu-tools/core");</script>`,
      `<script type>const bare = 1;</script>`,
      `<script data-type="application/ld+json">const dataAttribute = 1;</script>`,
      `<script type="text/x-javascript">const legacy = 1;</script>`,
      `<script type="text/javascript; charset=utf-8">const parameter = 1;</script>`,
      `<script language="javascript">const language = 1;</script>`,
      `<script type="application/ld+json">{ "@context": "https://schema.org" }</script>`,
      `<script type="importmap">{ "imports": {} }</script>`,
    ].join("\n");
    expect(declaredNames(write("types.astro", text))).toEqual([
      "compile@1",
      "bare@2",
      "dataAttribute@3",
      "legacy@4",
      "parameter@5",
      "language@6",
    ]);
  });

  it("throws with the path on a file that does not parse", () => {
    expect(() => parseFile(write("bad.ts", "const = ;\n"))).toThrow(/bad\.ts does not parse/);
  });
});
