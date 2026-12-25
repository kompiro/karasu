// usage: nav-4285.mts <url> <out prefix>
import { chromium } from "@playwright/test";
const [url, out] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 860 } });
p.on("console", (m) => {
  if (m.type() === "error") console.log("  console:", m.text().slice(0, 300));
});
p.on("pageerror", (e) => console.log("  pageerror:", e.message.slice(0, 300)));
await p.goto("about:blank");
await p.goto(url);
const inner = async () => {
  for (let i = 0; i < 100; i++) {
    for (const f of p.frames())
      if (
        await f
          .locator("svg [data-node-id]")
          .count()
          .catch(() => 0)
      )
        return f;
    await p.waitForTimeout(200);
  }
  throw new Error("no diagram");
};
let f = await inner();
console.log("frame url", f.url());
const state = async (label: string) => {
  let s = "GONE";
  try {
    s = await f.evaluate(() =>
      JSON.stringify({
        url: location.href.slice(0, 80),
        len: history.length,
        crumbs: document.body.innerText
          .split("\n")
          .slice(0, 25)
          .filter((x) => x.trim())
          .join("|")
          .slice(0, 160),
        nodes: document.querySelectorAll("svg [data-node-id]").length,
      }),
    );
  } catch (e) {
    s = "GONE " + String(e).slice(0, 80);
  }
  console.log(label, "|", p.url().slice(-30), "|", s);
};
const cdp = await p.context().newCDPSession(p);
await state("start");
const full = f.getByRole("button", { name: /Full screen/ });
if (await full.count()) await full.click();
for (const id of ["Nest", "SubmissionManagement", "SubmitByApi"]) {
  await f
    .locator(`svg [data-node-id="${id}"]`)
    .first()
    .click({ timeout: 5000 })
    .catch((e) => console.log("click failed", id, String(e).slice(0, 200)));
  await p.waitForTimeout(600);
  await state(id);
  await p.screenshot({ path: `${out}-${id}.png` });
}
for (let i = 1; i <= 5; i++) {
  for (const [type, buttons] of [
    ["mousePressed", 8],
    ["mouseReleased", 0],
  ] as const)
    await cdp.send("Input.dispatchMouseEvent", {
      type,
      x: 640,
      y: 400,
      button: "back",
      buttons,
      clickCount: 1,
    });
  await p.waitForTimeout(600);
  await state(`back ${i}`);
  await p.screenshot({ path: `${out}-back${i}.png` });
}
await b.close();
