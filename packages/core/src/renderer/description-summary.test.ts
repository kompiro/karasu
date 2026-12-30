import { describe, it, expect } from "vitest";
import { summarizeDescription, stripMarkdown } from "./description-summary.js";

describe("stripMarkdown", () => {
  it("removes headings", () => {
    expect(stripMarkdown("# Title")).toBe("Title");
    expect(stripMarkdown("## Subtitle")).toBe("Subtitle");
  });

  it("removes bold and italic", () => {
    expect(stripMarkdown("**bold** and *italic*")).toBe("bold and italic");
    expect(stripMarkdown("__bold__ and _italic_")).toBe("bold and italic");
  });

  it("removes inline code", () => {
    expect(stripMarkdown("use `foo()` here")).toBe("use foo() here");
  });

  it("removes links keeping text", () => {
    expect(stripMarkdown("[text](https://example.com)")).toBe("text");
  });

  it("removes images keeping alt", () => {
    expect(stripMarkdown("![alt text](image.png)")).toBe("alt text");
  });

  it("removes list markers", () => {
    expect(stripMarkdown("- item one")).toBe("item one");
    expect(stripMarkdown("* item two")).toBe("item two");
    expect(stripMarkdown("1. numbered")).toBe("numbered");
  });

  it("removes strikethrough", () => {
    expect(stripMarkdown("~~deleted~~")).toBe("deleted");
  });
});

describe("summarizeDescription", () => {
  it("returns short text as-is", () => {
    expect(summarizeDescription("商品管理と注文処理")).toBe("商品管理と注文処理");
  });

  it("keeps a long first line whole, whatever its script (#3035)", () => {
    // The card cuts it to the lines it draws; a cap here would fire first.
    for (const long of ["あ".repeat(200), "🎉".repeat(200), "word ".repeat(60).trim()]) {
      expect(summarizeDescription(long)).toBe(long);
    }
  });

  it("extracts first line only", () => {
    const md = "First line.\nSecond line.\n\nSecond paragraph.";
    expect(summarizeDescription(md)).toBe("First line.");
  });

  it("strips Markdown from the summary", () => {
    const md = "**Bold** description with [link](https://example.com)";
    expect(summarizeDescription(md)).toBe("Bold description with link");
  });

  it("handles empty input", () => {
    expect(summarizeDescription("")).toBe("");
  });

  it("returns only the first line when multiple lines exist", () => {
    const md = "Line one\nLine two";
    expect(summarizeDescription(md)).toBe("Line one");
  });
});
