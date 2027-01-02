import { afterEach, describe, expect, it } from "vitest";
import {
  buildAllLayersSvg,
  buildAllViewsSvg,
  buildAllViewsSvgProject,
  buildDrillDownSvg,
  compile,
  compileProject,
  inlineShapeFiles,
  InMemoryFileSystemProvider,
  registerIcon,
  synthesizeSharePayload,
  withoutPictures,
} from "../index.js";
import { compileSystemDiff } from "./compile-diff.js";
import { PICTURE_CARD } from "../renderer/corner-pictogram.js";
import { resetRegistryToBuiltins } from "../renderer/shapes.js";
import { BUILTIN_ICON_SOURCES } from "../shapes/builtin-icons.generated.js";
import { getIconDef } from "../shapes/shape-registry.js";
import { hostileSvgs } from "../testing/hostile-svgs.js";

const svgOf = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24z" fill="${color}"/></svg>`;
const uriOf = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;
const BLUE = svgOf("#00f");
const RED = svgOf("#f00");

const MODEL = `@import "theme/main.krs.style"
system Shop {
  service Payment {
    label "Payment"
    description "Takes money"
  }
  service Orders { label "Orders" }
}`;

/** Holds `files` from the start; the provider's own writes are asynchronous. */
class ProjectFiles extends InMemoryFileSystemProvider {
  constructor(private contents: Record<string, string>) {
    super();
  }
  override async readFile(path: string): Promise<string> {
    return this.contents[path] ?? super.readFile(path);
  }
}
const project = (files: Record<string, string>) => new ProjectFiles(files);
const shop = (style: string, files: Record<string, string> = {}) =>
  project({ "/index.krs": MODEL, "/theme/main.krs.style": style, ...files });

/** The picture on each card that has one: the attributes of its one definition. */
const picturesIn = (svg: string) =>
  Array.from(svg.matchAll(/<use href="#(krs-picture-[0-9a-f]{16})"[^>]*>/g), ([, id]) => {
    const [definition, ...others] = svg.match(new RegExp(`<image id="${id}"[^>]*>`, "g")) ?? [];
    expect(others).toEqual([]);
    return definition;
  });
/** `svg` outside its attribute values: the elements and the text. */
const markupOf = (svg: string) => svg.replace(/"[^"]*"/g, '""');

const PAYMENT = '#Payment { shape: url("./icons/pay.svg"); }';

describe("an SVG file as a shape (#4501)", () => {
  afterEach(resetRegistryToBuiltins);

  it.each(["shape", "icon"] as const)(
    "is a picture in the card's corner in %s mode",
    async (displayMode) => {
      const fs = shop(PAYMENT, { "/theme/icons/pay.svg": BLUE });
      const drawn = await compileProject("/index.krs", fs, { displayMode });
      const named = await compileProject(
        "/index.krs",
        shop('#Payment { shape: url("database"); }'),
        { displayMode },
      );
      expect(drawn.warnings.map((w) => w.kind)).toEqual(named.warnings.map((w) => w.kind));
      const [picture, ...others] = picturesIn(drawn.svg);
      expect(others).toEqual([]);
      expect(picture).toContain(`href="${uriOf(BLUE)}"`);
      expect(picture).toContain('width="20" height="20" preserveAspectRatio="xMidYMid meet"');
      // The text stands where it does beside a built-in icon, and the card is as large.
      const textsOf = (svg: string) => svg.match(/<text\b[\s\S]*?<\/text>/g);
      expect(textsOf(drawn.svg)).toEqual(textsOf(named.svg));
      expect(drawn.svg.match(/<svg[^>]*>/)?.[0]).toBe(named.svg.match(/<svg[^>]*>/)?.[0]);
    },
  );

  it("gives the text the slots every built-in card design has", () => {
    for (const { name } of BUILTIN_ICON_SOURCES) {
      const { viewBoxWidth, viewBoxHeight, labelSlot, descriptionSlot } = getIconDef(name)!;
      expect({ ...PICTURE_CARD, name }).toMatchObject({
        name,
        viewBoxWidth,
        viewBoxHeight,
        labelSlot,
        descriptionSlot,
      });
    }
  });

  it("is relative to the sheet, so two sheets can name two files by one path", async () => {
    const fs = project({
      "/index.krs": MODEL.replace("system", '@import "other/b.krs.style"\nsystem'),
      "/theme/main.krs.style": '#Payment { shape: url("icon.svg"); }',
      "/other/b.krs.style": '#Orders { shape: url("icon.svg"); }',
      "/theme/icon.svg": BLUE,
      "/other/icon.svg": RED,
      "/icon.svg": svgOf("#fff"),
    });
    const { svg } = await compileProject("/index.krs", fs);
    expect(svg).toContain(uriOf(BLUE));
    expect(svg).toContain(uriOf(RED));
    expect(picturesIn(svg)).toHaveLength(2);
  });

  it("is defined once in a drawing, however many cards show it", async () => {
    const fs = shop('service { shape: url("./icons/pay.svg"); }', { "/theme/icons/pay.svg": BLUE });
    const { svg } = await compileProject("/index.krs", fs);
    expect(picturesIn(svg)).toHaveLength(2);
    expect(svg.split("data:image")).toHaveLength(2);
  });

  it("is in the export of the drill-down levels, on each level that shows it", async () => {
    const krs = "system S { service A { domain D { usecase U {} } } }";
    const style = `service, domain { shape: url("${uriOf(BLUE)}"); }`;
    const { svg } = buildDrillDownSvg(krs, style);
    for (const node of ["A", "D"]) {
      const card = svg.slice(svg.indexOf(`data-node-id="${node}"`));
      expect(card.slice(0, card.indexOf("<text"))).toMatch(/<use href="#krs-picture-/);
    }
    expect(picturesIn(svg).length).toBeGreaterThan(1);
  });

  it("is defined once in every document that holds several drawings", () => {
    const krs = "system S { service A { domain D { usecase U {} } } }\nsystem T { service B {} }";
    const style = `service, domain { shape: url("${uriOf(BLUE)}"); }`;
    const layers = buildAllLayersSvg(krs, style).svg;
    for (const svg of [
      buildDrillDownSvg(krs, style).svg,
      buildAllViewsSvg(krs, style).svg,
      layers,
    ]) {
      expect(picturesIn(svg).length).toBeGreaterThan(1);
      expect(svg.split("data:image")).toHaveLength(2);
    }
  });

  it("embeds a file whose XML is broken below its root, and draws the card whole", async () => {
    const broken = BLUE.replace("</svg>", "<g></svg>");
    const fs = shop(PAYMENT, { "/theme/icons/pay.svg": broken });
    const { svg, warnings } = await compileProject("/index.krs", fs);
    expect(picturesIn(svg)[0]).toContain(uriOf(broken));
    expect(svg).toContain(">Payment<");
    expect(warnings.filter((w) => w.kind.startsWith("style-"))).toEqual([]);
  });

  it("keeps two projects with one path apart, drawn at the same time", async () => {
    const [a, b] = await Promise.all(
      [BLUE, RED].map((svg) =>
        compileProject("/index.krs", shop(PAYMENT, { "/theme/icons/pay.svg": svg })),
      ),
    );
    expect(a.svg).toContain(uriOf(BLUE));
    expect(a.svg).not.toContain(uriOf(RED));
    expect(b.svg).toContain(uriOf(RED));
  });

  it.each(Object.entries(hostileSvgs("https://beacon.example")))(
    "puts no element of a hostile file into any drawing: %s",
    async (_, hostile) => {
      const fs = shop(PAYMENT, { "/theme/icons/pay.svg": hostile });
      const style = await inlineShapeFiles(PAYMENT, "/theme/main.krs.style", fs);
      const base64 = PAYMENT.replace(
        "./icons/pay.svg",
        `data:image/svg+xml;base64,${Buffer.from(hostile).toString("base64")}`,
      );
      const krs = MODEL.replace(/^@import.*\n/, "");
      const svgs = [
        (await compileProject("/index.krs", fs)).svg,
        (await compileProject("/index.krs", fs, { displayMode: "icon" })).svg,
        (await buildAllViewsSvgProject("/index.krs", fs)).svg,
        compile(krs, { styleSource: style }).svg,
        compile(krs, { styleSource: base64 }).svg,
        buildAllViewsSvg(krs, style).svg,
        buildAllViewsSvg(krs, base64).svg,
      ];
      for (const svg of svgs) {
        expect(picturesIn(svg).length).toBeGreaterThan(0);
        for (const picture of picturesIn(svg))
          expect(picture).toContain(`href="${uriOf(hostile)}"`);
        expect(markupOf(svg)).not.toMatch(/<script|foreignObject|<animate|iframe|#00f|pwned/i);
        expect(svg).not.toMatch(/javascript:|beacon\.example\//);
        expect(withoutPictures(svg)).not.toContain("data:image");
        expect(withoutPictures(svg)).toContain(">Payment<");
      }
    },
  );

  it("draws a data URI as its decoded, checked text and never as written", () => {
    const krs = MODEL.replace(/^@import.*\n/, "");
    const styleSource = `#Payment { shape: url("data:image/svg+xml;x=\\"><script>1</script>,${BLUE.replaceAll('"', "'")}"); }`;
    const { svg } = compile(krs, { styleSource });
    expect(svg).toContain(uriOf(BLUE.replaceAll('"', "'")));
    expect(svg).not.toContain("<script");
  });

  describe("what cannot be drawn is a box with a warning", () => {
    const warningsOf = async (argument: string, files: Record<string, string> = {}) => {
      const fs = shop(`/* one */\n#Payment, #Orders { shape: url("${argument}"); }`, files);
      const { svg, warnings } = await compileProject("/index.krs", fs);
      const box = await compileProject("/index.krs", shop("#Payment, #Orders { shape: box; }"));
      expect(svg).toBe(box.svg);
      return warnings.filter((w) => w.kind.startsWith("style-"));
    };
    const at = { file: "/theme/main.krs.style", start: { line: 2 } };

    it("not found", async () => {
      expect(await warningsOf("./none.svg")).toMatchObject([
        {
          kind: "style-shape-file-not-found",
          params: { property: "shape", path: "./none.svg" },
          loc: at,
        },
      ]);
    });

    it.each([
      ["./a.svg", "not-svg", "SECRET=1"],
      ["./a.svg", "too-large", BLUE.replace("><", `>${" ".repeat(65_536)}<`)],
      ["https://example.com/a.svg", "remote", ""],
      ["//example.com/a.svg", "remote", ""],
      ["/etc/a.svg", "absolute-path", ""],
      ["data:image/png;base64,AAAA", "other-data", ""],
    ])("%s: %s", async (argument, reason, content) => {
      const files = { "/theme/a.svg": content };
      expect(await warningsOf(argument, content ? files : {})).toMatchObject([
        { kind: "style-shape-file-unusable", params: { source: argument, reason }, loc: at },
      ]);
    });

    it("cuts a long data URI short in the message", async () => {
      const [warning] = await warningsOf(`data:image/png,${"A".repeat(500)}`);
      expect(JSON.stringify(warning.params).length).toBeLessThan(150);
    });

    it("has no files to read when the sheet comes as a text", () => {
      const { svg, warnings } = compile(MODEL.replace(/^@import.*\n/, ""), {
        styleSource: PAYMENT,
      });
      expect(picturesIn(svg)).toEqual([]);
      expect(warnings.map((w) => w.kind)).toContain("style-shape-file-not-found");
    });
  });

  it("is a file also where a host has registered an icon of that name", async () => {
    registerIcon({ name: "pay.svg", body: "<g/>" });
    const fs = shop('#Payment { shape: url("pay.svg"); }');
    const { svg, warnings } = await compileProject("/index.krs", fs);
    expect(svg).not.toContain("<g/>");
    expect(warnings.map((w) => w.kind)).toContain("style-shape-file-not-found");
  });

  it("keeps drawing a registered icon whose name holds a colon", async () => {
    registerIcon({ name: "brand:logo", body: '<path d="M1 1"/>' });
    const fs = shop('#Payment { shape: url("brand:logo"); }');
    const { svg, warnings } = await compileProject("/index.krs", fs);
    expect(svg).toContain('<path d="M1 1"/>');
    expect(warnings.filter((w) => w.kind.startsWith("style-"))).toEqual([]);
  });

  it("draws the later version's picture in a comparison", async () => {
    const fs = project({
      "/before.krs": MODEL.replace("theme/main", "before/main"),
      "/after.krs": MODEL,
      "/before/main.krs.style": PAYMENT,
      "/before/icons/pay.svg": BLUE,
      "/theme/main.krs.style": PAYMENT,
      "/theme/icons/pay.svg": RED,
    });
    const { svg } = await compileSystemDiff({
      beforeEntryPath: "/before.krs",
      afterEntryPath: "/after.krs",
      fs,
    });
    expect(picturesIn(svg)).toHaveLength(1);
    expect(svg).toContain(uriOf(RED));
  });

  it("is on the cards of a database canvas with a folded group", () => {
    const model = `system Shop {
  database Db {
    table orders {}
    table customers {}
    table audit_log {}
    orders -> audit_log
    boundary sales {
      contains orders
      contains customers
    }
  }
}`;
    const picture = `shape: url("data:image/svg+xml,${encodeURIComponent(BLUE)}");`;
    const canvas = (style: string, collapsedGroups?: ReadonlySet<string>) => {
      const result = compile(model, {
        diagramType: "system",
        viewPath: ["Shop", "Db"],
        groupBy: "boundary",
        interactive: true,
        collapsedGroups,
        styleSource: style,
      });
      return result.svg;
    };
    const everyTable = `table { ${picture} }`;
    const open = canvas(everyTable);
    expect(picturesIn(open)).toHaveLength(3);
    const group = open.match(/data-collapse-group="([^"]+)"/)![1].replaceAll("&quot;", '"');
    const folded = canvas(everyTable, new Set([group]));
    expect(folded).toContain("krs-group-stub");
    expect(picturesIn(folded)).not.toHaveLength(0);
    expect(folded.split("data:image")).toHaveLength(2);
    // A picture that only a folded card had is not in the drawing at all.
    expect(canvas(`#orders { ${picture} }`, new Set([group]))).not.toContain("data:image");
  });

  it("is drawn in an entity view", async () => {
    const fs = project({
      "/index.krs": `@import "theme/main.krs.style"
system Shop { service S { domain D {
  entity Order { label "Order" }
  entity Item { label "Item" }
  Order -> Item "has"
} } }`,
      "/theme/main.krs.style": '#Order { shape: url("./icons/pay.svg"); }',
      "/theme/icons/pay.svg": BLUE,
    });
    const result = await compileProject("/index.krs", fs, { viewPath: ["Shop", "S", "D"] });
    const svg = "entityView" in result ? result.entityView?.svg : undefined;
    expect(svg).toContain(uriOf(BLUE));
  });

  describe("sharing", () => {
    const files = { "/theme/icons/pay.svg": BLUE };

    it("carries the picture in the sheet, and the reader draws the same", async () => {
      const fs = shop(PAYMENT, files);
      const { krs, style } = await synthesizeSharePayload("/index.krs", fs);
      expect(style).toContain(`url("${uriOf(BLUE)}")`);
      const reader = project({ "/index.krs": krs, "/index.krs.style": style! });
      const shared = await compileProject("/index.krs", reader);
      expect(shared.svg).toBe((await compileProject("/index.krs", fs)).svg);
      expect(compile(krs, { styleSource: style }).svg).toContain(uriOf(BLUE));
    });

    it("can leave it out, and the reader is told", async () => {
      const { krs, style } = await synthesizeSharePayload("/index.krs", shop(PAYMENT, files), {
        withoutShapeFiles: true,
      });
      expect(style).not.toContain("data:");
      const { warnings } = compile(krs, { styleSource: style });
      expect(warnings.map((w) => w.kind)).toContain("style-shape-file-not-found");
    });
  });

  it("inlineShapeFiles changes the readable paths of a sheet's text and nothing else", async () => {
    const source = `/* "./a.svg" */
#A, #B { shape: url("./a.svg"); /* kept */ }
#C { shape:url( './a.svg' );color: #fff }
#D { shape: url(./a.svg) }
#E { shape: url("./none.svg"); }
#F { shape: url("database"); }
#G { shape: url("./text.svg"); }
`;
    const fs = project({ "/t/a.svg": BLUE, "/t/text.svg": "text" });
    const uri = `url("${uriOf(BLUE)}")`;
    expect(await inlineShapeFiles(source, "/t/main.krs.style", fs)).toBe(
      source
        .replace('url("./a.svg")', uri)
        .replace("url( './a.svg' )", uri)
        .replace("url(./a.svg)", uri),
    );
  });
});
