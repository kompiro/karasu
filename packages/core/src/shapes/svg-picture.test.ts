import { describe, expect, it } from "vitest";
import { MAX_PICTURE_BYTES, pictureOfDataUri, pictureOfSvg } from "./svg-picture.js";

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const ICON = `<svg ${NS} viewBox="0 0 24 24"><path d="M0 0h24v24z" fill="#00f"/></svg>`;
const drawn = (svg: string) => ({ dataUri: `data:image/svg+xml,${encodeURIComponent(svg)}` });

describe("pictureOfSvg", () => {
  it.each([
    ["a plain svg", ICON],
    [
      "a BOM, a declaration, a comment and a doctype",
      `\uFEFF<?xml version="1.0"?>\n<!-- <x> -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://x/svg11.dtd" [ <!ENTITY a "]>"> ]>\n${ICON}`,
    ],
    [
      "single quotes and a late xmlns",
      `<svg width='1' data-a=">" xmlns = 'http://www.w3.org/2000/svg'/>`,
    ],
    ["a prefix", '<s:svg xmlns:s="http://www.w3.org/2000/svg"/>'],
    ["character references", '<svg xmlns="http&#x3A;//www.w3.org/2000/sv&#103;"/>'],
  ])("draws %s as it is", (_, svg) => {
    expect(pictureOfSvg(svg)).toEqual(drawn(svg));
  });

  it.each([
    ["text", "SECRET=1"],
    ["an empty file", ""],
    ["HTML with an svg in it", `<html><body>${ICON}</body></html>`],
    ["an svg without its namespace", "<svg><path/></svg>"],
    ["an svg of another namespace", '<svg xmlns="urn:x"/>'],
    ["a namespace bound to another prefix", '<svg xmlns:svg="http://www.w3.org/2000/svg"/>'],
    ["a longer element name", `<svgx ${NS}/>`],
    ["an attribute without a value", `<svg ${NS} viewBox=><g/></svg>`],
    ["an attribute without quotes", `<svg ${NS} width=24><g/></svg>`],
    ["a name alone", `<svg ${NS} hidden><g/></svg>`],
    ["two attributes without a space", `<svg ${NS}width="24"/>`],
    ["a namespace of no character", '<svg xmlns="http://www.w3.org/2000/sv&#x110000;"/>'],
    ["an unclosed comment", `<!-- ${ICON}`],
    ["an unclosed doctype", `<!DOCTYPE svg [ ${ICON}`],
    ["half of a surrogate pair", `<svg ${NS}>\uD800</svg>`],
  ])("refuses %s", (_, svg) => {
    expect(pictureOfSvg(svg)).toEqual({ problem: "not-svg" });
  });

  it("measures the limit in UTF-8 bytes", () => {
    const shell = `<svg ${NS}></svg>`;
    const fill = (c: string, bytes: number) =>
      shell.replace(
        "><",
        `>${c.repeat((bytes - shell.length) / new TextEncoder().encode(c).length)}<`,
      );
    expect(pictureOfSvg(fill("a", MAX_PICTURE_BYTES))).toHaveProperty("dataUri");
    expect(pictureOfSvg(fill("a", MAX_PICTURE_BYTES + 1))).toEqual({ problem: "too-large" });
    expect(pictureOfSvg(fill("鴉", MAX_PICTURE_BYTES + 3))).toEqual({ problem: "too-large" });
  });

  it("answers in linear time for a file made to slow the check down", () => {
    const slow = [
      "<!---->".repeat(9_000),
      `<svg ${'"'.repeat(60_000)}`,
      `<svg ${" a".repeat(30_000)}`,
      `<svg ${"a".repeat(60_000)}>`,
      `<svg a${" ".repeat(60_000)}>`,
      `<svg ${" a=".repeat(20_000)}>`,
      `<svg ${" a=''".repeat(12_000)}`,
      `<svg xmlns="${"&#1".repeat(20_000)}">`,
      `<!DOCTYPE svg [${"<!--".repeat(15_000)}`,
      `<!DOCTYPE svg [${"<!ENTITY a '' ".repeat(4_000)}]><svg xmlns="&b;">`,
      `<!DOCTYPE ${"[".repeat(60_000)}`,
      `<!DOCTYPE svg [${"<?".repeat(30_000)}`,
      `<!DOCTYPE svg "${"<!--".repeat(15_000)}"><svg xmlns="&b;">`,
    ];
    const start = performance.now();
    for (const svg of slow) expect(pictureOfSvg(svg)).toEqual({ problem: "not-svg" });
    // A few milliseconds. One that reads a name again from each character takes seconds.
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it("knows the namespace that a doctype names, and its comments", () => {
    const entity = '<!ENTITY ns_svg "http://www.w3.org/2000/svg">';
    const svg = `<!DOCTYPE svg [<!-- don't --> <!ENTITY c "<!-- x"> <?x don't?> <!-- <!ENTITY ns_svg "old"> --> ${entity}]><svg xmlns="&ns_svg;"><g/></svg>`;
    expect(pictureOfSvg(svg)).toEqual(drawn(svg));
    expect(pictureOfSvg(svg.replace("&ns_svg;", "&other;"))).toEqual({ problem: "not-svg" });
  });
});

describe("pictureOfDataUri", () => {
  const japanese = `<svg ${NS}><title>鴉</title></svg>`;
  const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

  it.each([
    ["percent-encoded", `data:image/svg+xml,${encodeURIComponent(japanese)}`],
    ["base64", `data:image/svg+xml;base64,${base64(japanese)}`],
    ["a charset and capitals", `DATA:Image/SVG+XML;charset=utf-8;BASE64,${base64(japanese)}`],
    ["written out", `data:image/svg+xml;utf8,${japanese}`],
  ])("encodes a %s one again", (_, uri) => {
    expect(pictureOfDataUri(uri)).toEqual(drawn(japanese));
  });

  it("keeps a percent sign that encodes nothing", () => {
    const svg = `<svg ${NS} width="100%"/>`;
    expect(pictureOfDataUri(`data:image/svg+xml,${svg}`)).toEqual(drawn(svg));
  });

  it.each([
    ["data:image/png;base64,AAAA", "other-data"],
    ["data:text/html,<svg/>", "other-data"],
    ["data:,x", "other-data"],
    ["data:image/svg+xml", "other-data"],
    ["data:image/svg+xml;base64,%%%", "not-svg"],
    ["data:image/svg+xml,%FF", "not-svg"],
    ["data:image/svg+xml,hello", "not-svg"],
    [`data:image/svg+xml,${"a".repeat(MAX_PICTURE_BYTES * 3 + 1)}`, "too-large"],
  ])("refuses %.40s", (uri, problem) => {
    expect(pictureOfDataUri(uri)).toEqual({ problem });
  });
});
