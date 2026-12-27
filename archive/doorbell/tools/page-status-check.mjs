// Records how the live page's status text changes over time, so it can be compared with the room's events.
// usage: page-status-check.mjs <port> <seconds>   (start the daemon first; set LD_LIBRARY_PATH for headless Chromium if needed)
import { createRequire } from "node:module";
const require = createRequire(new URL("../vendor/walzer/", import.meta.url));
const { chromium } = require("playwright");
const [port = "8788", secs = "60"] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${port}/`);
await page.click("#start");
const t0 = Date.now();
let last = null;
while (Date.now() - t0 < Number(secs) * 1000) {
  const text = await page.evaluate(() => document.getElementById("state").textContent);
  if (text !== last) { console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${text}`); last = text; }
  await page.waitForTimeout(250);
}
await browser.close();
