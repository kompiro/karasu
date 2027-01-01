import type { Page } from "@playwright/test";

const ADDRESS = "http://svg-page.test/file.svg";

/** Open `svg` as a document of its own, at an origin that is not the app's. */
export async function openAsPage(page: Page, svg: string): Promise<void> {
  await page.route(ADDRESS, (route) => route.fulfill({ contentType: "image/svg+xml", body: svg }));
  await page.goto(ADDRESS);
}
