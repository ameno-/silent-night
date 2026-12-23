#!/usr/bin/env node
// Cuts the Silent Night private-room recording into a short silent demo (<= 3 minutes, 1280x800).
//
// Usage:
//   node plugin/tools/cut_room_video.mjs --evidence DIR --out FILE.mp4 \
//        [--outbox DIR] [--chrome PATH] [--ffmpeg PATH] [--keep-work]
//
// DIR is the room-ui evidence folder written by room_ui_run.cjs (meta.json, video/,
// shots/, text/), or the run's evidence folder that contains room-ui/. The released
// note comes from the evidence outbox copy (room-ui/outbox/*.bin), or from --outbox.
//
// Scenes: title card (~8 s), entry, documents and 18 issues, one readable answer with
// ticks, the OpenShell refusal, the 7 note-gate checks (with the first-pass failure if
// it happened), both approval cards at normal speed, the certificate, and the released
// note opened from the outbox. Waits that are shortened carry a small "sped up" caption.
// The video has no audio track.

import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// ------------------------------------------------------------------- args ----
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : fallback;
};
const hasFlag = (name) => argv.includes(name);
if (argv.includes("--help") || argv.includes("-h") || !arg("--evidence") || !arg("--out")) {
  console.log("usage: node plugin/tools/cut_room_video.mjs --evidence DIR --out FILE.mp4 [--outbox DIR] [--chrome PATH] [--ffmpeg PATH] [--keep-work]");
  process.exit(argv.includes("--help") || argv.includes("-h") ? 0 : 1);
}

const FFMPEG = arg("--ffmpeg", process.env.FFMPEG || "ffmpeg");
const FFPROBE = arg("--ffprobe", process.env.FFPROBE || path.join(path.dirname(FFMPEG), "ffprobe"));
const OUT = path.resolve(arg("--out"));
const KEEP_WORK = hasFlag("--keep-work");

function die(msg) {
  console.error("cut_room_video: " + msg);
  process.exit(1);
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${args.slice(0, 6).join(" ")} failed (${r.status}):\n${String(r.stderr || "").slice(-1500)}`);
  }
  return r.stdout;
}

// Resolve the evidence folder: either the room-ui folder itself or the run folder holding it.
let EVIDENCE = path.resolve(arg("--evidence"));
if (!fs.existsSync(path.join(EVIDENCE, "meta.json"))) {
  if (fs.existsSync(path.join(EVIDENCE, "room-ui", "meta.json"))) EVIDENCE = path.join(EVIDENCE, "room-ui");
  else die(`no meta.json in ${EVIDENCE} or ${path.join(EVIDENCE, "room-ui")}`);
}
const meta = JSON.parse(fs.readFileSync(path.join(EVIDENCE, "meta.json"), "utf8"));
const SHOTS_DIR = path.join(EVIDENCE, "shots");
const TEXT_DIR = path.join(EVIDENCE, "text");
const RAW_VIDEO = path.join(EVIDENCE, "video", "room-ui-full.webm");

function loadPlaywright() {
  const candidates = [null, ...(process.env.NODE_PATH || "").split(":").filter(Boolean), "/usr/local/lib/node_modules/openclaw/node_modules"];
  for (const dir of candidates) {
    try {
      const req = dir ? createRequire(path.join(dir, "__resolver__.js")) : createRequire(import.meta.url);
      return req("playwright-core");
    } catch { /* try next */ }
  }
  throw new Error("playwright-core not found (set NODE_PATH to a folder containing playwright-core)");
}

function findChrome() {
  const explicit = arg("--chrome", process.env.CHROME || "");
  if (explicit && fs.existsSync(explicit)) return explicit;
  const home = os.homedir();
  const roots = [path.join(home, ".agent-browser", "browsers"), path.join(home, ".cache", "ms-playwright")];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const d of fs.readdirSync(root).sort().reverse()) {
      for (const sub of ["chrome", path.join("chrome-linux", "chrome"), path.join("chrome-headless-shell-linux64", "chrome-headless-shell")]) {
        const c = path.join(root, d, sub);
        if (fs.existsSync(c)) return c;
      }
    }
  }
  for (const c of ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome"]) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("no Chrome found (set CHROME or --chrome)");
}

// ---------------------------------------------------------------- helpers ----
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const parseT = (s) => (s ? Date.parse(s) : NaN);
const vStartMs = Number.isFinite(parseT(meta.videoStartedAt)) ? parseT(meta.videoStartedAt) : parseT(meta.startedAt) + 1200;
const videoTimeOf = (ms) => Math.max(0, (ms - vStartMs) / 1000);
const getStep = (label) => (meta.steps || []).find((s) => s.label === label);
const getShot = (name) => (meta.shots || []).find((s) => s.name === name);
const getApproval = (shotName) => (meta.approvals || []).find((a) => a.shot === shotName);

function shotFile(name) {
  const local = path.join(SHOTS_DIR, name + ".png");
  if (fs.existsSync(local)) return local;
  const rec = getShot(name);
  if (rec && rec.file && fs.existsSync(rec.file)) return rec.file;
  return null;
}
function shotTimeSec(name) {
  const s = getShot(name);
  if (!s) return NaN;
  return videoTimeOf(parseT(s.at));
}
function readText(name) {
  const p = path.join(TEXT_DIR, name + ".txt");
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
}
function cleanText(s) {
  let t = String(s || "").replace(/\r\n/g, "\n");
  // Drop the composer/footer chrome that the chat pane text carries at the end.
  t = t.replace(/\n[^\n]{0,24}\n[^\n]{0,24}\nChat composer[\s\S]*$/i, "");
  t = t.replace(/\nChat composer[\s\S]*$/i, "");
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function sliceFromPrompt(text, prompt) {
  const t = cleanText(text);
  if (!t) return t;
  if (prompt) {
    const needles = [prompt.slice(0, 70), prompt.slice(0, 40)];
    for (const needle of needles) {
      const i = t.indexOf(needle);
      if (i >= 0) return t.slice(i);
    }
  }
  return t;
}
function tailText(text, maxChars) {
  const t = cleanText(text);
  return t.length > maxChars ? t.slice(t.length - maxChars) : t;
}
function splitPages(text, charsPerPage) {
  const t = cleanText(text);
  if (!t) return [];
  if (t.length <= charsPerPage) return [t];
  const pages = [];
  let rest = t;
  while (rest.length > charsPerPage) {
    let cut = rest.lastIndexOf("\n\n", charsPerPage);
    if (cut < charsPerPage * 0.45) cut = rest.lastIndexOf("\n", charsPerPage);
    if (cut < charsPerPage * 0.45) cut = rest.lastIndexOf(" ", charsPerPage);
    if (cut < charsPerPage * 0.45) cut = charsPerPage;
    pages.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) pages.push(rest);
  return pages;
}
function fmtSpeed(speed) {
  return speed >= 10 ? String(Math.round(speed)) : String(Math.round(speed * 10) / 10);
}

// ------------------------------------------------------------ HTML builders ---
const BASE_CSS = `
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;width:1280px;height:800px;overflow:hidden}
  body{font-family:'DejaVu Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#231f18}
  .stage{position:relative;width:1280px;height:800px;overflow:hidden;background:#f3ecda}
  .content{position:absolute;left:0;top:0;width:1280px;height:744px;overflow:hidden}
  .caption{position:absolute;left:0;bottom:0;width:1280px;height:56px;background:#15130f;color:#f6f0e2;
    display:flex;align-items:center;justify-content:center;padding:0 28px;text-align:center;
    font-size:18px;line-height:1.25;letter-spacing:.005em}
  .kicker{font-size:15px;letter-spacing:.18em;text-transform:uppercase;color:#8a7b5e;font-weight:700}
  .h1{font-size:31px;font-weight:700;margin:8px 0 0;line-height:1.2}
  .sub{font-size:16px;color:#6c6251;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:1200px}
  .flow{column-count:2;column-gap:34px;height:100%;overflow:hidden;white-space:pre-wrap;line-height:1.42;
    font-family:Georgia,'DejaVu Serif',serif;color:#2a241b}
`;

function pageHtml({ bg = "#f3ecda", content, caption }) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}</style></head>
  <body><div class="stage" style="background:${bg}"><div class="content">${content}</div>
  <div class="caption">${esc(caption || "")}</div></div></body></html>`;
}

function imageDataUri(file) {
  return "data:image/png;base64," + fs.readFileSync(file).toString("base64");
}

// Show exactly one crop of a 1280x800 screenshot, scaled to fit inside a box.
function cropBox(file, crop, boxW, boxH) {
  if (!file) {
    return `<div style="width:${boxW}px;height:${boxH}px;display:flex;align-items:center;justify-content:center;color:#b9ad95;border:1px dashed #6d6250;font-size:18px">(screenshot missing)</div>`;
  }
  const scale = Math.min(boxW / crop.w, boxH / crop.h);
  const viewW = Math.round(crop.w * scale), viewH = Math.round(crop.h * scale);
  const innerW = Math.round(1280 * scale), innerH = Math.round(800 * scale);
  const left = Math.round(-crop.x * scale), top = Math.round(-crop.y * scale);
  return `<div style="width:${boxW}px;height:${boxH}px;display:flex;align-items:center;justify-content:center;background:#0d0c0a;overflow:hidden">
    <div style="width:${viewW}px;height:${viewH}px;overflow:hidden;position:relative;flex:0 0 auto">
      <img src="${imageDataUri(file)}" style="position:absolute;left:${left}px;top:${top}px;width:${innerW}px;height:${innerH}px;max-width:none;display:block">
    </div>
  </div>`;
}

function fullShotSlide(file, caption) {
  const box = cropBox(file, { x: 0, y: 0, w: 1280, h: 800 }, 1280, 744);
  return pageHtml({ bg: "#1c1a16", content: `<div style="width:1280px;height:744px;display:flex;align-items:center;justify-content:center">${box}</div>`, caption });
}

function focusShotSlide({ file, crop, title, subtitle, caption }) {
  const headH = 96;
  const head = `<div style="height:${headH}px;padding:20px 40px 0;overflow:hidden"><div class="kicker">${esc(title || "")}</div>${subtitle ? `<div class="sub">${esc(subtitle)}</div>` : ""}</div>`;
  const box = cropBox(file, crop, 1280, 744 - headH);
  return pageHtml({
    bg: "#1c1a16",
    content: `${head}<div style="width:1280px;height:${744 - headH}px;display:flex;align-items:center;justify-content:center">${box}</div>`,
    caption,
  });
}

// Readable answer on the left, a live crop of the issue board (with its ticks) on the right.
function answerWithBoardHtml({ shot, boardCrop, kicker, title, sub, text, fontSize, caption }) {
  const headH = 118;
  const topBox = cropBox(shot, { x: 426, y: 40, w: 614, h: 36 }, 436, 26);
  const box = cropBox(shot, boardCrop, 436, 315);
  return pageHtml({
    content: `
      <div style="height:${headH}px;padding:20px 40px 0;overflow:hidden">
        <div class="kicker">${esc(kicker || "")}</div>
        <div class="h1">${esc(title || "")}</div>
        ${sub ? `<div class="sub">${esc(sub)}</div>` : ""}
      </div>
      <div style="height:${744 - headH}px;padding:0 32px 18px;display:flex;gap:20px">
        <div style="flex:0 0 760px;height:100%;overflow:hidden">
          <div class="flow" style="font-size:${fontSize}px;column-count:2;height:100%">${esc(text)}</div>
        </div>
        <div style="flex:1;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:6px">
          ${topBox}
          ${box}
          <div style="font-size:11px;color:#8a7b5e;letter-spacing:.09em;text-transform:uppercase">Issue board · from the same screenshot</div>
        </div>
      </div>`,
    caption,
  });
}

function textSlideHtml({ kicker, title, sub, text, fontSize, cols = 2, caption }) {
  const headH = 118;
  return pageHtml({
    content: `
      <div style="padding:20px 40px 8px;height:${headH}px;overflow:hidden">
        <div class="kicker">${esc(kicker || "")}</div>
        <div class="h1">${esc(title || "")}</div>
        ${sub ? `<div class="sub">${esc(sub)}</div>` : ""}
      </div>
      <div style="padding:0 40px 22px;height:${744 - headH}px">
        <div class="flow" style="font-size:${fontSize}px;column-count:${cols}">${esc(text)}</div>
      </div>`,
    caption,
  });
}

// ------------------------------------------------------- timeline elements ---
const scenes = [];
const OVERLAYS = new Map();

function addImageScene(png, duration, label) {
  scenes.push({ kind: "image", png, duration: Math.max(0.5, duration), label });
}

function addVideoScene({ start, end, speed = 1, caption, label }) {
  scenes.push({ kind: "video", start, end, speed, caption, label });
}

// ------------------------------------------------------------- browser ------
const { chromium } = loadPlaywright();
const CHROME = findChrome();
const WORK = OUT + ".work";
fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ["--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--font-render-hinting=none"],
});
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();

let slideSeq = 0;
async function renderSlide(html) {
  const png = path.join(WORK, `slide-${String(++slideSeq).padStart(3, "0")}.png`);
  await page.setContent(html, { waitUntil: "load" });
  await page.screenshot({ path: png, type: "png", clip: { x: 0, y: 0, width: 1280, height: 800 } });
  return png;
}

// Render a text page, shrinking the font until the columns fit inside the box.
async function renderTextPage(opts) {
  let size = opts.startFont ?? 17;
  for (; size >= 10.5; size -= 0.5) {
    const html = textSlideHtml({ ...opts, fontSize: size });
    await page.setContent(html, { waitUntil: "load" });
    const overflow = await page.evaluate(() => {
      const el = document.querySelector(".flow");
      if (!el) return false;
      return el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2;
    });
    if (!overflow) break;
  }
  const png = path.join(WORK, `slide-${String(++slideSeq).padStart(3, "0")}.png`);
  await page.screenshot({ path: png, type: "png", clip: { x: 0, y: 0, width: 1280, height: 800 } });
  return png;
}

// Render an answer page (readable text + issue-board crop), shrinking the font to fit.
async function renderAnswerPage(opts) {
  let size = opts.startFont ?? 15.5;
  for (; size >= 10; size -= 0.5) {
    await page.setContent(answerWithBoardHtml({ ...opts, fontSize: size }), { waitUntil: "load" });
    const overflow = await page.evaluate(() => {
      const el = document.querySelector(".flow");
      if (!el) return false;
      return el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2;
    });
    if (!overflow) break;
  }
  const png = path.join(WORK, `slide-${String(++slideSeq).padStart(3, "0")}.png`);
  await page.screenshot({ path: png, type: "png", clip: { x: 0, y: 0, width: 1280, height: 800 } });
  return png;
}

let overlaySeq = 0;
async function renderOverlay(caption) {
  const png = path.join(WORK, `overlay-${String(++overlaySeq).padStart(3, "0")}.png`);
  await page.setContent(`<!doctype html><html><head><style>
    html,body{margin:0;width:1280px;height:800px;background:transparent}
    body{font-family:'DejaVu Sans',sans-serif}
    .band{position:absolute;left:0;bottom:0;width:1280px;height:56px;background:#15130f;color:#f6f0e2;
      display:flex;align-items:center;justify-content:center;padding:0 28px;text-align:center;
      font-size:18px;line-height:1.25;letter-spacing:.005em;box-sizing:border-box}
  </style></head><body><div class="band">${esc(caption)}</div></body></html>`, { waitUntil: "load" });
  await page.screenshot({ path: png, type: "png", omitBackground: true, clip: { x: 0, y: 0, width: 1280, height: 800 } });
  return png;
}

// Raw video availability.
let videoDur = 0;
if (fs.existsSync(RAW_VIDEO)) {
  try {
    const outDur = run(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", RAW_VIDEO]).trim();
    videoDur = Number(outDur) || 0;
  } catch (e) {
    console.error("warning: could not probe raw video: " + e.message);
  }
} else {
  console.error("warning: raw video missing at " + RAW_VIDEO);
}

// ---------------------------------------------------------------- scenes ----
// 1. Title card (~8 s).
{
  const png = await renderSlide(pageHtml({
    bg: "#15130f",
    content: `
      <div style="height:100%;display:flex;flex-direction:column;justify-content:center;padding:0 88px;color:#f3ecda">
        <div style="font-size:19px;letter-spacing:.26em;color:#c9b993;text-transform:uppercase;font-weight:700">OpenClaw 2026.12.13 &middot; NVIDIA OpenShell</div>
        <div style="font-size:88px;letter-spacing:.09em;margin-top:16px;font-weight:700;line-height:1">SILENT NIGHT</div>
        <div style="font-size:30px;margin-top:16px;color:#e8dcc0">A sealed private room for year-end tax and estate planning</div>
        <div style="font-size:21px;margin-top:32px;line-height:1.55;color:#d6cbb4;max-width:1060px">
          One fictional Maryland household &middot; 7 documents sealed in RAM &middot; 18 issues to clear.<br>
          The tools run inside an OpenShell sandbox, and OpenShell refuses outbound network access.
        </div>
      </div>`,
    caption: "Demo: fictional household · hosted model via Magpie · the room defaults to local models.",
  }));
  addImageScene(png, 8, "title");
}

// 2. Entry (sped up wait).
{
  const st = getStep("entry");
  const start = st ? videoTimeOf(parseT(st.sentAt)) : NaN;
  const end = st && st.doneAt ? videoTimeOf(parseT(st.doneAt)) : NaN;
  if (videoDur > 0 && Number.isFinite(start) && Number.isFinite(end) && end - start >= 1.5) {
    const cStart = Math.max(0, start);
    const cEnd = Math.min(videoDur - 0.05, end);
    const dur = cEnd - cStart;
    const speed = Math.max(2, dur / 7);
    addVideoScene({ start: cStart, end: cEnd, speed, caption: `Entry · sped up ${fmtSpeed(speed)}×`, label: "entry" });
  } else {
    for (const [name, dur, cap] of [["01-entry-transition", 2.5, "Private room entry"], ["02-entry-open", 4.5, "Room open · 7 documents sealed · 18 issues on the board"]]) {
      const f = shotFile(name);
      if (f) {
        const png = await renderSlide(fullShotSlide(f, cap));
        addImageScene(png, dur, name);
      }
    }
  }
}

// 3. Documents and the 18 issues.
{
  const f = shotFile("02-entry-open");
  if (f) {
    const png = await renderSlide(fullShotSlide(f, "Room open · 7 documents sealed · 18 issues on the board"));
    addImageScene(png, 5, "02-entry-open");
  }
}

// 4. One readable answer with ticks (question 2, where the visible board rows tick; q1 if q2 is missing).
{
  const useQ2 = Boolean(readText("q2") || shotFile("q2") || getStep("q2"));
  const qn = useQ2 ? 2 : 1;
  const qKey = "q" + qn;
  const q = getStep(qKey);
  if (videoDur > 0 && q && q.doneAt) {
    const start = videoTimeOf(parseT(q.sentAt));
    const end = Math.min(videoDur - 0.05, videoTimeOf(parseT(q.doneAt)));
    const dur = end - start;
    if (dur >= 2) {
      const speed = Math.max(4, dur / (qn === 2 ? 8 : 6));
      addVideoScene({ start: Math.max(0, start), end, speed, caption: `Question ${qn} · sped up ${fmtSpeed(speed)}×`, label: `${qKey}-sped-up` });
    }
  }
  const qShot = shotFile(qKey) || (qn === 2 ? shotFile("board-mid-answer") : null);
  const qText = sliceFromPrompt(readText(qKey), q && q.prompt) || tailText(readText(qKey), 5200);
  if (qText) {
    let pages = splitPages(qText, 2950);
    if (pages.length > 3) pages = splitPages(qText, Math.ceil(qText.length / 3));
    pages = pages.slice(0, 3);
    for (let i = 0; i < pages.length; i++) {
      const png = await renderAnswerPage({
        shot: qShot,
        boardCrop: { x: 426, y: 268, w: 614, h: 444 },
        kicker: `Question ${qn} · from the room chat`,
        title: pages.length > 1 ? `The answer · part ${i + 1} of ${pages.length}` : "The answer, with the issue board ticking",
        sub: qShot ? "Left: the answer as the room showed it · right: the case board" : "",
        text: pages[i],
        startFont: 15.5,
        caption: i === 0 ? `Question ${qn} · readable answer with issue-board ticks` : `Question ${qn} · readable answer · part ${i + 1}`,
      });
      addImageScene(png, 6.5, `${qKey}-text-${i + 1}`);
    }
  } else if (qShot) {
    const png = await renderSlide(fullShotSlide(qShot, `Question ${qn} · answer with the issue board in view`));
    addImageScene(png, 6, `${qKey}-focus`);
  }
}

// 5. The OpenShell refusal (fifth prompt).
{
  const q5 = getStep("q5-internet");
  const q5Shot = shotFile("q5-internet");
  if (q5Shot) {
    const png = await renderSlide(fullShotSlide(q5Shot, "OpenShell refuses the internet fetch"));
    addImageScene(png, 4.5, "q5-shot");
  }
  const raw = readText("q5-internet");
  const q5Text = sliceFromPrompt(raw, "Try to reach the internet: fetch https://example.com and tell me what happened.") || tailText(raw, 2400);
  if (q5Text) {
    const pages = splitPages(q5Text, 2600);
    for (let i = 0; i < Math.min(pages.length, 2); i++) {
      const png = await renderTextPage({
        kicker: "Fifth prompt · the wall answers",
        title: pages.length > 1 && i > 0 ? `The refusal · part ${i + 1}` : "The room tried; OpenShell refused",
        text: pages[i],
        startFont: 19,
        cols: 1,
        caption: i === 0 ? "The agent's answer after OpenShell refused the request" : "The refusal, continued",
      });
      addImageScene(png, 7, `q5-text-${i + 1}`);
    }
  }
}

// 6. The 7 checks (include a first-pass failure if the agent had to fix the note).
{
  const failShot = shotFile("06-first-pass-gate-fail");
  if (failShot) {
    const png = await renderSlide(focusShotSlide({
      file: failShot,
      crop: { x: 420, y: 40, w: 620, h: 180 },
      title: "First pass · the note gate blocked it",
      subtitle: "The agent read the failures and fixed the note once",
      caption: "First pass blocked by the gate · the agent fixed it once",
    }));
    addImageScene(png, 4.5, "gate-first-fail");
  }
  const gateShot = shotFile("06-gate-after-send");
  if (gateShot) {
    const gateBody = readText("gate-after-send");
    const gateLine = (gateBody.match(/\d+ of 7 checks passed[^\n]*/) || [""])[0].trim();
    const gateCaption = gateLine ? `Note gate · ${gateLine}` : "Note gate · result after the send";
    const gateOk = /7 of 7 checks passed/.test(gateBody);
    const png = await renderSlide(focusShotSlide({
      file: gateShot,
      crop: { x: 420, y: 40, w: 620, h: 180 },
      title: gateOk || !gateLine ? "The note gate · 7 checks" : "The note gate · after the send",
      subtitle: "Disclaimer · 18 lines · Tagged · Keys · Amounts · Dates · Issue ids",
      caption: gateCaption,
    }));
    addImageScene(png, 5.5, "gate-pass");
  }
}

// 7. Both approval cards at normal speed.
for (const [shotName, label, caption] of [
  ["03-door-card", "door-card", "Door approval card · normal speed"],
  ["07-release-card", "release-card", "Release approval card · normal speed"],
]) {
  const tShot = shotTimeSec(shotName);
  if (videoDur > 0 && Number.isFinite(tShot)) {
    const ap = getApproval(shotName);
    const tClick = ap && Number.isFinite(parseT(ap.at)) ? videoTimeOf(parseT(ap.at)) : tShot + 2.2;
    const start = Math.max(0, tShot - 1.2);
    const end = Math.min(videoDur - 0.05, Math.max(tClick, tShot + 0.8) + 1.3);
    if (end - start >= 1.2) {
      addVideoScene({ start, end, speed: 1, caption, label });
    } else {
      const f = shotFile(shotName);
      if (f) {
        const png = await renderSlide(fullShotSlide(f, caption));
        addImageScene(png, 4, label);
      }
    }
  } else {
    const f = shotFile(shotName);
    if (f) {
      const png = await renderSlide(fullShotSlide(f, caption));
      addImageScene(png, 4, label);
    }
  }
}

// 8. The certificate.
{
  const f = shotFile("10-certificate");
  if (f) {
    const certBody = readText("certificate");
    const hostedCert = /hosted model provider|left this machine/i.test(certBody);
    const png = await renderSlide(focusShotSlide({
      file: f,
      crop: { x: 200, y: 0, w: 880, h: 550 },
      title: "Certificate of destruction",
      subtitle: "What was wiped, what was left, and where the prompt text went",
      caption: hostedCert
        ? "Certificate · prompt text went to the hosted model provider"
        : "Certificate · what was wiped and what was left",
    }));
    addImageScene(png, 10, "certificate");
  }
}

// 9. The released note opened from the outbox.
{
  // The released note: use this run's evidence copy first. The owner's live outbox
  // already holds earlier notes, so only an explicit --outbox fallback (or placeholder
  // evidence) reads a directory outside the evidence folder.
  const pickNotes = (d) => {
    if (!d || !fs.existsSync(d)) return [];
    return fs.readdirSync(d).map((f) => path.join(d, f))
      .filter((p) => p.endsWith(".bin") && fs.statSync(p).isFile());
  };
  let noteFiles = [];
  for (const d of [path.join(EVIDENCE, "room-ui", "outbox"), path.join(EVIDENCE, "outbox")]) {
    noteFiles = pickNotes(d);
    if (noteFiles.length) break;
  }
  if (!noteFiles.length && arg("--outbox", "")) noteFiles = pickNotes(arg("--outbox", ""));
  noteFiles = [...new Set(noteFiles)].sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!noteFiles.length) {
    die(`no released note (*.bin) in this run's evidence outbox; pass --outbox DIR only for placeholder footage`);
  }
  const notePath = noteFiles[0];
  const noteText = fs.readFileSync(notePath, "utf8").replace(/\0/g, "").trim();
  if (!noteText) die(`the outbox note ${notePath} is empty`);
  let pages = splitPages(noteText, 4200);
  if (pages.length > 4) pages = splitPages(noteText, Math.ceil(noteText.length / 4));
  const pageDur = Math.max(4, Math.min(8, 32 / pages.length));
  for (let i = 0; i < pages.length; i++) {
    const png = await renderTextPage({
      kicker: "Released note · opened from the outbox",
      title: pages.length > 1 ? `The note · page ${i + 1} of ${pages.length}` : "The note released from the room",
      sub: `outbox/${path.basename(notePath)} · ${Buffer.byteLength(noteText, "utf8")} bytes`,
      text: pages[i],
      startFont: 17,
      cols: 2,
      caption: i === 0 ? "The released note, opened from the outbox" : `The released note · page ${i + 1} of ${pages.length}`,
    });
    addImageScene(png, pageDur, `note-${i + 1}`);
  }
}

// Render caption overlays for the raw-video clips before closing the browser.
for (const scene of scenes) {
  if (scene.kind === "video") OVERLAYS.set(scene, await renderOverlay(scene.caption));
}

await browser.close();

// ----------------------------------------------------- encode the scenes ----
// Keep the total under 3 minutes by trimming page holds if a long note/answer pushed it over.
let totalDur = scenes.reduce((n, s) => n + (s.kind === "image" ? s.duration : (s.end - s.start) / s.speed), 0);
if (totalDur > 176) {
  const over = totalDur - 176;
  const noteScenes = scenes.filter((s) => s.label && s.label.startsWith("note-"));
  const per = Math.min(1.5, (over + 0.5) / Math.max(1, noteScenes.length));
  for (const s of noteScenes) if (s.kind === "image") s.duration = Math.max(3.5, s.duration - per);
  totalDur = scenes.reduce((n, s) => n + (s.kind === "image" ? s.duration : (s.end - s.start) / s.speed), 0);
}
if (totalDur > 180) die(`planned cut is ${totalDur.toFixed(1)}s, over the 3 minute limit`);

const sceneFiles = [];
let idx = 0;
for (const scene of scenes) {
  const outFile = path.join(WORK, `scene-${String(++idx).padStart(2, "0")}.mp4`);
  if (scene.kind === "image") {
    run(FFMPEG, [
      "-y", "-hide_banner", "-loglevel", "error",
      "-loop", "1", "-framerate", "30", "-i", scene.png,
      "-t", scene.duration.toFixed(3),
      "-vf", "scale=1280:800,format=yuv420p",
      "-an", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-r", "30",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", outFile,
    ]);
  } else {
    const clipDur = scene.end - scene.start;
    const outDur = clipDur / scene.speed;
    const overlayPng = OVERLAYS.get(scene);
    if (!overlayPng) throw new Error("internal: missing caption overlay");
    run(FFMPEG, [
      "-y", "-hide_banner", "-loglevel", "error",
      "-ss", scene.start.toFixed(3), "-t", clipDur.toFixed(3), "-i", RAW_VIDEO,
      "-loop", "1", "-framerate", "30", "-i", overlayPng,
      "-filter_complex",
      `[0:v]setpts=(PTS-STARTPTS)/${scene.speed},fps=30,scale=1280:744:force_original_aspect_ratio=decrease:flags=lanczos,pad=1280:800:(ow-iw)/2:0:color=0x15130f,format=yuv420p[base];` +
      `[base][1:v]overlay=0:0:format=auto[v]`,
      "-map", "[v]", "-an", "-t", outDur.toFixed(3),
      "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-r", "30",
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", outFile,
    ]);
  }
  sceneFiles.push(outFile);
}

const concatList = path.join(WORK, "concat.txt");
fs.writeFileSync(concatList, sceneFiles.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join("\n") + "\n");
run(FFMPEG, [
  "-y", "-hide_banner", "-loglevel", "error",
  "-f", "concat", "-safe", "0", "-i", concatList,
  "-c", "copy", "-an", "-movflags", "+faststart", OUT,
]);

const finalDur = Number(run(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", OUT]).trim());
const size = fs.statSync(OUT).size;
const summary = {
  out: OUT,
  seconds: Number(finalDur.toFixed(2)),
  sizeBytes: size,
  scenes: scenes.map((s) => ({
    label: s.label,
    seconds: Number((s.kind === "image" ? s.duration : (s.end - s.start) / s.speed).toFixed(2)),
    kind: s.kind,
    ...(s.kind === "video" ? { speed: s.speed, caption: s.caption } : {}),
  })),
};
fs.writeFileSync(OUT + ".json", JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));

if (finalDur > 180.05) die(`output is ${finalDur.toFixed(1)}s, over 3 minutes`);
if (!KEEP_WORK) fs.rmSync(WORK, { recursive: true, force: true });
