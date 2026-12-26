import { describe, it, expect } from "vitest";
import { el, escapeXml, levelLink, svgRoot, truncateToWidth, wrapToWidth } from "./svg-builder.js";

describe("truncateToWidth", () => {
  it("returns text unchanged when it fits", () => {
    expect(truncateToWidth("Hello", 100, 7.5)).toBe("Hello");
  });

  it("truncates ASCII text that exceeds maxWidth, reserving room for ellipsis", () => {
    // Latin counts 0.8×charWidth (#2366 C): textBudget = 50 - 7.5 = 42.5px;
    // 7 chars = 42px fit, 8th (H) → 48 > 42.5 → "ABCDEFG…"
    const result = truncateToWidth("ABCDEFGHIJ", 50, 7.5);
    expect(result).toBe("ABCDEFG…");
  });

  it("truncates CJK text reserving ellipsis width", () => {
    // textBudget = 122 - 7.5 = 114.5px; 10 katakana = 112.5px fit, 11th → 123.75 > 114.5
    // → "プラットフォームチー…" (10 chars)
    const result = truncateToWidth("プラットフォームチーム", 122, 7.5);
    expect(result).toBe("プラットフォームチー…");
  });

  it("returns empty string unchanged", () => {
    expect(truncateToWidth("", 100, 7.5)).toBe("");
  });

  it("allows short CJK text that fits within width", () => {
    // "テスト" = 3 katakana × 11.25px = 33.75px < 50px
    expect(truncateToWidth("テスト", 50, 7.5)).toBe("テスト");
  });
});

describe("wrapToWidth", () => {
  it("treats an overflowing space as the word boundary (no leading-space lines)", () => {
    // Latin 0.8x: each char 8px at charWidth 10. "hello" fills 40; the space
    // itself overflows and must be consumed by the break, not carried over
    // (review of #2399 — carrying it split the next word per-char).
    const lines = wrapToWidth("hello world foo", 40, 10, 4);
    expect(lines).toEqual(["hello", "world", "foo"]);
  });

  it("returns single line when text fits", () => {
    const lines = wrapToWidth("Hello", 100, 7.5, 3);
    expect(lines).toEqual(["Hello"]);
  });

  it("wraps long text into multiple lines", () => {
    // Each ASCII char = 7.5px, maxWidth = 30px → ~4 chars per line
    const lines = wrapToWidth("ABCDEFGH", 30, 7.5, 3);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => !l.includes("…") || l === lines[lines.length - 1])).toBe(true);
  });

  it("truncates with ellipsis on last allowed line", () => {
    // Force overflow beyond maxLines
    const lines = wrapToWidth("ABCDEFGHIJKLMNOPQRSTUVWXYZ", 30, 7.5, 2);
    expect(lines.length).toBe(2);
    expect(lines[1]).toContain("…");
  });

  it("handles empty string", () => {
    const lines = wrapToWidth("", 100, 7.5, 3);
    expect(lines).toEqual([""]);
  });

  it("wraps CJK text with 1.5x width", () => {
    // "あいうえおかきくけこ" = 10 hiragana × 11.25px = 112.5px; maxWidth=30 → wraps ~2 per line
    const lines = wrapToWidth("あいうえおかきくけこ", 30, 7.5, 4);
    expect(lines.length).toBeGreaterThan(1);
  });
});

describe("svgRoot", () => {
  it("declares the xlink prefix only when a level link is in the drawing (#4286)", () => {
    const linked = svgRoot(10, 20, levelLink("system-Shop", {}, el("rect", {})));
    expect(linked).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
    expect(svgRoot(10, 20, el("rect", {}))).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20" width="10" height="20"><rect/></svg>',
    );
  });

  it("does not take a label for a link", () => {
    const label = el("text", {}, escapeXml('a xlink:href="#x"'));
    expect(svgRoot(10, 20, label)).not.toContain("xmlns:xlink");
  });
});
