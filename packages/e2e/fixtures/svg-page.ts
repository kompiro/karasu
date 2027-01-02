import type { Locator, Page } from "@playwright/test";

const ADDRESS = "http://svg-page.test/file.svg";

/** Open `svg` as a document of its own, at an origin that is not the app's. */
export async function openAsPage(page: Page, svg: string): Promise<void> {
  await page.route(ADDRESS, (route) => route.fulfill({ contentType: "image/svg+xml", body: svg }));
  await page.goto(ADDRESS);
}

/** The picture a `<use>` on a card shows, as the data URI of its definition; "" when there is none. */
export async function shownPicture(use: Locator): Promise<string> {
  if ((await use.count()) === 0) return "";
  return use.evaluate((element) => {
    const id = element.getAttribute("href")?.slice(1) ?? "";
    return element.ownerDocument.getElementById(id)?.getAttribute("href") ?? "";
  });
}
