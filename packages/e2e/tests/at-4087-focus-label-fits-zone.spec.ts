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

/** What a label of ordinary words wraps at (`LABEL_WIDTH` in `focus-canvas/label.ts`): 16 characters of 12 px. */
const LABEL_WIDTH = 200;

// Drawn at its own size, and at 0.75, the smallest it opens at (#3181): some fonts
// round each glyph to whole pixels of the screen, so the text does not shrink by as much.
for (const [name, width, scale] of [
  ["its own size", 2400, 1],
  ["0.75", 1100, 0.75],
] as const) {
  for (const details of ["", ' { description "Why." }'])
    test(`AT-4087 a long label on the focus canvas stays inside the label zone, at ${name}${details && ", after an ⓘ"}`, async ({
      page,
      opfs,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await bootProjectApp(page, opfs, MODEL.replaceAll(/"$/gm, `"${details}`));
      // The ⓘ of a line with details takes room in front of its label (#3058).

      await page.locator('.preview-container svg [data-node-id="App"]').first().hover();
      await page.locator(".node-focus-pill").click();
      await expect(page.locator(".focus-canvas .focus-canvas__label")).toHaveCount(2);
      await expect(page.locator(".focus-canvas [data-focus-edge]")).toHaveCount(details ? 2 : 0);

      const drawn = await page.locator(".focus-canvas").evaluate((canvas) => {
        const rect = (el: Element) => el.getBoundingClientRect();
        const svg = canvas.querySelector(".focus-canvas__svg")!;
        const drawnAt = rect(svg).width / Number(svg.getAttribute("width"));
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
        return { scale: drawnAt, cards: cards.length, lines };
      });

      expect(drawn.scale).toBeCloseTo(scale, 2);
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
}

test("AT-4087 a short label in capitals or digits stays off the card beside it", async ({
  page,
  opfs,
}) => {
  // Drawn wider than the estimate that wraps them, in a column made for the widest of them.
  const labels = [
    "W".repeat(20),
    "CUSTOMER MASTER SYNC",
    "1234567890123456",
    "СИНХРОНИЗАЦИЯ ЗАКАЗОВ",
    "©®™©®™©®™",
  ];
  for (const label of labels) {
    await bootProjectApp(
      page,
      opfs,
      `system Shop {\n  service App\n  service Language\n  App -> Language "${label}"\n}\n`,
    );
    await page.locator('.preview-container svg [data-node-id="App"]').first().hover();
    await page.locator(".node-focus-pill").click();
    const line = page.locator(".focus-canvas .focus-canvas__label tspan");
    await expect(line).toHaveText(label);
    const gap = await page.locator(".focus-canvas__svg").evaluate((svg) => {
      const text = svg.querySelector("tspan")!.getBoundingClientRect();
      const card = svg.querySelector('[data-focus-node="Language"] rect')!.getBoundingClientRect();
      return card.left - text.right;
    });
    expect(gap, label).toBeGreaterThan(10);
  }
});
