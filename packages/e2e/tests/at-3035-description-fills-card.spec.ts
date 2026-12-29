import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";

/**
 * AT-3035: a long description fills both lines of its card and stays inside
 * the width the card reserves for it, in Japanese as in English.
 *
 * The lines are wrapped by an estimate of the text's width, so this measures
 * what the browser draws (TPL-4087). Two lines hold about 44 Japanese
 * characters, so the old 50-character cap only ever showed in English; the
 * Japanese card is here for the width of its lines.
 */

const JA =
  "注文を受け付け、在庫を引き当て、決済と配送の手配までを一つの流れとして管理し、途中で失敗した注文は自動で取り消して顧客に知らせる";
const EN =
  "Takes orders, reserves stock, then arranges payment and delivery as one flow, and cancels an order that failed on the way before it tells the customer";

const MODEL = `system Shop {
  service Ja { description "${JA}" }
  service En { description "${EN}" }
}
`;

/** `DESC_MAX_CONTENT_WIDTH` in core's `rendering-constants.ts`. */
const RESERVED_WIDTH = 260;

test("AT-3035 a long description fills its card's lines and stays inside them", async ({
  page,
  opfs,
}) => {
  // Some fonts round glyphs to whole screen pixels, so the width depends on the
  // zoom the diagram is fitted at.
  await page.setViewportSize({ width: 1280, height: 800 });
  await bootProjectApp(page, opfs, MODEL);
  for (const [id, text] of [
    ["Ja", JA],
    ["En", EN],
  ]) {
    const card = page.locator(`.preview-container svg [data-node-id="${id}"]`).first();
    await expect(card).toBeVisible();
    const [, ...lines] = await card.locator(":scope > text").evaluateAll((texts) =>
      texts.map((t) => ({
        text: t.textContent ?? "",
        width: (t as SVGTextContentElement).getComputedTextLength(),
      })),
    );
    expect(lines, id).toHaveLength(2);
    const drawn = lines.map((l) => l.text).join("");
    expect(drawn.endsWith("…"), drawn).toBe(true);
    const squeeze = (s: string) => s.replace(/[\s…]/g, "");
    expect(squeeze(text).startsWith(squeeze(drawn)), drawn).toBe(true);
    for (const line of lines) {
      expect(line.width, line.text).toBeLessThanOrEqual(RESERVED_WIDTH);
      // With the 50-character cap the English second line stopped at about 40%.
      expect(line.width, line.text).toBeGreaterThan(RESERVED_WIDTH * 0.6);
    }
  }
});
