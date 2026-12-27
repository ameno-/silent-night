// Renders the pictures of a cut as PNG files with headless Chromium (the static ffmpeg has no drawtext).
// Size matches the composed video: 1920x1080. The chat is 1280x720 top left, the live page 640x720 to its right,
// and the band (y 720 to 1080) is ours: captions on its upper part, the score strip under them.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { KINDS, stripGeom } from "./cut-lib.mjs";

const require = createRequire(new URL("../vendor/walzer/", import.meta.url));
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const base = "html,body{margin:0;width:1920px;height:1080px;background:transparent;font-family:'DejaVu Sans',Helvetica,Arial,sans-serif;position:relative;overflow:hidden}";
const STRIP = { y: 955, h: 48 };
export const bandBg = "#0a0f1d";

const legend = (y, size = 20) => `<div style="position:absolute;left:60px;top:${y}px;display:flex;gap:30px;font-size:${size}px;color:#aab2c5">${KINDS.map((k) => `<span><i style="display:inline-block;width:${size}px;height:${size}px;background:${k.color};margin-right:9px;vertical-align:-3px"></i>${k.label}</span>`).join("")}</div>`;
const slots = (n, y, h, kinds) => stripGeom(n).map((g, i) => `<div style="position:absolute;left:${g.x}px;top:${y}px;width:${g.w}px;height:${h}px;background:${kinds ? KINDS.find((k) => k.id === kinds[i]).color : "#18203a"}"></div>`).join("");

/** The band, with the empty slots of the strip; the cells are filled in by the video as bars play. */
export const bandHtml = (n) => `<style>${base}</style>
  <div style="position:absolute;left:0;top:720px;width:1920px;height:360px;background:${bandBg};border-top:2px solid #1d2742"></div>
  <div style="position:absolute;left:60px;top:922px;font-size:19px;color:#6f7a92;letter-spacing:.04em">THE SCORE, ONE CELL PER BAR SHOWN</div>
  ${slots(n, STRIP.y, STRIP.h)}${legend(1030)}`;
export const stripBox = (i, n) => ({ ...stripGeom(n)[i], y: STRIP.y, h: STRIP.h });

export const captionHtml = (text) => `<style>${base}</style>
  <div style="position:absolute;left:60px;right:60px;top:738px;height:170px;display:flex;align-items:center;justify-content:center;text-align:center;color:#f4f1e8;font-size:46px;line-height:1.25">${esc(text).replace(/\n/g, "<br>")}</div>`;

export const skipHtml = () => `<style>${base}</style>
  <div style="position:absolute;top:14px;left:1060px;padding:5px 14px;border-radius:14px;background:rgba(10,14,25,.82);border:1px solid #c9b37e;color:#e6c98a;font-size:17px;letter-spacing:.04em">&raquo; time skipped</div>`;

const cardBase = `${base} body{background:#0d1321;color:#e8e6df;font-family:Georgia,serif}`;
export const titleHtml = ({ text, line }) => `<style>${cardBase}</style>
  <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
  <div style="font-size:96px;letter-spacing:.06em">${esc(text)}</div>
  <div style="font-size:34px;color:#c9b37e;margin-top:34px;max-width:1500px;text-align:center;line-height:1.4">${esc(line)}</div></div>`;

/** The closing card: the whole strip at a glance, then the verify text. */
export const cardHtml = ({ title, text, kinds }) => `<style>${cardBase}</style>
  <div style="position:absolute;left:0;right:0;top:90px;text-align:center"><div style="font-size:64px;letter-spacing:.05em">Silent Night</div>
  <div style="font-size:30px;color:#c9b37e;margin-top:10px">${esc(title)}</div></div>
  <div style="position:absolute;left:60px;top:330px;font-size:22px;color:#6f7a92;letter-spacing:.04em">THE KEPT BARS, ONE CELL EACH</div>
  ${slots(kinds.length, 370, 110, kinds)}${legend(505, 24)}
  <pre style="position:absolute;left:60px;right:60px;top:600px;margin:0;white-space:pre-wrap;overflow-wrap:break-word;font:30px/1.5 'DejaVu Sans Mono',monospace;color:#9fd3a8">${esc(text)}</pre>`;

/** jobs: [{ html, file, opaque? }] */
export async function renderPngs(jobs) {
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ["--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const j of jobs) {
    await page.setContent(j.html);
    writeFileSync(j.file, await page.screenshot({ omitBackground: !j.opaque }));
  }
  await browser.close();
}
