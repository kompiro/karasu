import { contrastRatio } from "../fixtures/color.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-2802 AC-5: the reference window's Styles tab draws every built-in icon
 * beside its name.
 *
 * The component test fences which icon is on which row. What only a browser
 * shows is that the drawing is painted: its color resolves in each theme,
 * and the Styles tab fits the pop-out at the width the app opens it with.
 */

// `openReferenceWindow` opens a 560×800 popup.
test.use({ viewport: { width: 560, height: 800 } });

for (const colorScheme of ["dark", "light"] as const) {
  test.describe(`built-in icons in the reference (${colorScheme})`, () => {
    test.use({ colorScheme });

    test("every icon is painted, readable on the window, and fits its width", async ({
      page,
      opfs,
    }) => {
      await opfs.seed({ mode: "memory" });
      await opfs.gotoApp("/?reference&view=system");
      await page.getByRole("tab", { name: "Styles" }).click();
      const table = page.getByRole("heading", { name: "Built-in icons" }).locator("+ table");
      await expect(table.getByRole("row", { name: /url\("database"\)/ })).toBeVisible();
      // The checks below compare colors within the page, so they would pass
      // twice on one theme if the window ignored the scheme.
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);

      const { surface, ink, icons, overflow, usecaseFill } = await table.evaluate((el) => {
        // The panel scrolls, so it is what a too-wide table overflows: the
        // document itself never grows.
        const panel = el.closest(".reference-panel-content")!;
        const usecase = [...el.querySelectorAll("tbody tr")]
          .find((tr) => tr.querySelector("code")?.textContent === "usecase")!
          .querySelector("svg")!;
        const filledAt = (x: number, y: number) =>
          [...usecase.querySelectorAll("path")].some((p) => p.isPointInFill(new DOMPoint(x, y)));
        return {
          usecaseFill: { arm: filledAt(5, 8), bottom: filledAt(10, 17), middle: filledAt(10, 8) },
          surface: getComputedStyle(document.querySelector(".reference-window")!).backgroundColor,
          ink: getComputedStyle(el.querySelector(".reference-icon")!).color,
          overflow: panel.scrollWidth - panel.clientWidth,
          icons: [...el.querySelectorAll("tbody tr")].map((tr) => {
            const svg = tr.querySelector("svg");
            const box = svg?.getBoundingClientRect();
            return {
              name: tr.querySelector("code")?.textContent,
              size: [box?.width, box?.height],
              visible: svg?.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
              paints: [...(svg?.children ?? [])].flatMap((shape) => {
                const { fill, stroke } = getComputedStyle(shape);
                // Shapes with no `fill` are straight strokes: they have no inside
                // to paint, but still compute to the default black.
                const used = shape.hasAttribute("fill") ? [fill, stroke] : [stroke];
                return used.filter((c) => c !== "none");
              }),
            };
          }),
        };
      });

      expect(overflow).toBe(0);
      expect(contrastRatio(ink, surface)).toBeGreaterThanOrEqual(3);
      expect(icons.length).toBeGreaterThanOrEqual(30);
      for (const icon of icons) {
        expect(icon.size, icon.name!).toEqual([20, 20]);
        expect(icon.visible, icon.name!).toBe(true);
        expect(new Set(icon.paints), icon.name!).toEqual(new Set([ink]));
      }

      // `usecase` is a disc with a U cut out of it, so the window shows through
      // the letter (#4278).
      expect(usecaseFill).toEqual({ arm: false, bottom: false, middle: true });
    });
  });
}
