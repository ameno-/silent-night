#!/usr/bin/env node
// Records one session so its video can be built later: the live page and the chat screen as video, and the
// tuples with wall-clock times. Run it beside the daemon. Nothing but tuples, times and page status text is written.
//   node tools/record-session.mjs --out DIR [--port 8788] [--chat-url URL] [--seconds N]
// --chat-url   a chat screen to record passively (a stand-in in tests). Without it, the chat video is expected in
//              DIR/chat.webm with DIR/chat-start.txt (tools/room-chat.cjs writes both when RECORD_DIR=DIR).
// Stops after --seconds, six seconds after the "end" tuple, or on Ctrl-C.
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync, appendFileSync, renameSync } from "node:fs";
import { join } from "node:path";

const require = createRequire(new URL("../vendor/walzer/", import.meta.url));
const { chromium } = require("playwright");
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const out = opt("out");
if (!out) { console.error("usage: record-session.mjs --out DIR [--port 8788] [--chat-url URL] [--seconds N]"); process.exit(2); }
const port = opt("port", "8788"), chatUrl = opt("chat-url"), maxMs = opt("seconds") ? Number(opt("seconds")) * 1000 : Infinity;
mkdirSync(out, { recursive: true });
const framesFile = join(out, "frames.jsonl");
writeFileSync(framesFile, "");

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--disable-gpu"] });
const size = { width: 640, height: 720 }; // the right-hand column of the 1920x1080 film
const tmp = join(out, "video-tmp");
const pageCtx = await browser.newContext({ viewport: size, recordVideo: { dir: tmp, size } });
const page = await pageCtx.newPage();
const pageStart = Date.now();
await page.goto(`http://127.0.0.1:${port}/`);
await page.click("#start");

let chat = null, chatStart = null;
if (chatUrl) {
  const csize = { width: 1280, height: 720 };
  const ctx = await browser.newContext({ viewport: csize, recordVideo: { dir: tmp, size: csize } });
  chat = await ctx.newPage();
  chatStart = Date.now();
  await chat.goto(chatUrl);
}

// The recorder listens to the same event stream as the page and stamps each bar's frame with the wall clock.
let barMs = 3000, ended = false, endAt = Infinity;
const stop = new AbortController();
(async () => {
  const res = await fetch(`http://127.0.0.1:${port}/events`, { signal: stop.signal });
  let buf = "";
  for await (const chunk of res.body) {
    buf += Buffer.from(chunk).toString();
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const wall = Date.now();
      const data = /^data: (.*)$/m.exec(block)?.[1];
      if (!data) continue;
      if (/^event: hello/.test(block)) { barMs = JSON.parse(data).barMs; continue; }
      const f = JSON.parse(data);
      appendFileSync(framesFile, JSON.stringify({ wall, bar: f.bar, tuples: f.tuples }) + "\n");
      if (!ended && f.tuples.some((t) => t[1] === "end")) { ended = true; endAt = Date.now() + 2 * barMs + 2000; }
    }
  }
})().catch(() => {});

let quit = false;
process.on("SIGINT", () => (quit = true));
const t0 = Date.now();
while (!quit && Date.now() - t0 < maxMs && Date.now() < endAt) await new Promise((r) => setTimeout(r, 250));

const status = await page.evaluate(() => globalThis.__status);
stop.abort();
await page.close();
await pageCtx.close();
await page.video().saveAs(join(out, "page.webm"));
if (chat) { const v = chat.video(); await chat.close(); await chat.context().close(); await v.saveAs(join(out, "chat.webm")); writeFileSync(join(out, "chat-start.txt"), String(chatStart)); }
await browser.close();
writeFileSync(join(out, "session.json"), JSON.stringify({ barMs, pageStart, pageSize: size, status }, null, 1) + "\n");
console.log(`recorded: ${out} (status changes seen by the page: ${status.length})`);
