import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { astroTemplate, lineOf, moduleTarget, parseFile, walk, type Node } from "./source-ast.js";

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

  it("reads an .astro file's code where Astro's compiler finds it", () => {
    // Frontmatter after a blank line, with a top-level return and a fence
    // followed by spaces, then markup on the closing fence's line.
    const frontmatter = [
      ``,
      `---`,
      `const lead = 1;`,
      `if (!lead) return Astro.redirect("/");`,
      `---  `,
      `<p>x</p>`,
    ].join("\n");
    expect(declaredNames(write("front.astro", frontmatter))).toEqual(["lead@3"]);
    const glued = [`---`, `const glued = 1;`, `---<p>x</p>`].join("\n");
    expect(declaredNames(write("glued.astro", glued))).toEqual(["glued@2"]);
    // A self-closing <script> has no content: the next one is its own block,
    // whatever the first one's type.
    const selfClosing = [
      `<script type="application/ld+json" src="/data.json" />`,
      `<p>{"const = ;"}</p>`,
      `<script>const after = 1;</script>`,
    ].join("\n");
    expect(declaredNames(write("self.astro", selfClosing))).toEqual(["after@3"]);
    // Offsets are UTF-16, as JavaScript's are: Japanese text before a block
    // does not shift it. A <script> in an HTML comment is not an element.
    const offsets = [
      `<p>日本語のテキスト</p>`,
      `<!-- <script>const = ;</script> -->`,
      `<div>{[1].map(() => <script>const inExpression = 1;</script>)}</div>`,
    ].join("\n");
    expect(declaredNames(write("offsets.astro", offsets))).toEqual(["inExpression@3"]);
    // What the compiler reports, and a type no one can read, throw.
    expect(() => parseFile(write("unclosed.astro", `<div><script>const b = 2;</div>`))).toThrow(
      /unclosed\.astro does not parse/,
    );
    expect(() =>
      parseFile(write("dynamic.astro", `<script type={kind}>const c = 1;</script>`)),
    ).toThrow(/whose type is JSXExpressionContainer/);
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
      `<script data-note=" language='json' ">const quoted = 1;</script>`,
    ].join("\n");
    expect(declaredNames(write("types.astro", text))).toEqual([
      "compile@1",
      "bare@2",
      "dataAttribute@3",
      "legacy@4",
      "parameter@5",
      "language@6",
      // An attribute's quoted value is not an attribute.
      "quoted@9",
    ]);
  });

  it("throws with the path on a file that does not parse", () => {
    expect(() => parseFile(write("bad.ts", "const = ;\n"))).toThrow(/bad\.ts does not parse/);
  });
});

describe("moduleTarget", () => {
  it("follows a tsconfig paths alias as TypeScript does: to a file it names, else on to packages", () => {
    const dir = join(work, "alias");
    mkdirSync(join(dir, "src"), { recursive: true });
    mkdirSync(join(dir, "node_modules", "zod"), { recursive: true });
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          paths: {
            "*": ["./src/*"],
            "@table": ["./src/none.ts", "./src/data.json", "./src/local.ts"],
          },
        },
      }),
    );
    writeFileSync(join(dir, "src", "local.ts"), "export const l = 1;\n");
    // `$&` in a specifier is text, not a replacement pattern.
    writeFileSync(join(dir, "src", "a$&b.ts"), "export const a = 1;\n");
    const main = join(dir, "main.ts");
    expect(moduleTarget(main, "local")).toEqual({
      kind: "path",
      bases: [join(dir, "src", "local")],
    });
    expect(moduleTarget(main, "a$&b")).toEqual({ kind: "path", bases: [join(dir, "src", "a$&b")] });
    // Only the first substitution that names a file is the target: a reader
    // that saw the later ones could pick a file the import does not name.
    writeFileSync(join(dir, "src", "data.json"), "[]");
    expect(moduleTarget(main, "@table")).toEqual({
      kind: "path",
      bases: [join(dir, "src", "data.json")],
    });
    // The catch-all names no file for `zod`, so the installed package is it.
    expect(moduleTarget(main, "zod")).toEqual({ kind: "package", name: "zod" });
    expect(moduleTarget(main, "node:fs")).toEqual({ kind: "package", name: "node:fs" });
    expect(moduleTarget("packages/core-wasm/src/index.js", "#wasm-module")).toEqual({
      kind: "path",
      bases: ["workerd", "inline"].map((form) => `packages/core-wasm/src/module.${form}.js`),
    });
    expect(() => moduleTarget(main, "nowhere")).toThrow(/none of its files exists/);
  });
});
