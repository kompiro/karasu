import { expect, test } from "../fixtures/opfs.js";
import { bootMemoryApp } from "../fixtures/boot.js";
import { drillInto } from "../fixtures/drill.js";

/**
 * AT-1911: a ghost's line, or the title of a frame of ghosts, names the service
 * where two domains have one label (#3490), and may be longer than the cards.
 *
 * The layout reserves an estimated width, and the unit tests hold fixed numbers.
 * Only a browser tells whether the text it draws fits (TPL-4087).
 */

const LABELS = {
  English: {
    web: "Customer facing web storefront and mobile",
    back: "Back office operations and support service",
    lone: "Partner and wholesale portal for resellers",
    account: "Account and membership management",
  },
  Japanese: {
    web: "お客様向けのウェブストアとモバイルアプリ",
    back: "バックオフィスの業務とサポートのサービス",
    lone: "取引先と卸売のお客様に向けたポータルサイト",
    account: "アカウントと会員情報とお知らせ設定の管理",
  },
};

/** `Web` and `Back` own two ghosts each, so a frame; `Lone` and `Solo` one, so a line. */
const krs = ({ web, back, lone, account }: (typeof LABELS)["English"]) => `system Shop {
  service Sales {
    domain Ordering {
      entity Order {
        Order -> Shop.Web.Account.User
        Order -> Shop.Web.Account.Address
        Order -> Shop.Back.Account.User
        Order -> Shop.Back.Account.Address
        Order -> Shop.Lone.Account.User
        Order -> Shop.Solo.Account.User
      }
    }
  }
  service Web { label "${web}" domain Account { label "${account}" entity User {} entity Address {} } }
  service Back { label "${back}" domain Account { label "${account}" entity User {} entity Address {} } }
  service Lone { label "${lone}" domain Account { label "${account}" entity User {} } }
  service Solo { label "${lone} 2" domain Account { label "${account}" entity User {} } }
}
`;

test.describe("AT-1911 ghost label widths", () => {
  for (const [language, labels] of Object.entries(LABELS)) {
    test(`the lines and the frame titles that name a service fit, as drawn (${language})`, async ({
      page,
      opfs,
    }) => {
      await bootMemoryApp(page, opfs, krs(labels));
      await drillInto(page, ["Sales", "Ordering"], { firstMatch: true });
      await page.getByRole("button", { name: "Toggle entity view" }).click();
      const pane = page.locator(".preview-pane--entity");
      const title = (service: string) =>
        pane.locator("svg text").getByText(`${service} › ${labels.account}`, { exact: true });
      const line = (service: string) =>
        pane.locator("svg text").getByText(`(${service} › ${labels.account})`, { exact: true });

      for (const service of [labels.web, labels.back]) {
        await expect(title(service)).toHaveCount(1);
        // How far the title ends inside the smallest box it starts in, its frame.
        const room = await title(service).evaluate((text) => {
          const t = text.getBoundingClientRect();
          const frames = [...text.closest("svg")!.querySelectorAll("rect")]
            .map((r) => r.getBoundingClientRect())
            .filter(
              (r) => r.left <= t.left && t.left < r.right && r.top <= t.top && t.bottom <= r.bottom,
            )
            .sort((a, b) => a.width * a.height - b.width * b.height);
          return frames[0].right - t.right;
        });
        expect(room, service).toBeGreaterThan(0);
      }

      const boxes = [];
      for (const service of [labels.lone, `${labels.lone} 2`]) {
        await expect(line(service)).toHaveCount(1);
        boxes.push(await line(service).evaluate((t) => t.getBoundingClientRect().toJSON()));
      }
      const [a, b] = boxes;
      const apart = a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top;
      expect(apart, JSON.stringify(boxes)).toBe(true);
    });
  }
});
