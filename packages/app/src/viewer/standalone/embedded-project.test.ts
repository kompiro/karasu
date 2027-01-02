// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  embedProject,
  PROJECT_SLOT,
  RAW_CHARACTERS,
  readEmbeddedProject,
} from "./embedded-project.js";

const PAGE = `<!doctype html><html><body><div id="root"></div>${PROJECT_SLOT}<script>run()</script></body></html>`;

const open = (html: string) => new DOMParser().parseFromString(html, "text/html");

describe("the project inside the one-file page (#4569)", () => {
  // The text is from a repository nobody vouches for (TPL-168).
  it("gives every text back as it was, and lets none of it become markup", () => {
    const files = {
      "index.krs": 'system S { description "</script><script>alert(1)</script>" }',
      "notes/$&-$1.md": "<!-- $& $` $' --> <!--<script> &lt; \\u0041",
      "odd.md": "a\u0000b\u0007c\u200bd\u202ee\u2028f\ufffdg\ufeffh\u0085i\r\nj\tk\ud800",
    };
    const html = embedProject(PAGE, { name: "</title>", files });
    expect(html.match(RAW_CHARACTERS)).toBeNull();
    const page = open(html);
    expect(page.querySelectorAll("script")).toHaveLength(2);
    expect(readEmbeddedProject(page)).toEqual({ name: "</title>", files });
  });

  it("finds no project in the page as it was built", () => {
    expect(readEmbeddedProject(open(PAGE))).toBeNull();
  });

  it("refuses a page without a single place for the project", () => {
    expect(() => embedProject("<p></p>", { name: "a", files: {} })).toThrow(/single place/);
    expect(() => embedProject(PAGE + PROJECT_SLOT, { name: "a", files: {} })).toThrow(
      /single place/,
    );
  });
});
