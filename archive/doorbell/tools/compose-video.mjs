#!/usr/bin/env node
// Builds one 1920x1080 video from a recording made by tools/record-session.mjs: the chat screen (1280x720) top left, the
// live page (640x720) to its right, and the session's music rendered offline from the tuples, lined up to the same clock.
// The bottom 360 rows are a band that belongs to the film: captions and the score strip (cut mode only).
//   node tools/compose-video.mjs DIR [path/to/ffmpeg]      writes DIR/session.mp4, DIR/music.wav, DIR/align.json
//   node tools/compose-video.mjs DIR [ffmpeg] --cut cuts.json [--out FILE]
//        keeps only the bar ranges in cuts.json (see tools/cut-lib.mjs), music re-rendered from them; default FILE DIR/cut.mp4
// Clock: bar i of the music starts when the page showed bar i's status (the status and the sound change together).
import { readFileSync, writeFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { liveSource } from "../src/session.js";
import { renderWav } from "../src/render.js";
import { planCut, cutTuples, barKinds, KINDS } from "./cut-lib.mjs";
import { renderPngs, bandHtml, stripBox, captionHtml, skipHtml, titleHtml, cardHtml } from "./overlay-png.mjs";

const argv = process.argv.slice(2);
const flag = (n) => (argv.includes(`--${n}`) ? argv.splice(argv.indexOf(`--${n}`), 2)[1] : undefined);
const cutFile = flag("cut"), outFlag = flag("out");
const [dir, ffmpegArg] = argv;
if (!dir) { console.error("usage: compose-video.mjs DIR [ffmpeg] [--cut cuts.json --out FILE]"); process.exit(2); }
const ffmpeg = ffmpegArg || process.env.SILENT_NIGHT_FFMPEG || "ffmpeg";
const session = JSON.parse(readFileSync(join(dir, "session.json"), "utf8"));
const frames = readFileSync(join(dir, "frames.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// Music: every bar from 0, as it sounded live.
const tuples = frames.flatMap((f) => f.tuples);
const nBars = Math.max(...frames.map((f) => f.bar)) + 1;
renderWav(liveSource(tuples, nBars), join(dir, "music.wav"), { tail: 3 });

// Where bar 0 of the music sits on the wall clock: the page's own record of when it showed each bar.
const shown = session.status.filter((s) => s.bar !== null);
if (!shown.length) throw new Error("the page never showed a frame; nothing to line the music up with");
const origins = shown.map((s) => s.t - s.bar * session.barMs);
const originWall = median(origins);
const spread = Math.max(...origins.map((o) => Math.abs(o - originWall)));

const chatStart = existsSync(join(dir, "chat-start.txt")) ? Number(readFileSync(join(dir, "chat-start.txt"), "utf8")) : session.pageStart;
const E = Math.min(chatStart, session.pageStart);
const audioAt = (originWall - E) / 1000; // seconds into the video where music bar 0 starts (negative: it began before recording)
const barS = session.barMs / 1000;
const chat = join(dir, "chat.webm"), page = join(dir, "page.webm");
const offsets = ["-itsoffset", String((chatStart - E) / 1000), "-i", chat, "-itsoffset", String((session.pageStart - E) / 1000), "-i", page];

// Both screens on the dark canvas: the chat top left, the page to its right (letterboxed if it was recorded another size).
const screens = (end) => `color=c=0x0d1321:s=1920x1080:r=25[bg];[0:v]fps=25,scale=1280:720[c];[1:v]fps=25,scale=640:720:force_original_aspect_ratio=decrease,pad=640:720:(ow-iw)/2:(oh-ih)/2:color=0x0d1321[p];[bg][c]overlay=0:0:shortest=0:eof_action=pass[t];[t][p]overlay=1280:0:eof_action=pass,trim=end=${end},setpts=PTS-STARTPTS`;
const run = (args) => execFileSync(ffmpeg, ["-y", "-loglevel", "error", ...args]);

if (cutFile) await composeCut();
else {
  const afilter = audioAt >= 0 ? `adelay=${Math.round(audioAt * 1000)}:all=1` : `atrim=start=${-audioAt},asetpts=PTS-STARTPTS`;
  const total = Math.max(0, audioAt) + nBars * barS + 3;
  run([...offsets, "-i", join(dir, "music.wav"), "-filter_complex", `${screens(total)}[v];[2:a]${afilter}[a]`, "-map", "[v]", "-map", "[a]", "-t", String(total), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", join(dir, "session.mp4")]);
  writeFileSync(join(dir, "align.json"), JSON.stringify({ barMs: session.barMs, bars: nBars, musicBar0AtVideoSec: audioAt, originSpreadMs: spread }, null, 1) + "\n");
  console.log(`session.mp4 written; music bar 0 at ${audioAt.toFixed(2)} s; page-clock spread across the session ${Math.round(spread)} ms`);
}

async function composeCut() {
  const cuts = JSON.parse(readFileSync(cutFile, "utf8"));
  const { ranges, nKept } = planCut(cuts, nBars);
  const out = outFlag ?? join(dir, "cut.mp4");
  const work = mkdtempSync(join(tmpdir(), "sn-cut-"));
  const title = cuts.title, titleBars = title ? title.bars ?? 2 : 0, titleS = titleBars * barS;
  const card = cuts.card, cardS = card ? card.seconds ?? 8 : 0;

  // Music: the title's bars are the plain carol, then only the kept bars, renumbered.
  const kept = cutTuples(tuples, ranges).map((t) => [t[0] + titleBars, ...t.slice(1)]);
  const musicFile = join(work, "music-cut.wav");
  renderWav(liveSource(kept, nKept + titleBars), musicFile, { tail: 3 });

  // The score strip: one kind per kept bar, from the tuples only.
  const kinds = barKinds(tuples, nBars);
  const cutKinds = ranges.flatMap((r) => kinds.slice(r.from, r.to + 1));
  const colorOf = Object.fromEntries(KINDS.map((k) => [k.id, k.color.replace("#", "0x")]));

  const jobs = [{ html: skipHtml(), file: join(work, "skip.png") }, { html: bandHtml(nKept), file: join(work, "band.png") }];
  ranges.forEach((r, i) => { if (r.caption) jobs.push({ html: captionHtml(r.caption), file: join(work, `cap${i}.png`) }); });
  if (title) jobs.push({ html: titleHtml(title), file: join(work, "title.png"), opaque: true });
  const verifyText = card ? (card.file ? readFileSync(join(dir, card.file), "utf8").trim() : card.text ?? "") : "";
  if (card) jobs.push({ html: cardHtml({ title: card.title ?? "", text: verifyText, kinds: cutKinds }), file: join(work, "card.png"), opaque: true });
  await renderPngs(jobs);

  // Everything is cut in separate passes: concat would otherwise hold every later stretch of 1080p frames in memory while an earlier one plays.
  const contentS = nKept * barS, total = titleS + contentS + cardS;
  const png = (file, secs) => ["-loop", "1", "-framerate", "25", "-t", String(secs), "-i", file];
  const enc = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "25", "-crf", "14", "-preset", "veryfast"];
  const SKIP_S = 1.8, clips = [];
  ranges.forEach((r, i) => {
    const t0 = audioAt + r.from * barS;
    if (t0 < 0) throw new Error(`bar ${r.from} is before the recording started`);
    const clip = join(work, `clip${i}.mp4`);
    const src = ["-ss", String(t0), "-t", String(r.bars * barS), "-i", join(dir, "session.mp4")];
    if (r.skippedBefore) run([...src, ...png(join(work, "skip.png"), SKIP_S), "-filter_complex", "[0:v]setpts=PTS-STARTPTS[a];[a][1:v]overlay=eof_action=pass,format=yuv420p[v]", "-map", "[v]", "-t", String(r.bars * barS), ...enc, clip]);
    else run([...src, "-an", "-vf", "setpts=PTS-STARTPTS,format=yuv420p", ...enc, clip]);
    clips.push(clip);
  });
  const concatList = (files, file) => { writeFileSync(file, files.map((x) => `file '${x}'`).join("\n") + "\n"); return file; };
  const body = join(work, "body.mp4");
  run(["-f", "concat", "-safe", "0", "-i", concatList(clips, join(work, "body.txt")), "-c", "copy", body]);

  // Band, captions (large type, upper part of the band), then the strip cells filling in bar by bar.
  // Band and captions are single frames the overlay holds; looping them would decode the whole film length ahead of use.
  const inputs = ["-i", body, "-i", join(work, "band.png")];
  const f = ["[0:v][1:v]overlay=0:0[w0]"];
  let cur = "[w0]", n = 2;
  ranges.forEach((r, i) => {
    if (!r.caption) return;
    inputs.push("-i", join(work, `cap${i}.png`));
    f.push(`${cur}[${n}:v]overlay=0:0:enable='between(t,${r.start * barS},${(r.start + r.bars) * barS - 0.001})'[w${i + 1}]`);
    cur = `[w${i + 1}]`; n++;
  });
  const cells = cutKinds.map((k, i) => { const b = stripBox(i, nKept); return `drawbox=x=${b.x}:y=${b.y}:w=${b.w}:h=${b.h}:color=${colorOf[k]}:t=fill:enable='gte(t,${i * barS})'`; });
  f.push(`${cur}${cells.join(",")},format=yuv420p,setsar=1[content]`);
  const contentMp4 = join(work, "content.mp4");
  run([...inputs, "-filter_complex", f.join(";"), "-map", "[content]", ...enc, contentMp4]);

  const still = (file, secs, name) => { const o = join(work, name); run([...png(file, secs), "-vf", "fps=25,scale=1920:1080,format=yuv420p,setsar=1", ...enc, o]); return o; };
  const parts = [];
  if (title) parts.push(still(join(work, "title.png"), titleS, "title.mp4"));
  parts.push(contentMp4);
  if (card) parts.push(still(join(work, "card.png"), cardS, "card.mp4"));
  run(["-f", "concat", "-safe", "0", "-i", concatList(parts, join(work, "all.txt")), "-i", musicFile, "-map", "0:v", "-map", "1:a", "-af", `apad=whole_dur=${total}`, "-t", String(total), "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", out]);
  writeFileSync(out.replace(/\.mp4$/, "") + ".cut.json", JSON.stringify({ barMs: session.barMs, titleBars, keptBars: nKept, seconds: total, ranges: ranges.map(({ from, to, start, caption }) => ({ from, to, startsAtBar: start + titleBars, caption })) }, null, 1) + "\n");
  console.log(`${out} written: ${nKept} bars kept of ${nBars}, ${total.toFixed(1)} s (${titleS} s title + ${contentS.toFixed(1)} s of session${card ? ` + ${cardS} s card` : ""})`);
}
