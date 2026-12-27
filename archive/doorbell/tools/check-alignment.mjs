#!/usr/bin/env node
// Measures a composed session.mp4: for each knock heard in its audio, when did the page's status in the same video
// turn red ("Something tried to leave")? Both times come from the finished file, not from the recorder's own notes.
//   node tools/check-alignment.mjs DIR [path/to/ffmpeg] [--video cut.mp4]     (a cut file made with compose-video --cut works too)
//   exits 1 if any knock is more than one bar from its status
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { readWav } from "./analyze-wav.mjs";

const argv = process.argv.slice(2);
const vi = argv.indexOf("--video");
const videoFile = vi >= 0 ? argv.splice(vi, 2)[1] : undefined;
const [dir, ffmpegArg] = argv;
const ffmpeg = ffmpegArg || process.env.SILENT_NIGHT_FFMPEG || "ffmpeg";
const { barMs } = JSON.parse(readFileSync(join(dir, "align.json"), "utf8"));
const mp4 = videoFile ? join(dir, videoFile) : join(dir, "session.mp4");

// Audio: groups of three loud hits 0.2 s apart.
const wavFile = join(mkdtempSync(join(tmpdir(), "sn-align-")), "a.wav");
execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-i", mp4, "-vn", "-ac", "1", "-ar", "22050", "-c:a", "pcm_s16le", wavFile]);
const { rate, mono } = readWav(wavFile);
const win = Math.round(rate * 0.002);
const env = [];
for (let i = 0; i + win <= mono.length; i += win) { let m = 0; for (let j = i; j < i + win; j++) m = Math.max(m, Math.abs(mono[j])); env.push(20 * Math.log10(m + 1e-9)); }
const peakNear = (t) => Math.max(...env.slice(Math.max(0, Math.round((t - 0.04) * rate / win)), Math.round((t + 0.04) * rate / win)));
const knocks = [];
for (let i = 50; i < env.length; i++) {
  const t = (i * win) / rate;
  // a knock group: three loud hits 0.2 s apart, each separated by a clear dip (the carol's notes do not dip like that)
  if (env[i] > -6 && env[i - 1] <= -6 && peakNear(t + 0.2) > -6 && peakNear(t + 0.4) > -6 && peakNear(t + 0.1) < -9 && peakNear(t + 0.3) < -9) { knocks.push(t); i += Math.round(1.0 * rate / win); }
}

// Video: the knock status is the only red text on that row.
// the status line of the live page: the right-hand column (x 1280), the row where the headline sits (the room and the event lines have red too)
const fps = 10, w = 640, h = 44, cx = 1280, cy = 468;
const reds = [];
await new Promise((ok, fail) => {
  const p = spawn(ffmpeg, ["-loglevel", "error", "-i", mp4, "-an", "-vf", `fps=${fps},crop=${w}:${h}:${cx}:${cy}`, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  let buf = Buffer.alloc(0);
  p.stdout.on("data", (c) => {
    buf = Buffer.concat([buf, c]);
    while (buf.length >= w * h * 3) {
      let n = 0;
      for (let i = 0; i < w * h * 3; i += 3) if (buf[i] > 225 && buf[i + 1] > 105 && buf[i + 1] < 165 && buf[i + 2] > 95 && buf[i + 2] < 150) n++;
      reds.push(n > 100);
      buf = buf.subarray(w * h * 3);
    }
  });
  p.on("close", ok); p.on("error", fail);
});
const redStarts = reds.flatMap((r, i) => (r && !reds[i - 1] ? [i / fps] : []));
const redEnds = reds.flatMap((r, i) => (r && !reds[i + 1] ? [(i + 1) / fps] : []));

console.log(`audio: ${knocks.length} knock group(s) at ${knocks.map((k) => k.toFixed(2)).join(", ")} s; video: red status starts at ${redStarts.map((k) => k.toFixed(1)).join(", ")} s`);
let bad = knocks.length === 0 || redStarts.length === 0;
let lastRun = -1; // knocks in a run of back-to-back blocked bars keep one red status; only the run's first knock is timed against its start
for (const k of knocks) {
  const r = redStarts.map((st, j) => j).reverse().find((j) => redStarts[j] <= k + 0.3);
  const s = redStarts[r], d = k - s;
  const first = r !== lastRun, inside = r !== undefined && k <= redEnds[r] + 0.3;
  const ok = inside && d >= -0.3 && (!first || d < barMs / 1000);
  lastRun = r;
  if (!ok) bad = true;
  console.log(`knock at ${k.toFixed(2)} s: status turned red ${s?.toFixed(1)} s, knock ${d.toFixed(2)} s later (${ok ? (first ? "within one bar" : "same red run as the knock before") : "OUTSIDE"})`);
}
process.exit(bad ? 1 : 0);
