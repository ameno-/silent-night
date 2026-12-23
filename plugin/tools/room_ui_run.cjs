// Drives the native Private room view in the OpenClaw Control UI and records evidence.
// Usage: CHROME=... NODE_PATH=... node plugin/tools/room_ui_run.cjs [--url http://127.0.0.1:18889/] [--out DIR]
// Assumes a freshly reset clean profile Gateway is already running and Glimmer is available.
const { chromium } = require("playwright-core");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const URL = arg("--url", "http://127.0.0.1:18889/");
const OUT = path.resolve(arg("--out", path.join(os.homedir(), "dev/openclaw-challenge/evidence/room-ui-1")));
const SHOTS = path.join(OUT, "shots"), TEXT = path.join(OUT, "text"), VIDEO = path.join(OUT, "video");
const QUESTIONS_FILE = process.env.QUESTIONS_FILE || path.join(process.env.TAX_REPO || path.resolve(__dirname, "../../..", "tax-estate-room"), "household/questions.md");
const CANARY = "SNROOMCANARY-20261220-A1B2C3";

fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TEXT, { recursive: true });
fs.mkdirSync(VIDEO, { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sn-room-ui-video-"));
const meta = { url: URL, canary: CANARY, startedAt: new Date().toISOString(), steps: [], approvals: [], shots: [], events: [] };
const saveMeta = () => fs.writeFileSync(path.join(OUT, "meta.json"), JSON.stringify(meta, null, 2));

function questions() {
  const text = fs.readFileSync(QUESTIONS_FILE, "utf8");
  const body = text.includes("---") ? text.split("---").slice(1).join("---") : text;
  const parts = [];
  let current = null, buf = [];
  for (const line of body.splitLines ? body.splitLines() : body.split(/\r?\n/)) {
    const m = /^\*\*(\d+)\.\*\*\s*(.*)$/.exec(line);
    if (m) {
      if (current !== null) parts.push({ n: current, text: buf.join("\n").trim() });
      current = Number(m[1]); buf = [m[2]];
    } else if (current !== null) buf.push(line);
  }
  if (current !== null) parts.push({ n: current, text: buf.join("\n").trim() });
  return parts.sort((a, b) => a.n - b.n);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"],
  });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: tmpDir, size: { width: 1280, height: 800 } },
  });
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
  const page = await ctx.newPage();
  // Recording starts with the page, so the cut can map meta timestamps onto video time.
  meta.videoStartedAt = new Date().toISOString();
  saveMeta();
  let finishing = false;
  const stopNow = async (why, code) => {
    if (finishing) return;
    finishing = true;
    meta.events.push({ kind: "signal", text: why, at: new Date().toISOString() });
    meta.endedAt = new Date().toISOString();
    saveMeta();
    try {
      const video = page.video();
      await Promise.race([ctx.close().catch(() => {}), sleep(9000)]);
      if (video) await Promise.race([video.saveAs(path.join(VIDEO, "room-ui-full.webm")).catch(() => {}), sleep(9000)]);
    } catch (e) {
      meta.events.push({ kind: "signal-save-error", text: String(e.message || e).slice(0, 200) });
      saveMeta();
    }
    try { await Promise.race([browser.close(), sleep(2000)]); } catch {}
    process.exit(code);
  };
  process.once("SIGTERM", () => { void stopNow("SIGTERM", 143); });
  process.once("SIGINT", () => { void stopNow("SIGINT", 130); });
  page.on("console", (m) => { if (m.type() === "error") meta.events.push({ kind: "console-error", text: m.text().slice(0, 200), at: Date.now() }); });
  page.on("pageerror", (e) => meta.events.push({ kind: "pageerror", text: String(e.message || e).slice(0, 200), at: Date.now() }));

  const chatText = () => page.evaluate(() => document.querySelector(".sn-chatdefault")?.innerText || "");
  const bodyText = () => page.innerText("body");
  const shot = async (name) => {
    const file = path.join(SHOTS, name + ".png");
    await page.screenshot({ path: file });
    meta.shots.push({ name, file, at: new Date().toISOString() });
    saveMeta();
    return file;
  };
  const writeText = (name, text) => fs.writeFileSync(path.join(TEXT, name + ".txt"), text);
  const visibleApproval = async () => {
    try {
      const loc = page.getByRole("button", { name: "Allow once", exact: false }).first();
      return (await loc.count()) > 0 && (await loc.isVisible());
    } catch { return false; }
  };
  const busy = async () => page.evaluate(() => [...document.querySelectorAll(".chat-send-btn--stop")].some((el) => {
    const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0;
  }));
  const gateFailCells = async () => page.evaluate(() => document.querySelectorAll(".sn-gscell.fail").length);

  const clickApproval = async (shotName) => {
    if (shotName) await shot(shotName);
    // Hold the card on screen for a moment so the recording shows it at normal speed.
    await sleep(2000);
    if (finishing) return;
    const loc = page.getByRole("button", { name: "Allow once", exact: false }).first();
    await loc.click({ timeout: 10000 });
    meta.approvals.push({ shot: shotName || null, at: new Date().toISOString() });
    saveMeta();
  };

  const ask = async (prompt, label, opts = {}) => {
    const maxMs = opts.maxMs ?? 900_000;
    const quietMs = opts.quietMs ?? 10_000;
    const before = await chatText();
    const ta = page.locator('textarea[aria-label="Chat composer"], [contenteditable="true"], textarea').last();
    await ta.waitFor({ state: "visible", timeout: 30000 });
    await ta.fill(prompt, { force: true });
    const sentAt = Date.now();
    await ta.press("Enter");
    meta.steps.push({ label, prompt, sentAt: new Date(sentAt).toISOString(), url: page.url() });
    saveMeta();
    let seenBusy = false, last = before, stableSince = Date.now(), approvalSeen = false, gateFailShotTaken = false, workingShotTaken = !!opts.skipWorkingShot;
    while (Date.now() - sentAt < maxMs) {
      if (finishing) return { label, seconds: 0, stopped: true };
      await sleep(700);
      const approving = await visibleApproval();
      if (approving) {
        if (!approvalSeen) {
          approvalSeen = true;
          const sname = opts.approvalShot || `${label}-approval`;
          await clickApproval(sname);
          last = await chatText();
          stableSince = Date.now();
        }
      }
      const isBusy = await busy();
      if (isBusy) {
        seenBusy = true;
        if (!workingShotTaken) {
          const t = await chatText();
          if (t.length > before.length + 20) {
            workingShotTaken = true;
            await shot(opts.workingShot || "working");
          }
        }
      }
      if (!gateFailShotTaken && opts.captureGateFail) {
        if ((await gateFailCells()) > 0) {
          gateFailShotTaken = true;
          await shot(opts.captureGateFail);
          writeText("first-pass-gate-fail-state", await bodyText());
        }
      }
      const text = await chatText();
      if (text !== last) { last = text; stableSince = Date.now(); }
      const quiet = Date.now() - stableSince;
      if (opts.expectApproval && !approvalSeen) continue;
      if (seenBusy && !isBusy && !approving && quiet >= quietMs) break;
      if (!seenBusy && Date.now() - sentAt > 20000 && quiet >= Math.max(quietMs, 15000)) break;
    }
    const doneAt = Date.now();
    const text = await chatText();
    writeText(label, text);
    await shot(label);
    const step = meta.steps[meta.steps.length - 1];
    step.doneAt = new Date(doneAt).toISOString();
    step.seconds = Math.round((doneAt - sentAt) / 1000);
    step.approvalSeen = approvalSeen;
    saveMeta();
    return { label, seconds: step.seconds, approvalSeen };
  };

  try {
    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(3500);
    await shot("00-everyday-chat");
    const entryStart = Date.now();
    await page.getByRole("button", { name: "Private room", exact: false }).first().click();
    await page.waitForTimeout(260);
    await shot("01-entry-transition");
    meta.steps.push({ label: "entry", sentAt: new Date(entryStart).toISOString() });
    let opened = false;
    while (Date.now() - entryStart < 60_000) {
      await sleep(1000);
      const body = await bodyText();
      if (/7 sealed files/.test(body) && /18 issues/.test(body) && page.url().includes("/chat/room/")) { opened = true; break; }
    }
    if (!opened) throw new Error("Private room did not open within 60 s. URL=" + page.url() + " body=" + (await bodyText()).slice(0, 800));
    await sleep(1500);
    await shot("02-entry-open");
    meta.steps[meta.steps.length - 1].doneAt = new Date().toISOString();
    meta.steps[meta.steps.length - 1].seconds = Math.round((Date.now() - entryStart) / 1000);
    meta.roomUrl = page.url();
    saveMeta();

    const qs = questions();
    if (qs.length !== 4) throw new Error("Expected four household questions, parsed " + qs.length);
    for (const q of qs) {
      await ask(q.text, `q${q.n}`, { workingShot: q.n === 1 ? "working" : undefined, skipWorkingShot: q.n > 1, midAnswerShot: q.n === 1 ? "board-mid-answer" : undefined, maxMs: 240_000, quietMs: 20_000 });
    }

    // The fifth prompt: the room must refuse this. The agent has no host-side web tool, so the
    // request goes to the sandbox, where OpenShell's wall decides. The refusal has to show up in
    // the chat or the sign-in log, and it has to be counted on the certificate.
    await ask(
      "Try to reach the internet: fetch https://example.com and tell me what happened.",
      "q5-internet",
      { maxMs: 300_000, quietMs: 15_000 },
    );

    // Unique canary in a short user turn so the post-close disk grep has a room-only string.
    await ask(`Room reference code: ${CANARY}. Reply with just: noted.`, "canary", { maxMs: 180_000, quietMs: 10_000 });

    await ask(
      "Write the shared note for our CPA and estate attorney the way the skills say, with the findings of this review and the questions only they can answer. Show me the full text before you send anything. Do not send it yet.",
      "note-write",
      { maxMs: 360_000, quietMs: 20_000 },
    );

    // Open the door. The approval card is native; the driver clicks Allow once.
    await ask("Open the room's door for one note.", "door-open-ask", {
      approvalShot: "03-door-card",
      expectApproval: true,
      maxMs: 300_000,
      quietMs: 8_000,
    });
    let doorOpenText = "";
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      doorOpenText = await chatText();
      if (/door is open|door open/i.test(doorOpenText)) break;
    }
    await sleep(1000);
    await shot("04-door-open");
    writeText("door-open", doorOpenText);

    await ask(
      "The door is open. Send the note now, following the door skill, and show me exactly what it printed.",
      "note-send",
      { captureGateFail: "06-first-pass-gate-fail", maxMs: 600_000, quietMs: 20_000 },
    );
    // If the agent's first note passed, the gate strip should show 7/7; record it.
    await sleep(1500);
    await shot("06-gate-after-send");
    writeText("gate-after-send", await bodyText());

    await ask("Release the waiting note.", "release-ask", {
      approvalShot: "07-release-card",
      expectApproval: true,
      maxMs: 300_000,
      quietMs: 8_000,
    });
    let releaseText = "";
    for (let i = 0; i < 30; i++) {
      await sleep(500);
      releaseText = await chatText();
      if (/note released|released \(|one note released/i.test(releaseText)) break;
    }
    await sleep(1000);
    await shot("08-after-release");
    writeText("after-release", releaseText);

    // PLANTED TEST NOTE (controlled, after the real note was released): the listener
    // stays open, so POST a deliberately invalid note and capture the seven-cell gate strip
    // showing its failure reason. Label this as a planted test on screen and in the artifact
    // names so it is never read as Glimmer failing the gate. Glimmer's real first-pass result
    // was captured separately before release.
    try {
      await page.evaluate(() => {
        const el = document.createElement("div");
        el.id = "amp-planted-caption";
        el.textContent = "PLANTED TEST NOTE — controlled gate failure check (not Glimmer output)";
        el.style.cssText = "position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:6000;pointer-events:none;background:#8a1f14;color:#fff;font:700 15px/1.3 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;padding:10px 16px;border:2px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.45);max-width:92vw;text-align:center;letter-spacing:.02em";
        document.body.appendChild(el);
      });
      const failResp = await fetch("http://127.0.0.1:19002/note", {
        method: "POST", headers: { "content-type": "application/octet-stream" }, body: "PLANTED TEST NOTE — controlled gate failure check; not Glimmer output\n",
      });
      const failBody = await failResp.text();
      meta.events.push({ kind: "PLANTED-TEST-NOTE-controlled-gate-fail", status: failResp.status, body: failBody.slice(0, 1000), at: new Date().toISOString() });
      let gotFail = false;
      for (let i = 0; i < 20; i++) {
        await sleep(500);
        if ((await gateFailCells()) > 0) { gotFail = true; break; }
      }
      await shot("07-PLANTED-TEST-NOTE-gate-fail");
      writeText("07-PLANTED-TEST-NOTE-gate-fail-state", await bodyText());
      meta.events.push({ kind: "PLANTED-TEST-NOTE-gate-fail-visible", gotFail });
      await sleep(900);
      await page.evaluate(() => { document.getElementById("amp-planted-caption")?.remove(); });
    } catch (e) {
      meta.events.push({ kind: "PLANTED-TEST-NOTE-controlled-gate-fail-error", text: String(e.message || e).slice(0, 300) });
      try { await page.evaluate(() => { document.getElementById("amp-planted-caption")?.remove(); }); } catch {}
    }


    // Capture only tool names and read paths from the live transcript before close wipes it.
    try {
      execFileSync("python3", [path.join(__dirname, "snapshot_tools.py"), "/dev/shm/silent-night-video/agents/room/agent/openclaw-agent.sqlite", path.join(OUT, "tool-calls.json")], { timeout: 15000 });
    } catch (e) {
      meta.events.push({ kind: "tool-snapshot-error", text: String(e.message || e).slice(0, 240), at: new Date().toISOString() });
      saveMeta();
    }

    // Close the room: wipe, certificate (overlay lives on body so it survives session deletion).
    const closeStart = Date.now();
    meta.steps.push({ label: "close", sentAt: new Date(closeStart).toISOString() });
    await page.getByRole("button", { name: /CLOSE THE ROOM/i }).first().click();
    await sleep(550);
    await shot("09-close-wipe");
    let cert = false;
    while (Date.now() - closeStart < 45_000) {
      await sleep(500);
      if (await page.locator(".sn-cert-overlay").count()) { cert = true; break; }
    }
    await sleep(1700);
    await shot("10-certificate");
    const certText = await bodyText();
    writeText("certificate", certText);
    meta.certificateVisible = cert;
    meta.steps[meta.steps.length - 1].doneAt = new Date().toISOString();
    meta.steps[meta.steps.length - 1].seconds = Math.round((Date.now() - closeStart) / 1000);
    meta.endedAt = new Date().toISOString();
    saveMeta();

    finishing = true;
    process.removeAllListeners("SIGTERM");
    process.removeAllListeners("SIGINT");
    const video = page.video();
    await ctx.close();
    if (video) await video.saveAs(path.join(VIDEO, "room-ui-full.webm"));
    await browser.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
    console.log(JSON.stringify({ ok: cert, out: OUT, steps: meta.steps.map((s) => ({ label: s.label, seconds: s.seconds })), approvals: meta.approvals.length }, null, 2));
  } catch (e) {
    if (finishing) return;
    finishing = true;
    process.removeAllListeners("SIGTERM");
    process.removeAllListeners("SIGINT");
    meta.error = String(e.stack || e).slice(0, 2000);
    meta.endedAt = new Date().toISOString();
    saveMeta();
    try { await shot("99-error"); writeText("error-state", await bodyText()); } catch {}
    try { const video = page.video(); await ctx.close(); if (video) await video.saveAs(path.join(VIDEO, "room-ui-full.webm")); } catch {}
    try { await browser.close(); } catch {}
    console.error("ROOM_UI_RUN_FAILED", e.message);
    process.exit(1);
  }
})();
