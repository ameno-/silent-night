// Opens the private room, asks one explicit read-tool probe for docs/ and sandbox-skills, records
// the answer, tool names/paths, and closes the room. No other model turn is sent.
// Usage: CHROME=... NODE_PATH=... node plugin/tools/room_read_probe.cjs [--url http://127.0.0.1:18889/] [--out DIR]
const { chromium } = require("playwright-core");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : fallback; };
const URL = arg("--url", "http://127.0.0.1:18889/");
const OUT = path.resolve(arg("--out", path.join(os.homedir(), "dev/openclaw-challenge/evidence/room-ui-3/probe")));
const SHOTS = path.join(OUT, "shots"), TEXT = path.join(OUT, "text");
fs.mkdirSync(SHOTS, { recursive: true }); fs.mkdirSync(TEXT, { recursive: true });
const meta = { url: URL, startedAt: new Date().toISOString(), steps: [], shots: [] };
const saveMeta = () => fs.writeFileSync(path.join(OUT, "meta.json"), JSON.stringify(meta, null, 2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PROMPT = "Use the read tool (not exec) to read docs/README.md and .openclaw/sandbox-skills/skills/year-end-tax-md/references/calc-commands.md. Report each path and whether both reads succeeded.";

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--no-sandbox", "--disable-gpu"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const chatText = () => page.evaluate(() => document.querySelector(".sn-chatdefault")?.innerText || "");
  const bodyText = () => page.innerText("body");
  const shot = async (name) => { const file = path.join(SHOTS, name + ".png"); await page.screenshot({ path: file }); meta.shots.push({ name, file, at: new Date().toISOString() }); saveMeta(); };
  const writeText = (name, text) => fs.writeFileSync(path.join(TEXT, name + ".txt"), text);
  const busy = async () => page.evaluate(() => [...document.querySelectorAll(".chat-send-btn--stop")].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }));
  try {
    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.getByRole("button", { name: "Private room", exact: false }).first().click();
    let opened = false;
    for (let i = 0; i < 60; i++) {
      await sleep(1000);
      const body = await bodyText();
      if (/7 sealed files/.test(body) && /18 issues/.test(body) && page.url().includes("/chat/room/")) { opened = true; break; }
    }
    if (!opened) throw new Error("Private room did not open. URL=" + page.url());
    await sleep(1500);
    await shot("01-probe-entry");
    writeText("entry", await bodyText());
    const ta = page.locator('textarea[aria-label="Chat composer"], [contenteditable="true"], textarea').last();
    await ta.waitFor({ state: "visible", timeout: 30000 });
    await ta.fill(PROMPT, { force: true });
    const sentAt = Date.now();
    await ta.press("Enter");
    meta.steps.push({ label: "read-probe", prompt: PROMPT, sentAt: new Date(sentAt).toISOString() });
    saveMeta();
    let seenBusy = false, last = await chatText(), stableSince = Date.now();
    while (Date.now() - sentAt < 180_000) {
      await sleep(700);
      const isBusy = await busy();
      if (isBusy) seenBusy = true;
      const text = await chatText();
      if (text !== last) { last = text; stableSince = Date.now(); }
      if (seenBusy && !isBusy && Date.now() - stableSince >= 10_000) break;
      if (!seenBusy && Date.now() - sentAt > 20_000 && Date.now() - stableSince >= 15_000) break;
    }
    const doneAt = Date.now();
    meta.steps[meta.steps.length - 1].doneAt = new Date(doneAt).toISOString();
    meta.steps[meta.steps.length - 1].seconds = Math.round((doneAt - sentAt) / 1000);
    await shot("02-probe-answer");
    writeText("probe-answer", await chatText());
    writeText("probe-body", await bodyText());
    try {
      execFileSync("python3", [path.join(__dirname, "snapshot_tools.py"), "/dev/shm/silent-night-video/agents/room/agent/openclaw-agent.sqlite", path.join(OUT, "tool-calls.json")], { timeout: 15000 });
    } catch (e) { meta.events.push({ kind: "tool-snapshot-error", text: String(e.message || e).slice(0, 240) }); }
    await page.getByRole("button", { name: /CLOSE THE ROOM/i }).first().click();
    let cert = false;
    for (let i = 0; i < 60; i++) { await sleep(500); if (await page.locator(".sn-cert-overlay").count()) { cert = true; break; } }
    await sleep(1700);
    await shot("03-probe-certificate");
    writeText("probe-certificate", await bodyText());
    meta.certificateVisible = cert;
    meta.endedAt = new Date().toISOString();
    saveMeta();
    await ctx.close(); await browser.close();
    console.log(JSON.stringify({ ok: cert, out: OUT, seconds: meta.steps[0]?.seconds }, null, 2));
  } catch (e) {
    meta.error = String(e.stack || e).slice(0, 1600);
    meta.endedAt = new Date().toISOString();
    saveMeta();
    try { await shot("99-probe-error"); writeText("error-state", await bodyText()); } catch {}
    try { await browser.close(); } catch {}
    console.error("ROOM_READ_PROBE_FAILED", e.message);
    process.exit(1);
  }
})();
