/**
 * Measuring and wrapping the focus canvas's edge labels (#3031).
 *
 * Widths are estimated, not read from the browser, so the same label wraps the
 * same way in every runtime. AT-4087 checks the estimate against what the
 * browser draws.
 */

import { estimateTextWidth } from "@karasu-tools/core";

/** Width the label text wraps at. */
export const LABEL_WIDTH = 300;
export const LABEL_FONT = 12;
/**
 * A label character's width: 0.6 em Latin, 1 em CJK, 1.25 em for an emoji or a
 * symbol (outside the BMP, or arrows to dingbats, U+2190–U+2BFF). Core's 0.48 /
 * 0.9 em ran short of the drawn text, so a full line reached under the next card
 * (#4087). These cover prose in Chromium's sans-serif. They are an estimate, not
 * a bound: a long run of digits, of wide capitals (M, W) or of dashes draws wider.
 */
const LABEL_LATIN_WIDTH = LABEL_FONT * 0.6;
const LABEL_CJK_WIDTH = LABEL_FONT;
const LABEL_SYMBOL_WIDTH = LABEL_FONT * 1.25;

const isSymbol = (code: number) => code > 0xffff || (code >= 0x2190 && code <= 0x2bff);

/**
 * A symbol at its own width; the rest by `estimateTextWidth`, which takes a Latin
 * character as 0.8 × its `charWidth` and a CJK one as `cjkWidth`.
 */
export function labelTextWidth(text: string): number {
  let symbols = 0;
  let rest = "";
  for (const ch of text) {
    if (isSymbol(ch.codePointAt(0)!)) symbols++;
    else rest += ch;
  }
  return (
    symbols * LABEL_SYMBOL_WIDTH + estimateTextWidth(rest, LABEL_LATIN_WIDTH / 0.8, LABEL_CJK_WIDTH)
  );
}

/**
 * Greedy word wrap at {@link LABEL_WIDTH}. A token wider than the line (a
 * path, a sentence written without spaces) is cut by code point.
 */
export function wrapLabel(text: string, width = LABEL_WIDTH): string[] {
  const lines: string[] = [];
  let line = "";
  for (const token of text.split(/\s+/).filter(Boolean)) {
    const joined = line ? `${line} ${token}` : token;
    if (labelTextWidth(joined) <= width) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    let rest = Array.from(token);
    while (rest.length > 1 && labelTextWidth(rest.join("")) > width) {
      let n = rest.length - 1;
      while (n > 1 && labelTextWidth(rest.slice(0, n).join("")) > width) n--;
      lines.push(rest.slice(0, n).join(""));
      rest = rest.slice(n);
    }
    line = rest.join("");
  }
  if (line) lines.push(line);
  return lines;
}
