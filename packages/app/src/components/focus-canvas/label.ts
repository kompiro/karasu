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
 * A label character's width: 0.6 em Latin, 1 em CJK, 1.25 em for a character
 * outside the BMP (an emoji). Core's 0.48 / 0.72 em ran short of the drawn text,
 * so a full line reached under the next card (#4087). These cover prose in
 * Chromium's sans-serif. They are an estimate, not a bound: a long run of
 * digits or of wide capitals (M, W) still draws wider.
 */
const LABEL_LATIN_WIDTH = LABEL_FONT * 0.6;
const LABEL_CJK_WIDTH = LABEL_FONT;
const LABEL_ASTRAL_EXTRA = LABEL_FONT * 0.25;

/**
 * `estimateTextWidth` takes a Latin character as 0.8 × its `charWidth`, and an
 * emoji as a CJK character (its first UTF-16 unit is above U+2E80).
 */
export function labelTextWidth(text: string): number {
  let astral = 0;
  for (const ch of text) if (ch.codePointAt(0)! > 0xffff) astral++;
  return (
    estimateTextWidth(text, LABEL_LATIN_WIDTH / 0.8, LABEL_CJK_WIDTH) + astral * LABEL_ASTRAL_EXTRA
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
