// node tools/render-live.mjs tuples.json out.wav
// Renders a recorded session's tuple list at live tempo (one 3 s bar per bar of the session).
// Quiet stretches longer than MAX_GAP bars are shortened to MAX_GAP (the carol just keeps playing),
// so a session that sat idle for an hour does not render as an hour of music box.
const MAX_GAP = 8;
import { readFileSync } from "node:fs";
import { liveSource } from "../src/session.js";
import { renderWav } from "../src/render.js";

const [file, out] = process.argv.slice(2);
const raw = JSON.parse(readFileSync(file, "utf8"));
const map = new Map();
let prev = -1, shift = 0;
for (const b of [...new Set(raw.map((t) => t[0]))].sort((a, c) => a - c)) {
  if (b - prev - 1 > MAX_GAP) shift += b - prev - 1 - MAX_GAP;
  map.set(b, b - shift);
  prev = b;
}
const tuples = raw.map((t) => [map.get(t[0]), ...t.slice(1)]);
const nBars = Math.max(0, ...tuples.map((t) => t[0])) + 1;
renderWav(liveSource(tuples, nBars), out, { tail: 3 });
console.log(`${nBars} bars -> ${out}`);
