#!/usr/bin/env node
// out/knock-only.wav: the first-version marimba knock, a pause, then the current fist-on-wood
// knock, so the two can be compared by ear. usage: node tools/knock-only.mjs [out/knock-only.wav]
import { songSource, TRACKS } from "../src/song.js";
import { planBar, initialState } from "../src/plan.js";
import { renderWav } from "../src/render.js";

const out = process.argv[2] ?? new URL("../out/knock-only.wav", import.meta.url).pathname;
// The first version: three marimba notes (curl's pitch) at 1.75, 2.25 and 2.75 s of a 3 s bar.
const tracks = { ...TRACKS, knockOld: { kind: "note", chain: `.sound("marimba").gain({G}).release(0.15)` } };
const old = { layers: { knockOld: { n: "[~@7 48@1 ~@1 48@1 ~@1 48@1]", g: 1.5 } } };
const fresh = planBar(initialState(), [[0, "blocked", 1, "curl"]]);
const keep = Object.fromEntries(Object.entries(fresh.layers).filter(([k]) => k.startsWith("knock")));
renderWav(songSource([old, { layers: keep }], { tracks, title: "knock comparison" }), out, { tail: 0.6 });
console.log("wrote", out);
