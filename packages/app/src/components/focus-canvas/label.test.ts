import { describe, it, expect } from "vitest";
import { labelTextWidth, wrapLabel } from "./label.js";

describe("wrapLabel", () => {
  it("wraps between words within the width", () => {
    const lines = wrapLabel(
      "authorizes every request via @/permissions (canViewWebsiteSection, canViewReport) and parseRequest/checkAuth",
    );
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(labelTextWidth(line)).toBeLessThanOrEqual(300);
  });

  it("cuts a token wider than the line by code point", () => {
    const lines = wrapLabel(
      "リクエストごとに権限を確認し認証トークンを検証してから処理を委譲する".repeat(2),
      120,
    );
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(labelTextWidth(line)).toBeLessThanOrEqual(120);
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

  it("returns nothing for an empty label", () => {
    expect(wrapLabel("")).toEqual([]);
  });
});
