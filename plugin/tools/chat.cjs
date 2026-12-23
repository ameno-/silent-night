// Drives an OpenClaw Control UI (127.0.0.1:18789 by default) in one headless Chromium that stays open.
//   CHROME=... NODE_PATH=<playwright-core dir parent> node plugin/tools/chat.cjs [--port 18899] [--record DIR] [--url URL] [--token-file PATH]
//   POST /ask {prompt,out,shot,quiet}  POST /shot {shot}  POST /new  POST /quit
// The token is read from ~/.openclaw/openclaw.json, or from --token-file (the sealed room's own token),
// inside this process and never printed.
const { chromium } = require("playwright-core");
const fs = require("fs"), http = require("http"), os = require("os");
const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const port = Number(arg("--port", 18899)), rec = arg("--record", null), base = arg("--url", "http://127.0.0.1:18789/");
const tokenFile = arg("--token-file", null), noToken = process.argv.includes("--no-token");
const metaPath = arg("--meta", null);
const meta = { recordingStartedAt: null, recordingSavedAt: null, events: [] };
const writeMeta = () => { if (metaPath) fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2)); };
const tok = noToken ? "" : tokenFile ? fs.readFileSync(tokenFile, "utf8").trim()
  : (() => { try { return JSON.parse(fs.readFileSync(os.homedir() + "/.openclaw/openclaw.json", "utf8")).gateway?.auth?.token ?? ""; } catch { return ""; } })();
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, ...(rec ? { recordVideo: { dir: rec + "/video-tmp", size: { width: 1280, height: 800 } } } : {}) });
  await ctx.addInitScript(() => {
    const install = () => {
      if (document.getElementById("amp-pointer")) return;
      const el = document.createElement("div");
      el.id = "amp-pointer";
      el.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;left:640px;top:400px;width:24px;height:24px;margin:-12px 0 0 -12px;border:2px solid #dc2626;border-radius:50%;background:rgba(220,38,38,.18);box-shadow:0 0 0 2px rgba(255,255,255,.9),0 2px 8px rgba(0,0,0,.35);opacity:.95;transition:width .08s,height .08s,background .08s;";
      document.documentElement.appendChild(el);
      const move = (e) => { el.style.left = e.clientX + "px"; el.style.top = e.clientY + "px"; };
      window.addEventListener("mousemove", move, true);
      window.addEventListener("mousedown", (e) => {
        move(e);
        el.style.width = "34px"; el.style.height = "34px"; el.style.background = "rgba(220,38,38,.45)";
        setTimeout(() => { el.style.width = "24px"; el.style.height = "24px"; el.style.background = "rgba(220,38,38,.18)"; }, 180);
      }, true);
    };
    if (document.documentElement) install(); else document.addEventListener("DOMContentLoaded", install);
  });
  meta.recordingStartedAt = Date.now();
  writeMeta();
  const p = await ctx.newPage();
  try { await p.goto(base + (tok ? "#token=" + tok : "")); } catch (e) { console.error("goto failed (the page may not be up yet):", e.message.slice(0, 120)); }
  await p.waitForTimeout(4000);
  const fresh = async () => { await p.locator('a[aria-label="New session"]').click(); await p.waitForTimeout(2000); };
  const ask = async ({ prompt, out, shot, quiet = 25, max = 900 }) => {
    const startedAt = Date.now();
    const before = await p.innerText("body");
    const ta = p.locator('textarea[aria-label="Chat composer"], [contenteditable="true"], textarea').last();
    await ta.waitFor({ state: "visible", timeout: 90000 });   // the page may still be loading
    try { await ta.hover({ timeout: 5000 }); } catch { /* pointer is optional */ }
    await ta.fill(prompt, { force: true });
    const sent = Date.now();
    await ta.press("Enter");
    let last = before, still = 0;
    while (still < quiet && Date.now() - sent < max * 1000) {
      await p.waitForTimeout(1000);
      const now = await p.innerText("body");
      if (now !== last) { last = now; still = 0; } else still += 1;
    }
    if (out) fs.writeFileSync(out, last);
    if (shot) await p.screenshot({ path: shot });
    const doneAt = Date.now();
    meta.events.push({ kind: "ask", out: out || null, startedAt, sentAt: sent, doneAt });
    writeMeta();
    return { sent: new Date(sent).toISOString(), done: new Date(doneAt).toISOString(), seconds: Math.round((doneAt - sent) / 1000) - quiet };
  };
  http.createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const a = body ? JSON.parse(body) : {};
    try {
      if (req.url === "/ask") return res.end(JSON.stringify(await ask(a)));
      if (req.url === "/new") { await fresh(); return res.end("{}"); }
      if (req.url === "/shot") { await p.screenshot({ path: a.shot }); return res.end("{}"); }
      if (req.url === "/wait") {
        const until = Date.now() + (a.timeout ?? 180) * 1000;
        let found = false;
        while (Date.now() < until) {
          const body = await p.innerText("body");
          if (body.includes(a.text)) { found = true; break; }
          await p.waitForTimeout(2000);
        }
        return res.end(JSON.stringify({ found }));
      }
      // Click as soon as the text appears, without waiting for the page to go quiet.
      if (req.url === "/autoclick") {
        const until = Date.now() + (a.timeout ?? 300) * 1000;
        let found = false;
        while (Date.now() < until) {
          const body = await p.innerText("body");
          if (body.includes(a.text)) {
            try { await p.getByRole("button", { name: a.text, exact: false }).first().hover({ timeout: 3000 }); } catch { /* pointer is optional */ }
            if (a.shot) { try { await p.screenshot({ path: a.shot }); } catch { /* no screenshot */ } }
            try { await p.getByRole("button", { name: a.text, exact: false }).first().click({ timeout: 10000 }); }
            catch { try { await p.getByText(a.text, { exact: false }).first().click({ timeout: 10000 }); } catch { /* not clickable yet */ } }
            meta.events.push({ kind: "autoclick", text: a.text, foundAt: Date.now(), shot: a.shot || null });
            writeMeta();
            found = true; break;
          }
          await p.waitForTimeout(1500);
        }
        return res.end(JSON.stringify({ found }));
      }
      if (req.url === "/text") return res.end(await p.innerText("body"));
      if (req.url === "/eval") return res.end(JSON.stringify(await p.evaluate(a.expr)));
      if (req.url === "/goto") { await p.goto(a.url); await p.waitForTimeout(3000); return res.end("{}"); }
      if (req.url === "/reload") { await p.reload(); await p.waitForTimeout(4000); return res.end("{}"); }
      if (req.url === "/click") {
        try { await p.getByRole("button", { name: a.text, exact: false }).first().click({ timeout: 15000 }); }
        catch { await p.getByText(a.text, { exact: false }).first().click({ timeout: 15000 }); }
        await p.waitForTimeout(1500); return res.end("{}");
      }
      if (req.url === "/top") { await p.evaluate(()=>document.querySelectorAll("*").forEach(e=>{if(e.scrollHeight>e.clientHeight+50)e.scrollTop=0})); await p.waitForTimeout(2000); return res.end("{}"); }
      if (req.url === "/quit") {
        res.end("{}\n");
        if (rec) { const v = p.video(); await p.close(); await ctx.close(); await v.saveAs(rec + "/chat.webm"); }
        meta.recordingSavedAt = Date.now();
        writeMeta();
        await b.close(); process.exit(0);
      }
      res.writeHead(404).end();
    } catch (e) { res.writeHead(500).end(JSON.stringify({ error: e.message.slice(0, 200) })); }
  }).listen(port, "127.0.0.1", () => console.log("ready"));
})().catch((e) => { console.error("ERR", e.message.slice(0, 200)); process.exit(1); });
