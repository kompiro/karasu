import { describe, expect, it } from "vitest";
import { StyleParser } from "../parser/style-parser.js";
import { shapeFilesOf } from "./shape-files.js";

const filesOf = (source: string, path: string) =>
  shapeFilesOf(StyleParser.parse(source, path).value, path);

describe("shapeFilesOf (#4501)", () => {
  it("resolves each file against the sheet that names it", () => {
    const sheet = `
      #A { shape: url("./icons/a.svg"); }
      #B, #C { shape: url("../b.svg"); }
      #D { shape: url("icons/a.svg"); color: #fff; }`;
    expect(filesOf(sheet, "styles/theme.krs.style")).toEqual(["styles/icons/a.svg", "b.svg"]);
    expect(filesOf(sheet, "/p/styles/theme.krs.style")).toEqual([
      "/p/styles/icons/a.svg",
      "/p/b.svg",
    ]);
  });

  it("keeps a path that leads above the root apart from the files below it", () => {
    expect(filesOf('#A { shape: url("../../a.svg"); }', "styles/theme.krs.style")).toEqual([
      "../a.svg",
    ]);
  });

  it("names no file for an icon, an address or another property", () => {
    const sheet = `
      #A { shape: url("database"); }
      #B { shape: url("https://example.com/b.svg"); }
      #C { shape: url("/c.svg"); }
      #D { shape: box; badge-icon: "d.svg"; }`;
    expect(filesOf(sheet, "theme.krs.style")).toEqual([]);
  });
});
