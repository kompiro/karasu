import { describe, it, expect } from "vitest";
import { wrapLabel } from "./label.js";

describe("wrapLabel", () => {
  it("wraps between words within the width", () => {
    const lines = wrapLabel(
      "authorizes every request via @/permissions (canViewWebsiteSection, canViewReport) and parseRequest/checkAuth",
    );
    // 41 Latin characters fill the line (below).
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(41);
  });

  it("cuts a token wider than the line by code point", () => {
    const lines = wrapLabel(
      "リクエストごとに権限を確認し認証トークンを検証してから処理を委譲する".repeat(2),
      120,
    );
    // Ten 12 px CJK characters fill 120 px.
    expect(lines.map((l) => Array.from(l).length)).toEqual([10, 10, 10, 10, 10, 10, 8]);
    expect(lines.join("")).toBe(
      "リクエストごとに権限を確認し認証トークンを検証してから処理を委譲する".repeat(2),
    );
  });

  // The drawn width, not the estimate, is what has to fit (#4087): a 12 px CJK
  // character is drawn 12 px wide, so 25 of them fill the 300 px line. The
  // e2e AT-4087 measures the drawn lines in the browser.
  it("fits 25 CJK characters on a line, as many as a 12 px font draws in 300 px", () => {
    const lines = wrapLabel("あ".repeat(60));
    expect(lines.map((l) => Array.from(l).length)).toEqual([25, 25, 10]);
  });

  it("gives a Latin character 0.6 em, so 41 of them fill the line", () => {
    const lines = wrapLabel("a".repeat(100));
    expect(lines.map((l) => l.length)).toEqual([41, 41, 18]);
  });

  it("gives an emoji 1.25 em, so 20 of them fill the line", () => {
    const lines = wrapLabel("🔒".repeat(30));
    expect(lines.map((l) => Array.from(l).length)).toEqual([20, 10]);
  });

  it("gives a symbol in the BMP 1.25 em too", () => {
    const lines = wrapLabel("✅".repeat(30));
    expect(lines.map((l) => Array.from(l).length)).toEqual([20, 10]);
  });

  it("does not cut an emoji from its skin tone or a joined sequence apart", () => {
    const toned = wrapLabel(`a${"👍🏽".repeat(12)}`);
    expect(toned.length).toBeGreaterThan(1);
    for (const line of toned) expect(line.startsWith("🏽")).toBe(false);
    const family = wrapLabel("👨‍👩‍👧".repeat(8));
    expect(family.length).toBeGreaterThan(1);
    for (const line of family) {
      expect(line.startsWith("\u200D")).toBe(false);
      expect(line.endsWith("\u200D")).toBe(false);
    }
    expect(family.join("")).toBe("👨‍👩‍👧".repeat(8));
  });

  it("returns nothing for an empty label", () => {
    expect(wrapLabel("")).toEqual([]);
  });
});
