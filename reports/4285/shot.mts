import { chromium } from "@playwright/test";
const url = process.argv[2], out = process.argv[3];
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 860, height: 760 } });
const problems: string[] = [];
p.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(m.text().slice(0, 300)); });
p.on("pageerror", (e) => problems.push(`pageerror ${e.message}`));
const t0 = Date.now();
await p.goto(url);
const f = p.frameLocator("iframe");
await f.locator("svg [data-node-id]").first().waitFor({ timeout: 20000 });
console.log("first node ms", Date.now() - t0);
await p.waitForTimeout(800);
await p.screenshot({ path: `${out}-1-inline.png` });
const drill = f.locator('svg [data-node-id="Core"]').first();
if (await drill.count()) { await drill.click(); await p.waitForTimeout(800); await p.screenshot({ path: `${out}-2-drill.png` }); }
const fs = f.getByRole("button", { name: /Full screen/ });
if (await fs.count()) { await fs.click(); await p.waitForTimeout(800); await p.screenshot({ path: `${out}-3-full.png` }); }
console.log("problems", JSON.stringify(problems, null, 1));
await b.close();
