import { describe, expect, it } from "vitest";
import { buildDrawio } from "../exporter/drawio/build-drawio-project.js";
import { InMemoryFileSystemProvider } from "../fs/in-memory-provider.js";
import { Parser } from "../parser/parser.js";
import { layoutDeploy } from "../renderer/deploy-layout.js";
import { extractModelDeployView } from "../view/deploy-view-extract.js";
import { compileDeployDiff } from "./compile-diff.js";
import { buildAllViewsSvg, compile } from "./compile.js";

/**
 * The deploy view drew one line for all the edges between two services, with the label of
 * the first and the style of the last (#4497). It draws each edge, as the system view does.
 */

const RED = "#FF0000";
const GRAY = "#94A3B8";

/** `<label or "-"> <colour> [dashed]` of each line between two services, in drawing order. */
const linesOf = (svg: string, from = "Order", to = "Stock"): string[] =>
  svg
    .split("<g ")
    .filter((g) => g.includes(`data-edge-from="${from}"`) && g.includes(`data-edge-to="${to}"`))
    .map((g) => {
      const label = /data-edge-label="([^"]*)"/.exec(g)?.[1] ?? "-";
      const color = /stroke="(#[0-9A-Fa-f]{6})"/.exec(g)?.[1];
      return `${label} ${color}${/stroke-dasharray="[^"]+"/.test(g) ? " dashed" : ""}`;
    });

const compiled = (source: string, style?: string, diagramType: "deploy" | "system" = "deploy") => {
  const result = compile(source, { diagramType, ...(style ? { styleSource: style } : {}) });
  expect(result.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return result.svg;
};

const DEPLOY = `
deploy "prod" {
  oci "order" { realizes Order }
  oci "stock" { realizes Stock }
}`;
const shop = (edges: string) => `
system Shop {
  service Order {}
  service Stock {}
  ${edges}
}`;
const MIXED = `Order -> Stock "reserves"
  Order --> Stock "notifies"`;

describe("each edge between two services is a line of the deploy view (#4497)", () => {
  it("draws a sync and an async one, each with its label and dash, as the system view", () => {
    const lines = linesOf(compiled(shop(MIXED) + DEPLOY));
    expect(lines).toEqual([`reserves ${GRAY}`, `notifies ${GRAY} dashed`]);
    expect(linesOf(compiled(shop(MIXED), undefined, "system"))).toEqual(lines);
  });

  it("draws them in the bundle of all views and on the Deploy page of draw.io", () => {
    const file = Parser.parse(shop(MIXED) + DEPLOY).value;
    const each = [`reserves ${GRAY}`, `notifies ${GRAY} dashed`];
    expect(linesOf(buildAllViewsSvg(shop(MIXED) + DEPLOY).svg)).toEqual([...each, ...each]);
    const xml = buildDrawio(file, { view: "deploy" });
    expect(
      [...xml.matchAll(/<mxCell [^>]*edge="1"[^>]*>/g)].map(
        ([c]) => /value="([^"]*)"/.exec(c)?.[1],
      ),
    ).toEqual(["reserves", "notifies"]);
  });

  it.each([
    ["first", "#main", "", [`a ${RED}`, `b ${GRAY}`]],
    ["second", "", "#main", [`a ${GRAY}`, `b ${RED}`]],
  ])("colors only the %s of two lines of one kind", (_, first, second, expected) => {
    const model = shop(`Order -> Stock "a" ${first}\n  Order -> Stock "b" ${second}`) + DEPLOY;
    expect(linesOf(compiled(model, `edge#main { color: ${RED}; }`))).toEqual(expected);
  });

  it("gives the lines different routes", () => {
    const svg = compiled(shop(MIXED) + DEPLOY);
    const paths = svg
      .split("<g ")
      .filter((g) => g.includes('data-edge-from="Order"'))
      .map((g) => /<(?:path|line)[^>]*? (?:d="[^"]*"|x1="[^>]*)/.exec(g)?.[0]);
    expect(paths).toHaveLength(2);
    expect(paths[0]).not.toBe(paths[1]);
  });

  it("draws an edge once where the block of the service repeats it", () => {
    const model = `
system Shop {
  service Order { -> Stock "reserves" }
  service Stock {}
  Order -> Stock "reserves"
}${DEPLOY}`;
    expect(linesOf(compiled(model))).toEqual([`reserves ${GRAY}`]);
  });

  it("leaves the containers where one line puts them", () => {
    const chain = (extra: string) => `
system Shop {
  service A {}
  service B {}
  service C {}
  service D {}
  service E {}
  A -> D
  C -> D
  A -> E
  B -> E
  ${extra}
}
deploy P {
  oci a { realizes A }
  oci b { realizes B }
  oci c { realizes C }
  oci d { realizes D }
  oci e { realizes E }
}`;
    const frames = (src: string) =>
      [...compiled(src).matchAll(/data-container-id="([^"]*)"[^>]*>\s*<rect x="([^"]*)"/g)]
        .sort((a, b) => Number(a[2]) - Number(b[2]))
        .map((m) => m[1]);
    const one = frames(chain(""));
    expect(one).toHaveLength(5);
    expect(frames(chain(`A -> D "x"\n  A -> D "y"\n  A -> D "z"`))).toEqual(one);
  });
});

it("draws two edges from a service to itself as two loops outside its frame (#4497)", () => {
  const model = `${shop(`Order -> Order "retries"\n  Order --> Order "replays"`)}${DEPLOY}`;
  const slice = extractModelDeployView(Parser.parse(model).value);
  const { edges, containers } = layoutDeploy(slice);
  const frame = containers.find((c) => c.id === "Order")!;
  expect(edges).toHaveLength(2);
  for (const { waypoints = [] } of edges) {
    expect(waypoints.length).toBeGreaterThan(0);
    for (const p of waypoints) {
      const inside =
        p.x > frame.x &&
        p.x < frame.x + frame.width &&
        p.y > frame.y &&
        p.y < frame.y + frame.height;
      expect(inside).toBe(false);
    }
  }
  expect(edges[0].waypoints).not.toEqual(edges[1].waypoints);
});

describe("the label of a loop (#4497)", () => {
  const LONG = "retries the reservation until it succeeds";
  /** The middle, the baseline and the text of each label of a line. */
  const textOf = (svg: string, label: string) => {
    const match = new RegExp(`<text x="([^"]*)" y="([^"]*)"[^>]*>${label}<`).exec(svg)!;
    return { x: Number(match[1]), y: Number(match[2]) };
  };

  it.each(["Order", "Stock"])("fits on the canvas, on %s", (id) => {
    const svg = compiled(shop(`${id} -> ${id} "${LONG}"`) + DEPLOY);
    const width = Number(/viewBox="0 0 ([\d.]+)/.exec(svg)![1]);
    const { x } = textOf(svg, LONG);
    // The estimate of the layout, or a bit less, so that a change of font size shows.
    const half = (LONG.length * 6) / 2;
    expect(x - half).toBeGreaterThan(0);
    expect(x + half).toBeLessThan(width);
  });

  it("is below a loop around a bottom corner", () => {
    const model = shop(`Stock -> Stock "first"\n  Stock --> Stock "second"`) + DEPLOY;
    const { edges } = layoutDeploy(extractModelDeployView(Parser.parse(model).value));
    const second = edges[1];
    const run = second.waypoints![0].y;
    expect(run).toBeGreaterThan(second.fromPoint.y);
    expect(textOf(compiled(model), "second").y).toBeGreaterThan(run);
  });
});

describe("a container that stands for a node of each of two systems", () => {
  const two = (first: string, second: string) => `
system Shop { service Order {} service Stock {} Order -> Stock ${first} }
system Admin { service Order {} service Stock {} Order -> Stock ${second} }${DEPLOY}`;

  it("draws the same edge of both systems once", () => {
    expect(linesOf(compiled(two(`"reserves"`, `"reserves"`)))).toEqual([`reserves ${GRAY}`]);
  });

  it("draws two that differ, each in its own style", () => {
    const style = `edge[external] { color: ${RED}; }`;
    expect(linesOf(compiled(two(`"reserves"`, `"reserves" [external]`), style))).toEqual([
      `reserves ${GRAY}`,
      `reserves ${RED}`,
    ]);
  });

  it("draws as many lines whichever system comes first", () => {
    const nodes = "service Order {} service Stock {}";
    const shopTwice = `system Shop { ${nodes} Order -> Stock "a"\n Order -> Stock "a" }`;
    const admin = `system Admin { ${nodes} Order -> Stock "a" }`;
    const each = [`a ${GRAY}`, `a ${GRAY}`];
    expect(linesOf(compiled(`${shopTwice}\n${admin}${DEPLOY}`))).toEqual(each);
    expect(linesOf(compiled(`${admin}\n${shopTwice}${DEPLOY}`))).toEqual(each);
  });
});

describe("the red of a cycle (#4417)", () => {
  const nodes = "service Order {}\n service Stock {}\n";
  const DEPLOY_BOTH = `
deploy P {
  oci a { realizes Shop.Order }
  oci b { realizes Shop.Stock }
  oci c { realizes Order }
  oci d { realizes Stock }
}`;
  const round = "service Order { -> Stock }\n service Stock { -> Order }\n";
  const oneWay = "service Order { -> Stock }\n service Stock {}\n";

  it("marks only the pair on the cycle, of a system and of the nodes outside", () => {
    const colors = (inside: string, outside: string) => {
      const svg = compiled(
        `system Shop { ${inside} }\n${outside}${DEPLOY_BOTH}`,
        `edge[cyclic] { color: ${RED}; }`,
      );
      return [...svg.matchAll(/data-edge-from="([^"]*)"[^]*?stroke="(#[0-9A-Fa-f]{6})"/g)]
        .map(([, from, color]) => `${from} ${color}`)
        .sort();
    };
    const inShop = colors(round, oneWay);
    expect(inShop.filter((l) => l.endsWith(RED))).toHaveLength(2);
    expect(inShop).toHaveLength(3);
    const outside = colors(oneWay, round);
    expect(outside.filter((l) => l.endsWith(RED))).toHaveLength(2);
    expect(outside).toHaveLength(3);
    expect(outside).not.toEqual(inShop);
    expect(colors(nodes, oneWay)).toHaveLength(1);
  });
});

describe("a line derived from a `resource`", () => {
  const model = (edge: string, outside = "") => `
system Shop {
  service Order { domain D { usecase U { resource Stock.items } } }
  database Stock { table items {} }
  ${edge}
}
${outside}${DEPLOY}`;

  it("is not drawn beside a written edge", () => {
    expect(linesOf(compiled(model(`Order --> Stock "loads"`)))).toEqual([`loads ${GRAY} dashed`]);
  });

  it("does not take the style of an edge elsewhere between the same two ids", () => {
    const admin = `system Admin { service Order {} service Stock {} Order -> Stock "x" [external] }\n`;
    const deploy = `deploy P { oci o { realizes Shop.Order } oci s { realizes Shop.Stock } }`;
    const src = model("", admin).replace(DEPLOY, `\n${deploy}`);
    expect(linesOf(compiled(src, `edge[external] { color: ${RED}; }`))).toEqual([`- ${GRAY}`]);
  });
});

describe("the deploy compare", () => {
  const compare = async (before: string, after: string, style: string) => {
    const fs = new InMemoryFileSystemProvider();
    for (const [dir, src] of [
      ["b", before],
      ["a", after],
    ]) {
      await fs.writeFile(`/${dir}/index.krs`, `@import "./s.krs.style"\n${shop(src)}${DEPLOY}`);
      await fs.writeFile(`/${dir}/s.krs.style`, style);
    }
    const paths = { beforeEntryPath: "/b/index.krs", afterEntryPath: "/a/index.krs", fs };
    return (await compileDeployDiff(paths)).svg;
  };

  /** The state of each line, and whether a rule made it wide. */
  const widthsOf = (svg: string) =>
    svg
      .split("<g ")
      .filter((g) => g.includes('data-edge-from="Order"'))
      .map((g) => [/data-diff-state="([^"]*)"/.exec(g)?.[1], /stroke-width="5"/.test(g)]);

  it("keeps the style of the line that stayed beside a removed one", async () => {
    const svg = await compare(
      `Order -> Stock "a"\n  Order --> Stock "b" [external]`,
      `Order -> Stock "a"`,
      `edge[external] { stroke-width: 5px; }`,
    );
    expect(widthsOf(svg)).toEqual([
      ["unchanged", false],
      ["removed", true],
    ]);
  });

  it("reads the id of a line in its own revision", async () => {
    const svg = await compare(
      `Order -> Stock "kept"\n  Order -> Stock "gone"`,
      `Order -> Stock "kept"`,
      `edge#Order->Stock { stroke-width: 5px; }`,
    );
    // The two shared the base id before, so there neither had it.
    expect(widthsOf(svg)).toEqual([
      ["unchanged", true],
      ["removed", false],
    ]);
  });

  it.each([
    ["first", `Order -> Stock "x" [external]\n  Order -> Stock "x"`, `Order -> Stock "x"`, true],
    ["second", `Order -> Stock "x"\n  Order -> Stock "x" [external]`, `Order -> Stock "x"`, true],
    [
      "plain",
      `Order -> Stock "x"\n  Order -> Stock "x" [external]`,
      `Order -> Stock "x" [external]`,
      false,
    ],
    [
      "one that got an id beside a plain one",
      `Order -> Stock "x"\n  Order -> Stock "x" [external]`,
      `Order -> Stock "x" [external] #main`,
      false,
    ],
    [
      "one whose tags were reordered",
      `Order -> Stock "x"\n  Order -> Stock "x" [external, legacy]`,
      `Order -> Stock "x" [legacy, external]`,
      false,
    ],
  ])("draws the edge that went as removed, where only a tag differs: %s", async (...row) => {
    const [, before, after, goneIsWide] = row;
    const svg = await compare(before, after, `edge[external] { stroke-width: 5px; }`);
    expect(widthsOf(svg)).toEqual([
      ["unchanged", !goneIsWide],
      ["removed", goneIsWide],
    ]);
  });

  it("leaves an edge whose tag alone changed as it is", async () => {
    const svg = await compare(`Order -> Stock "x"`, `Order -> Stock "x" [external]`, "");
    expect(widthsOf(svg)).toEqual([["unchanged", false]]);
  });

  it("adds no line where a cycle opens elsewhere", async () => {
    // The container stands for a node of both systems, whose two edges only the mark of
    // the cycle tells apart.
    const fs = new InMemoryFileSystemProvider();
    const model = (back: string) => `
system Shop { service Order {} service Stock {} Order -> Stock ${back} }
system Admin { service Order {} service Stock {} Order -> Stock }${DEPLOY}`;
    await fs.writeFile("/b/index.krs", model("\n Stock -> Order"));
    await fs.writeFile("/a/index.krs", model(""));
    const paths = { beforeEntryPath: "/b/index.krs", afterEntryPath: "/a/index.krs", fs };
    const { svg } = await compileDeployDiff(paths);
    expect(widthsOf(svg)).toEqual([["unchanged", false]]);
    expect(linesOf(svg, "Stock", "Order")).toHaveLength(1);
  });
});

describe("an id that names two lines (#4497)", () => {
  const twice = shop(`Order -> Stock "a"\n  Order -> Stock "b"`) + DEPLOY;
  const ambiguous = (diagnostics: readonly { code: string }[]) =>
    diagnostics.filter((d) => d.code === "ambiguous-edge-base").length;

  it("is reported by a compile of the deploy view, as by one of the system view", () => {
    for (const diagramType of ["deploy", "system"] as const) {
      expect(ambiguous(compile(twice, { diagramType }).diagnostics)).toBe(2);
    }
    const one = shop(`Order -> Stock "a"\n  Order --> Stock "b"`) + DEPLOY;
    expect(ambiguous(compile(one, { diagramType: "deploy" }).diagnostics)).toBe(0);
  });

  it("is reported once per edge by the bundle of all views", () => {
    expect(ambiguous(buildAllViewsSvg(twice).diagnostics)).toBe(2);
  });

  it("is reported by a compare, for each side that has it", async () => {
    const fs = new InMemoryFileSystemProvider();
    await fs.writeFile("/b/index.krs", twice);
    await fs.writeFile("/a/index.krs", shop(`Order -> Stock "a"`) + DEPLOY);
    const count = async (before: string, after: string) => {
      const paths = { beforeEntryPath: before, afterEntryPath: after, fs };
      return ambiguous((await compileDeployDiff(paths)).diagnostics);
    };
    expect(await count("/b/index.krs", "/a/index.krs")).toBe(2);
    expect(await count("/a/index.krs", "/b/index.krs")).toBe(2);
    expect(await count("/b/index.krs", "/b/index.krs")).toBe(4);
  });
});
