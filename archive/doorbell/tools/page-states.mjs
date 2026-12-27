#!/usr/bin/env node
// Screenshots the live page in each state at the size it has in the composed video (640x720), driven by reduced
// stand-in events through a real daemon with short bars. Writes DIR/page-<state>.png and checks the room's data attributes.
//   node tools/page-states.mjs DIR       (headless Chromium as in the README; no audio is judged here)
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDaemon } from "../src/daemon.js";

const require = createRequire(new URL("../vendor/walzer/", import.meta.url));
const { chromium } = require("playwright");
const dir = process.argv[2];
if (!dir) { console.error("usage: page-states.mjs DIR"); process.exit(2); }
mkdirSync(dir, { recursive: true });

const d = await createDaemon({ room: "states", port: 0, doorPort: 0, home: mkdtempSync(join(tmpdir(), "sn-states-")), barMs: 2000, wav: false, notifier: null, log: () => {} });
const net = (disposition, rule, program) => d.ingest({ time: Date.now(), kind: "net", disposition, rule, program });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--disable-gpu"] });
const page = await browser.newPage({ viewport: { width: 640, height: 720 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:${d.port}/`);
await page.screenshot({ path: join(dir, "page-0-before-click.png") });
await page.click("#start");
const attr = (a) => page.evaluate((n) => document.getElementById("room").dataset[n], a);
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 30000, polling: 100 });
const shot = async (name) => { await page.waitForTimeout(600); await page.screenshot({ path: join(dir, `page-${name}.png`) }); console.log("shot", name, await page.evaluate(() => document.getElementById("state").textContent)); };

await until(() => document.getElementById("state").textContent.startsWith("All is well"));
await page.waitForTimeout(3000);
await shot("1-sealed");
net("denied", "other", "python3");
await until(() => document.getElementById("room").dataset.wall !== "");
await shot("2-knock-python3");
await until(() => document.getElementById("room").dataset.wall === "");
net("denied", "other", "curl");
await until(() => document.getElementById("room").dataset.wall !== "");
await shot("3-knock-curl");
d.ingest({ time: Date.now(), kind: "door", state: "open" });
await until(() => document.getElementById("room").dataset.door === "open");
await shot("4-door-open");
net("allowed", "door", "python3");
await until(() => document.getElementById("events").textContent.includes("One note crossed."));
await shot("5-note-crossed");
d.ingest({ time: Date.now(), kind: "door", state: "closed" });
d.ingest({ control: "waiting" });
await until(() => document.getElementById("room").dataset.waiting === "1");
await shot("6-waiting");
d.ingest({ control: "release" });
await until(() => document.getElementById("room").dataset.waiting === "0");
d.ingest({ control: "end" });
await until(() => document.getElementById("room").dataset.over === "1");
await shot("7-end");

const checks = {
  startHidden: await page.evaluate(() => document.getElementById("start").hidden),
  events: await page.evaluate(() => [...document.querySelectorAll("#events li")].map((l) => l.textContent)),
  counts: await page.evaluate(() => document.getElementById("counts").textContent),
  errors,
};
console.log(JSON.stringify(checks, null, 1));
await browser.close();
await d.close();
process.exit(errors.length || !checks.startHidden ? 1 : 0);
