// usage: back-4285.mts <url> <label> : ways to go back, each on a fresh page, in a headed browser
import { chromium } from "@playwright/test";
const [url, label] = process.argv.slice(2);
const b = await chromium.launch({ headless: false, channel: "chromium" });
await Promise.all((["mouse", "alt-left", "history"] as const).map(async (way) => {
  const p = await (await b.newContext({ viewport: { width: 1280, height: 860 } })).newPage();
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(e.message.slice(0, 120)));
  // The host is a single-page app: the chat was opened from another of its pages.
  await p.goto(url + "?home=1");
  await p.goto(url);
  const find = async () => { for (const f of p.frames()) if (await f.locator("svg [data-node-id]").count().catch(() => 0)) return f; };
  let f; for (let i = 0; i < 60 && !(f = await find()); i++) await p.waitForTimeout(200);
  if (!f) { console.log(label, way, "no diagram", errs); return; }
  const cdp = await p.context().newCDPSession(p);
  const crumbs = async () => { const g = await find(); return g ? (await g.evaluate(() => document.querySelectorAll("svg [data-node-id]").length)) + " nodes" : "BLANK"; };
  const seen = [await crumbs()];
  for (const id of ["Nest", "SubmissionManagement"]) { await f.locator(`svg [data-node-id="${id}"]`).first().click(); await p.waitForTimeout(500); seen.push(await crumbs()); }
  for (let i = 0; i < 4; i++) {
    if (way === "mouse") { const box = (await p.locator("iframe").boundingBox())!; for (const [type, buttons] of [["mousePressed", 8], ["mouseReleased", 0]] as const) await cdp.send("Input.dispatchMouseEvent", { type, x: box.x + 300, y: box.y + 350, button: "back", buttons, clickCount: 1 }); }
    if (way === "alt-left") await p.keyboard.press("Alt+ArrowLeft");
    if (way === "history") await p.evaluate(() => history.back()).catch(() => {});
    await p.waitForTimeout(700);
    if (i === 0) await p.screenshot({ path: `/tmp/v3-${label}-${way}.png` }); seen.push("back>" + (await crumbs()) + (p.url().includes("home") ? " (left the page)" : ""));
  }
  console.log(label, way, seen.join(" | "), errs.join(";"));
}));
await b.close();
