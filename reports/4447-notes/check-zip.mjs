import { chromium } from "@playwright/test";
const root = new URL("../../reports/4447-notes/", import.meta.url).pathname;
const b = await chromium.launch();
const a = await b.newPage({ viewport: { width: 1680, height: 900 }, colorScheme: "dark" });
a.setDefaultTimeout(6000);
a.on("pageerror", (e) => console.log("PAGEERROR", e.message));
try {
  await a.goto("http://localhost:4448/");
  await a.getByRole("dialog").waitFor();
  await a.keyboard.press("Escape");
  await a.locator('input[type=file][accept=".zip"]').first().setInputFiles(root + "../../packages/app/public/spike-4447.zip");
  const folder = a.locator(".file-tree-name", { hasText: /^notes$/ });
  await folder.waitFor({ timeout: 15000 });
  const file = a.locator(".file-tree-name", { hasText: /^Gallery\.md$/ });
  if (!(await file.count())) await folder.click();
  await file.click();
  await a.waitForSelector(".note-body h1");
  await a.locator(".preview-container svg").first().waitFor();
  await a.waitForTimeout(1200);
  await a.screenshot({ path: root + "shots/7-app-zip.png" });
  console.log("ok");
} catch (e) {
  console.log(e.message.split("\n")[0]);
  await a.screenshot({ path: root + "shots/x.png" });
}
await b.close();
