// Drives the room's chat screen in one headless Chromium session that stays open between messages.
//   node tools/room-chat.cjs [--port 18899]       starts it (needs CHROME and NODE_PATH=playwright-core)
//   curl -s -X POST localhost:18899/ask -d '{"prompt":"...","out":"chat-1.txt","shot":"a.png"}'
//   curl -s -X POST localhost:18899/shot -d '{"shot":"b.png"}'        curl -s -X POST localhost:18899/quit
// A reply is done when the page text has not changed for 25 s. The transcript goes to "out".
const { chromium } = require("playwright-core");
const fs = require("fs");
const http = require("http");
const pi = process.argv.indexOf("--port");
const port = pi >= 0 ? Number(process.argv[pi + 1]) : 18899;
const standIn = process.env.CHAT_URL; // a stand-in page for rehearsals: no room token, no setup clicks
const tok = standIn ? "" : fs.readFileSync("/dev/shm/silent-night-room/token", "utf8").trim();
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--disable-gpu"] });
  // With RECORD_DIR set, the chat screen is recorded for tools/compose-video.mjs (DIR/chat.webm and DIR/chat-start.txt).
  const rec = process.env.RECORD_DIR;
  const ctx = await b.newContext({ viewport: { width: 1280, height: rec ? 720 : 900 }, ...(rec ? { recordVideo: { dir: rec + "/video-tmp", size: { width: 1280, height: 720 } } } : {}) });
  const p = await ctx.newPage();
  if (rec) fs.writeFileSync(rec + "/chat-start.txt", String(Date.now()));
  if (standIn) await p.goto(standIn);
  else {
    await p.goto("http://127.0.0.1:18790/#token=" + tok);
    await p.waitForTimeout(4000);
    await p.locator('a[aria-label="New session"]').click();
    await p.waitForTimeout(2000);
    await p.locator('[aria-label="Incognito"]').first().click();
    await p.waitForTimeout(1000);
  }
  const ask = async ({ prompt, out, shot }) => {
    const before = await p.innerText("body");
    const ta = p.locator('textarea[aria-label="Chat composer"]').last();
    await ta.fill(prompt, { force: true });
    const sent = Date.now();
    await ta.press("Enter");
    let last = before, still = 0, changed = false;
    while (still < 25 && Date.now() - sent < 600000) {
      await p.waitForTimeout(1000);
      const now = await p.innerText("body");
      if (now !== last) { last = now; still = 0; changed = true; } else still += 1;
    }
    if (out) fs.writeFileSync(out, last);
    if (shot) await p.screenshot({ path: shot, fullPage: false });
    return { sent: new Date(sent).toISOString(), done: new Date().toISOString(), changed };
  };
  http.createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const a = body ? JSON.parse(body) : {};
    try {
      if (req.url === "/ask") return res.end(JSON.stringify(await ask(a)));
      if (req.url === "/shot") { await p.screenshot({ path: a.shot }); return res.end("{}"); }
      if (req.url === "/quit") {
        res.end("{}");
        if (rec) { const v = p.video(); await p.close(); await ctx.close(); await v.saveAs(rec + "/chat.webm"); }
        await b.close(); process.exit(0);
      }
      res.writeHead(404).end();
    } catch (e) { res.writeHead(500).end(JSON.stringify({ error: e.message.slice(0, 200) })); }
  }).listen(port, "127.0.0.1", () => console.log("ready"));
})().catch((e) => { console.error("ERR", e.message.slice(0, 200)); process.exit(1); });
