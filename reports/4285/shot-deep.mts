// usage: shot-deep.mts <url> <out prefix> <ServiceId> <DomainId>
import { chromium } from "@playwright/test";
const [url, out, service, domain] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
const problems: string[] = [];
p.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(m.text().slice(0, 200)); });
p.on("pageerror", (e) => problems.push(`pageerror ${e.message}`));
const t0 = Date.now();
await p.goto(url);
const f = p.frameLocator("iframe");
await f.locator("svg [data-node-id]").first().waitFor({ timeout: 40000 });
console.log("first node ms", Date.now() - t0);
await f.getByRole("button", { name: /Save .krs/ }).click();
await p.waitForFunction(() => document.body.dataset.saved, undefined, { timeout: 5000 });
console.log("saved chars", await p.evaluate(() => document.body.dataset.saved));
await f.getByRole("button", { name: /Full screen/ }).click();
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}-1-system.png` });
let i = 2;
for (const id of [service, domain]) {
  await f.locator(`svg [data-node-id="${id}"]`).first().click();
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}-${i++}-${id}.png` });
}
console.log("problems", JSON.stringify(problems));
await b.close();
