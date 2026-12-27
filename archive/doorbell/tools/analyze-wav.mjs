#!/usr/bin/env node
// Measure a WAV: length, peak, RMS, and per-bar (or per-window) level and spectral centroid.
// usage: analyze-wav.mjs file.wav [barSec=3] [json]
import { readFileSync } from "node:fs";

export function readWav(path) {
  const b = readFileSync(path);
  let p = 12, fmt, data;
  while (p < b.length - 8) {
    const id = b.toString("ascii", p, p + 4), size = b.readUInt32LE(p + 4);
    if (id === "fmt ") fmt = { tag: b.readUInt16LE(p + 8), ch: b.readUInt16LE(p + 10), rate: b.readUInt32LE(p + 12), bits: b.readUInt16LE(p + 22) };
    if (id === "data") data = b.subarray(p + 8, p + 8 + size);
    p += 8 + size + (size & 1);
  }
  const n = data.length / (fmt.bits / 8) / fmt.ch;
  const mono = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < fmt.ch; c++) {
      const o = (i * fmt.ch + c) * (fmt.bits / 8);
      s += fmt.tag === 3 ? data.readFloatLE(o) : fmt.bits === 16 ? data.readInt16LE(o) / 32768 : data.readInt32LE(o) / 2147483648;
    }
    mono[i] = s / fmt.ch;
  }
  return { rate: fmt.rate, ch: fmt.ch, mono };
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len)
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
        const a = i + k, c = i + k + len / 2;
        const xr = re[c] * wr - im[c] * wi, xi = re[c] * wi + im[c] * wr;
        re[c] = re[a] - xr; im[c] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
  }
}

export function windowStats(mono, rate, from, to) {
  const a = Math.floor(from * rate), b = Math.min(mono.length, Math.floor(to * rate));
  let sum = 0, peak = 0;
  for (let i = a; i < b; i++) { sum += mono[i] ** 2; peak = Math.max(peak, Math.abs(mono[i])); }
  const rms = Math.sqrt(sum / Math.max(1, b - a));
  const N = 8192, re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < N && a + i < b; i++) re[i] = mono[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  fft(re, im);
  let num = 0, den = 0, logsum = 0, cnt = 0;
  for (let k = 1; k < N / 2; k++) {
    const m = Math.hypot(re[k], im[k]), f = (k * rate) / N;
    num += f * m; den += m; if (m > 0) { logsum += Math.log(m); cnt++; }
  }
  return { rmsDb: 20 * Math.log10(rms + 1e-9), peakDb: 20 * Math.log10(peak + 1e-9), centroidHz: den ? num / den : 0, flatness: cnt ? Math.exp(logsum / cnt) / (den / cnt) : 0 };
}

if (process.argv[1].endsWith("analyze-wav.mjs")) {
  const [file, barArg = "3", json] = process.argv.slice(2);
  const barSec = Number(barArg);
  const { rate, mono } = readWav(file);
  const dur = mono.length / rate;
  const overall = windowStats(mono, rate, 0, dur);
  const bars = [];
  for (let t = 0; t + 1e-9 < dur; t += barSec) bars.push({ bar: bars.length, ...windowStats(mono, rate, t, Math.min(dur, t + barSec)) });
  if (json) console.log(JSON.stringify({ dur, overall, bars }));
  else {
    console.log(`${file}: ${dur.toFixed(2)} s, ${rate} Hz; peak ${overall.peakDb.toFixed(1)} dBFS, rms ${overall.rmsDb.toFixed(1)} dBFS`);
    for (const b of bars) console.log(`bar ${String(b.bar).padStart(2)}  rms ${b.rmsDb.toFixed(1).padStart(6)} dB  peak ${b.peakDb.toFixed(1).padStart(6)} dB  centroid ${b.centroidHz.toFixed(0).padStart(5)} Hz  flatness ${b.flatness.toFixed(3)}`);
  }
}
