import { describe, it, expect } from "vitest";
import { labelRoom, wrapLabel } from "./label.js";

describe("wrapLabel", () => {
  it("wraps between words within the width", () => {
    const lines = wrapLabel(
      "authorizes every request via @/permissions (canViewWebsiteSection, canViewReport) and parseRequest/checkAuth",
    );
    // 27 Latin characters, 7.2 px each, fill the 200 px line.
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(27);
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
  // character is drawn 12 px wide, so 16 of them fill the 200 px line. The
  // e2e AT-4087 measures the drawn lines in the browser.
  it("fits 16 CJK characters on a line, as many as a 12 px font draws in 200 px", () => {
    const lines = wrapLabel("あ".repeat(60));
    expect(lines.map((l) => Array.from(l).length)).toEqual([16, 16, 16, 12]);
  });

  it("widens the line for a word longer than 200 px, so an identifier stays whole", () => {
    // 28 characters: 201.6 px.
    const word = "canViewAuthenticatedWebsites";
    expect(wrapLabel(`checks ${word} first`)).toEqual(["checks", word, "first"]);
    // Other words fill the wider line too.
    expect(wrapLabel(`${"a".repeat(35)} bbb ${"c".repeat(30)}`)).toEqual([
      "a".repeat(35),
      `bbb ${"c".repeat(30)}`,
    ]);
  });

  it("does not widen it for a sentence without spaces that has CJK in it", () => {
    const lines = wrapLabel(`API${"あ".repeat(30)}`);
    for (const line of lines) expect(Array.from(line).length).toBeLessThanOrEqual(17);
    expect(lines.length).toBeGreaterThan(1);
  });

  it("cuts a word wider than 300 px, 41 Latin characters at 0.6 em each", () => {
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

describe("labelRoom", () => {
  // As Chromium's sans-serif draws them at 12 px: a W 11.87 px, a digit 7.64 px, these capitals 157 px.
  it("covers what capitals and digits are drawn at", () => {
    expect(labelRoom(["W".repeat(20)])).toBeGreaterThanOrEqual(20 * 11.87);
    expect(labelRoom(["1".repeat(20)])).toBeGreaterThanOrEqual(20 * 7.64);
    expect(labelRoom(["CUSTOMER MASTER SYNC"])).toBeGreaterThanOrEqual(158);
    // Other alphabets and symbols, 1 em or close to it.
    expect(labelRoom(["СИНХРОНИЗАЦИЯ ЗАКАЗОВ"])).toBeGreaterThanOrEqual(190);
    expect(labelRoom(["…".repeat(10)])).toBeGreaterThanOrEqual(120);
  });

  it("is the widest line's, and 40 px at the least", () => {
    expect(labelRoom(["a".repeat(10), "a".repeat(20)])).toBe(144);
    expect(labelRoom(["go"])).toBe(40);
    expect(labelRoom([])).toBe(40);
  });
});
