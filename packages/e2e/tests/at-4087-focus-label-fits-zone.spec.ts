import { expect, test } from "../fixtures/opfs.js";
import { bootProjectApp } from "../fixtures/boot.js";

/**
 * AT-4087: every line of a label on the focus canvas stays inside the label
 * zone, in Japanese as in English.
 *
 * The lines are wrapped by an estimate of the text's width. The estimate ran
 * short of the drawn text, so a full line reached under the neighbour's card.
 * This measures what the browser draws, not the estimate: a test that measured
 * with the estimate would agree with it whatever it got wrong.
 */

const JA =
  "import とノード行のパース、ノードパスの参照、リンク URL の安全性、リファレンスカタログ、ノード詳細のフィールド";
const EN =
  "authorizes every request via @/permissions (canViewWebsiteSection, canViewReport) and parseRequest/checkAuth before it reaches the handler";

const MODEL = `system Shop {
  service App
  service Language
  service Auth
  App -> Language "${JA}"
  App -> Auth "${EN}"
}
`;

/** `LABEL_WIDTH` in `focus-canvas/label.ts`. */
const LABEL_WIDTH = 300;

test("AT-4087 a long label on the focus canvas stays inside the label zone", async ({
  page,
  opfs,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await bootProjectApp(page, opfs, MODEL);
  await page.locator('.preview-container svg [data-node-id="App"]').first().hover();
  await page.locator(".node-focus-pill").click();
  await expect(page.locator(".focus-canvas .focus-canvas__label")).toHaveCount(2);

  const drawn = await page.locator(".focus-canvas").evaluate((canvas) => {
    const rect = (el: Element) => el.getBoundingClientRect();
    const cards = [...canvas.querySelectorAll(".focus-canvas__card")].map(rect);
    const lines = [...canvas.querySelectorAll(".focus-canvas__label tspan")].map((t) => {
      const r = rect(t);
      return {
        text: t.textContent ?? "",
        width: (t as SVGTextContentElement).getComputedTextLength(),
        under: cards.some(
          (c) => r.left < c.right && c.left < r.right && r.top < c.bottom && c.top < r.bottom,
        ),
      };
    });
    return { cards: cards.length, lines };
  });

  // App and its two neighbours: the overlap check below has cards to miss.
  expect(drawn.cards).toBe(3);

  // Both labels were wrapped, and every character of them is drawn.
  expect(drawn.lines.length).toBeGreaterThan(4);
  const squeeze = (s: string) => s.replace(/\s+/g, "");
  expect(squeeze(drawn.lines.map((l) => l.text).join(""))).toBe(squeeze(JA + EN));
  for (const line of drawn.lines) {
    expect(line.width, line.text).toBeLessThanOrEqual(LABEL_WIDTH);
    expect(line.under, line.text).toBe(false);
  }
});
