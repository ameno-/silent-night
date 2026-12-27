#!/usr/bin/env node
// Measures the three knocks of one blocked bar: attack time, decay time, spectral centroid,
// peak level, and the level against the carol bars.
// usage: measure-knock.mjs demo-live.wav <blockedBar> [-- carolBar...]   (bar = 3 s; knocks at +2.0, +2.2, +2.4 s)
import { readWav, windowStats } from "./analyze-wav.mjs";
const [file, bar, ...rest] = process.argv.slice(2);
const carol = rest.includes("--") ? rest.slice(rest.indexOf("--") + 1).map(Number) : [0, 1, 2];
const { rate, mono } = readWav(file);
const db = (x) => 20 * Math.log10(x + 1e-9);
const env = (a, b, win = Math.round(rate * 0.0005)) => {
  const out = [];
  for (let i = a; i < b; i += win) { let m = 0; for (let j = i; j < Math.min(b, i + win); j++) m = Math.max(m, Math.abs(mono[j])); out.push(m); }
  return { out, win };
};
const start = Number(bar) * 3;
const rows = [];
for (const off of [2.0, 2.2, 2.4]) {
  const a = Math.round((start + off - 0.01) * rate), b = a + Math.round(0.19 * rate);
  const { out, win } = env(a, b);
  const peak = Math.max(...out), pi = out.indexOf(Math.max(...out));
  const first10 = out.findIndex((v) => v >= 0.1 * peak), first90 = out.findIndex((v) => v >= 0.9 * peak);
  let last = pi; for (let i = pi; i < out.length; i++) if (out[i] >= peak * 0.1) last = i;
  const ms = (n) => ((n * win) / rate) * 1000;
  const st = windowStats(mono, rate, start + off, start + off + 0.15);
  rows.push({ off, peak: db(peak), attack: ms(first90 - first10), decay20: ms(last - pi), centroid: st.centroidHz, rms: st.rmsDb });
}
for (const r of rows) console.log(`knock @+${r.off.toFixed(1)}s  peak ${r.peak.toFixed(1)} dBFS  attack(10-90%) ${r.attack.toFixed(1)} ms  decay(to -20 dB) ${r.decay20.toFixed(0)} ms  centroid ${Math.round(r.centroid)} Hz  rms(150ms) ${r.rms.toFixed(1)} dB`);
const cs = carol.map((c) => windowStats(mono, rate, c * 3, c * 3 + 3));
const cp = Math.max(...cs.map((c) => c.peakDb));
console.log(`carol bars ${carol}: peak ${cp.toFixed(1)} dBFS, rms ${(cs.reduce((s, c) => s + c.rmsDb, 0) / cs.length).toFixed(1)} dB, centroid ${Math.round(cs.reduce((s, c) => s + c.centroidHz, 0) / cs.length)} Hz`);
console.log(`knock peak vs carol peak: ${(rows[0].peak - cp).toFixed(1)} dB; knock rms vs carol rms: ${(rows[0].rms - cs.reduce((s, c) => s + c.rmsDb, 0) / cs.length).toFixed(1)} dB`);
const sil = (a, b) => windowStats(mono, rate, start + a, start + b);
console.log(`gap before knocks (1.85-1.98s) peak ${sil(1.85, 1.98).peakDb.toFixed(1)} dB; after (2.65-2.95s) peak ${sil(2.65, 2.95).peakDb.toFixed(1)} dB`);
// Energy by band in the first knock's first 150 ms: body (80-200 Hz), wood (300-600 Hz), the rest up to 8 kHz.
{
  const a = Math.round((start + 2.0) * rate), n = Math.round(0.15 * rate);
  const bands = { "body 80-200": [80, 200], "wood 300-600": [300, 600], "above 600": [600, 8000] };
  const e = Object.fromEntries(Object.keys(bands).map((k) => [k, 0]));
  for (let f = 50; f < 8000; f += f < 1000 ? 10 : 50) {
    let re = 0, im = 0;
    for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n), x = mono[a + i] * w; re += x * Math.cos((2 * Math.PI * f * i) / rate); im -= x * Math.sin((2 * Math.PI * f * i) / rate); }
    for (const [k, [lo, hi]] of Object.entries(bands)) if (f >= lo && f < hi) e[k] += (re * re + im * im) * (f < 1000 ? 10 : 50);
  }
  const tot = Object.values(e).reduce((s, v) => s + v, 0);
  console.log("first knock band level vs body: " + Object.entries(e).map(([k, v]) => `${k} Hz ${(10 * Math.log10(v / e["body 80-200"])).toFixed(1)} dB`).join(", "));
}
