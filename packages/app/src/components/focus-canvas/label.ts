/**
 * Measuring and wrapping the focus canvas's edge labels (#3031).
 *
 * Widths are estimated, not read from the browser, so the same label wraps the
 * same way in every runtime. AT-4087 checks the estimate against what the
 * browser draws.
 */

import { estimateTextWidth } from "@karasu-tools/core";

/** Width the label text wraps at. */
const LABEL_WIDTH = 200;
/** How far a longer word widens that, before it is cut. */
const LABEL_WIDTH_MAX = 300;
export const LABEL_FONT = 12;
/**
 * A label code point's width: 0.6 em Latin, 1 em CJK, 1.25 em for an emoji or a
 * symbol (outside the BMP, or arrows to dingbats, U+2190–U+2BFF). An emoji of
 * several code points counts each, so it wraps early rather than late. Core's 0.48 /
 * 0.9 em ran short of the drawn text, so a full line reached under the next card
 * (#4087). These cover prose in Chromium's sans-serif. They are an estimate, not
 * a bound: a run of digits, of capitals or of dashes draws wider ({@link labelDrawnWidth}).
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

const ZWJ = "\u200D";
const MARK = /^\p{M}$/u;
/** A code point that attaches to the one before it: a mark, a joiner, a variation selector, a skin tone. */
function isClusterGlue(ch: string | undefined): boolean {
  if (ch === undefined) return false;
  const code = ch.codePointAt(0)!;
  return (
    ch === ZWJ ||
    code === 0xfe0e ||
    code === 0xfe0f ||
    (code >= 0x1f3fb && code <= 0x1f3ff) ||
    MARK.test(ch)
  );
}

/** The least room for labels beside a card, so a lane with a short one or none still runs level. */
const MIN_LABEL_ROOM = 40;

/** Characters drawn up to 1 em wide, and up to 0.84 em: `labelTextWidth` takes each as 0.6 em. */
const WIDEST = /[MWm%@—]/g;
const WIDE = /[A-LN-VX-Z0-9w&+=#<>~]/g;

/**
 * The most a line is drawn at, a label all in capitals or digits included.
 * Where a line wraps is {@link labelTextWidth}'s; what stands beside it keeps
 * clear of this.
 */
export const labelDrawnWidth = (line: string): number =>
  labelTextWidth(line) +
  (line.match(WIDEST)?.length ?? 0) * LABEL_FONT * 0.4 +
  (line.match(WIDE)?.length ?? 0) * LABEL_FONT * 0.24;

/** The width of the column these lines are written in: that of the widest. */
export const labelRoom = (lines: string[]): number =>
  Math.ceil(Math.max(MIN_LABEL_ROOM, ...lines.map(labelDrawnWidth)));

/** Whether `text` has a character, other than a symbol, that `estimateTextWidth` takes as a CJK one. */
const hasCjk = (text: string) =>
  Array.from(text).some((ch) => !isSymbol(ch.codePointAt(0)!) && estimateTextWidth(ch, 0, 1) > 0);

/**
 * The width `text` wraps at: {@link LABEL_WIDTH}, or that of its longest word up
 * to {@link LABEL_WIDTH_MAX}, so an identifier stays whole. A token with CJK in it
 * is not a word but a sentence without spaces, and can be cut anywhere.
 */
function wrapWidthOf(text: string): number {
  const words = text.split(/\s+/).filter((token) => !hasCjk(token));
  return Math.min(LABEL_WIDTH_MAX, Math.max(LABEL_WIDTH, ...words.map(labelTextWidth)));
}

/**
 * Greedy word wrap at {@link wrapWidthOf}. A token wider than the line (a
 * path, a sentence written without spaces) is cut by code point, never inside a
 * cluster: not before a mark, a variation selector or a skin tone, and not on
 * either side of a joiner. (Code points rather than `Intl.Segmenter`, as core's
 * `displayEdgeLabel` cuts: the same label breaks the same way in every runtime.)
 */
export function wrapLabel(text: string, width = wrapWidthOf(text)): string[] {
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
      let cut = n;
      while (cut > 1 && (isClusterGlue(rest[cut]) || rest[cut - 1] === ZWJ)) cut--;
      if (!isClusterGlue(rest[cut]) && rest[cut - 1] !== ZWJ) n = cut;
      lines.push(rest.slice(0, n).join(""));
      rest = rest.slice(n);
    }
    line = rest.join("");
  }
  if (line) lines.push(line);
  return lines;
}

/** Text as it is written in the markup of a drawing. */
export const escapeXml = (s: string): string =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
