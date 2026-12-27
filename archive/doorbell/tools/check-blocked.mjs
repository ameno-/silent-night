#!/usr/bin/env node
// Does the blocked passage differ clearly from the carol? Compares, for each blocked bar of the
// demo, the cut-and-knock half (1.5-3 s of the bar) with whole carol bars.
// usage: check-blocked.mjs demo-live.wav <blockedBar>... [-- carolBar...]
import { readWav, windowStats } from "./analyze-wav.mjs";
const [file, ...rest] = process.argv.slice(2);
const sep = rest.indexOf("--");
const blocked = rest.slice(0, sep < 0 ? undefined : sep).map(Number);
const carol = sep < 0 ? [0, 1, 2] : rest.slice(sep + 1).map(Number);
const { rate, mono } = readWav(file);
const w = (bar, a, b) => windowStats(mono, rate, bar * 3 + a, bar * 3 + b);
const avg = (xs, k) => xs.reduce((s, x) => s + x[k], 0) / xs.length;
const c = carol.map((b) => w(b, 0, 3)); // whole carol bars
console.log(`carol bars ${carol}: rms ${avg(c, "rmsDb").toFixed(1)} dB, peak ${avg(c, "peakDb").toFixed(1)} dB, centroid ${avg(c, "centroidHz").toFixed(0)} Hz`);
let ok = true;
for (const b of blocked) {
  const first = w(b, 0, 1.5), second = w(b, 1.5, 3);
  const d = second.rmsDb - avg(c, "rmsDb"), dp = second.peakDb - avg(c, "peakDb");
  console.log(`blocked bar ${b}: first half rms ${first.rmsDb.toFixed(1)} dB | knock half rms ${second.rmsDb.toFixed(1)} dB (${d >= 0 ? "+" : ""}${d.toFixed(1)} vs carol), peak ${second.peakDb.toFixed(1)} dB, centroid ${second.centroidHz.toFixed(0)} Hz`);
  if (d < 6) ok = false;
}
console.log(ok ? "OK: knock half is at least 6 dB louder than the carol" : "WEAK: a blocked bar is less than 6 dB above the carol");
process.exit(ok ? 0 : 1);
