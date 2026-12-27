// Headless-browser smoke test of the live page: click, let it run against a replay, record what
// the page said and the level of the audio graph. usage: page-smoke.mjs <port> <seconds>
import { createRequire } from "node:module";
const require = createRequire(new URL("../vendor/walzer/", import.meta.url));
const { chromium } = require("playwright");
const [port = "8787", secs = "40"] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${port}/`);
await page.click("#start");
const seen = [];
const t0 = Date.now();
while (Date.now() - t0 < Number(secs) * 1000) {
  const s = await page.evaluate(() => {
    const p = window.__player;
    let rms = null;
    if (p) {
      const a = p.analyser(), buf = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(buf);
      rms = Math.sqrt(buf.reduce((x, v) => x + v * v, 0) / buf.length);
    }
    return { text: document.getElementById("state").textContent, rms, pos: p?.position?.() };
  });
  seen.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s.text} rms=${s.rms?.toFixed(4)}`);
  await page.waitForTimeout(1000);
}
console.log(seen.join("\n"));
console.log("errors:", JSON.stringify(errors));
await browser.close();
