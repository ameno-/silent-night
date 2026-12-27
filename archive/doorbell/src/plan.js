// The planner turns each bar's tuples into what that bar sounds like.
//
//   planBar(state, tuples) -> { state, layers, used }
//
// layers: { trackName: { n: "<one bar as a Walzer group>", g: gain } }
// Every pitch is taken from the chord of the bar being played, so events are consonant by
// construction. Only "blocked" breaks that rule, on purpose.
//
// The same function drives the live page, the live demo render and the receipt, so all three
// sound like one instrument.

import { CAROL_BARS, PHRASE_BARS, carolBar, chordTones, firstNote } from "./carol.js";

export const KEY_LIFT = 2; // door open: the key lifts a whole step
export const initialState = () => ({ cursor: 0, key: 0, bells: false, ended: false });

// Loudness by count (1..3). Choir swells grow; knocks grow.
export const MODEL_GAIN = [0.22, 0.38, 0.6];
export const KNOCK_GAIN = [3.1, 3.6, 4.2];
// The knock is a fist on a wooden door, not a note. The program shows only as the door's body
// resonance: the low thud sits a semitone apart per program (82 to 98 Hz). Fixed list, no content.
export const KNOCK_NOTE = { python3: 40, curl: 41, node: 42, "a program": 43 };
// A knock bar is written on a 30-step grid (100 ms a step): the cluster at 1.5 s, three knocks
// 200 ms apart from 2.0 s, and silence around them. The first knock is accented (song.js).
export const KNOCK_GRID = { cluster: "[~@15 {C}@3 ~@12]", hits: "[~@20 {K}@2 {K}@2 {K}@2 ~@4]" };

// place([[at, len, body], ...]) -> "[~@a body@len ...]" filling exactly 12 steps.
function place(items) {
  const out = [];
  let at = 0;
  for (const [start, len, body] of items) {
    if (start > at) out.push(`~@${start - at}`);
    out.push(`${body}@${len}`);
    at = start + len;
  }
  if (at < 12) out.push(`~@${12 - at}`);
  return `[${out.join(" ")}]`;
}
const stack = (notes) => `[${notes.join(",")}]`;

export function planBar(state, tuples) {
  if (state.ended) return { state, layers: {}, used: null };
  const find = (c) => tuples.find((t) => t[1] === c);
  const count = (c) => find(c)?.[2] ?? 0;
  const s = { ...state };
  const layers = {};
  const idx = s.cursor;

  // Door state first, so every branch below (and the decoder) sees it.
  if (find("door_close")) {
    s.bells = false;
    s.key = 0;
  } else if (find("door_open")) {
    s.bells = true;
    s.key = KEY_LIFT;
  }
  const key = s.key;

  if (find("end")) {
    // The final cadence: IV to I on a music box and a choir, then silence for every later bar.
    layers.endBox = { n: `[${stack([65, 69, 72])}@6 ${stack([72, 76, 79, 84])}@6]`, g: 1.0 };
    layers.endChoir = { n: `[${stack([53, 57, 60])}@6 ${stack([48, 52, 55])}@6]`, g: 0.5 };
    s.ended = true;
  } else if (find("blocked")) {
    // A denied request: the carol is cut mid-bar, a minor-second cluster, three knocks, and the
    // phrase starts again from its first bar.
    const blocked = find("blocked");
    const prog = blocked[3] ?? "a program";
    layers.boxCut = { n: carolBar(idx, key, { cutAt: 6 }), g: 1.8 };
    const base = 60 + chordTones(idx, key, 0)[0];
    layers.cluster = { n: KNOCK_GRID.cluster.replace("{C}", stack([base, base + 1, base + 12, base + 13])), g: 0.8 };
    const k = KNOCK_NOTE[prog] ?? KNOCK_NOTE["a program"];
    const g = KNOCK_GAIN[blocked[2] - 1];
    layers.knockThud = { n: KNOCK_GRID.hits.replaceAll("{K}", k), g };
    layers.knockWood = { n: KNOCK_GRID.hits.replaceAll("{K}", "white"), g: g * 3.5 };
    layers.knockClick = { n: KNOCK_GRID.hits.replaceAll("{K}", "white"), g: g * 0.8 };
    s.cursor = idx - (idx % PHRASE_BARS);
  } else if (find("waiting")) {
    // The carol holds: one soft note, a pad under it, and a doorbell once per bar.
    layers.box = { n: `[${firstNote(idx, key)}@12]`, g: 0.8 };
    layers.hold = { n: stack(chordTones(idx, key, 48)), g: 0.2 };
    const t = chordTones(idx, key, 72);
    layers.doorbell = { n: place([[0, 4, t[1]], [4, 8, t[0]]]), g: 0.3 };
  } else if (find("door_close")) {
    // Bells stop, a cadence (V7 to I) hands the room back to the music box.
    layers.cadence = { n: "[79@2 83@2 86@2 89@2 " + stack([84, 88, 91]) + "@4]", g: 1.2 };
  } else {
    layers.box = { n: carolBar(idx, key), g: 1.8 };
    s.cursor = (idx + 1) % CAROL_BARS;
  }
  // A bar that is both waiting and closing, or waiting and blocked, still carries every mark.
  if (find("waiting") && !layers.doorbell) {
    const t = chordTones(idx, key, 72);
    layers.doorbell = { n: place([[0, 4, t[1]], [4, 8, t[0]]]), g: 0.3 };
  }
  if (find("door_close") && !layers.cadence) layers.cadence = { n: "[79@2 83@2 86@2 89@2 " + stack([84, 88, 91]) + "@4]", g: 1.2 };

  const mc = count("model");
  if (mc) layers.choir = { n: stack(chordTones(idx, key, 48)), g: MODEL_GAIN[mc - 1] };

  const ac = count("activity");
  if (ac) {
    const t = chordTones(idx, key, 72);
    const at = [[6], [4, 8], [2, 6, 10]][ac - 1];
    layers.celesta = { n: place(at.map((p, i) => [p, 2, t[i % t.length]])), g: 0.9 };
  }

  if (count("door_cross")) {
    const t = chordTones(idx, key, 60);
    layers.cross = { n: `[${t[2] + 12}@12]`, g: 0.7 };
  }

  if (s.bells && !s.ended) layers[find("door_open") ? "bellsEnter" : "bellsKeep"] = { n: "[shaker ~ shaker shaker ~ shaker]", g: 0.1 };
  else if (find("door_open")) layers.bellsEnter = { n: "[shaker ~ shaker shaker ~ shaker]", g: 0.1 };

  return { state: s, layers, used: idx };
}

/** Plan a whole list of per-bar tuple lists. */
export function planAll(barTuples) {
  let state = initialState();
  const bars = [];
  for (const tuples of barTuples) {
    const r = planBar(state, tuples);
    state = r.state;
    bars.push(r);
  }
  return bars;
}
