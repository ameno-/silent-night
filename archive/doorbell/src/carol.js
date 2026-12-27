// "Stille Nacht" (Franz Gruber, 1818, public domain), arranged here for a music box in slow 3/4.
// Written from memory as a plain data table so the owner can correct any note in one place.
//
// A bar is 6 eighth-note units (3/4). Each entry is [midi note, units]. Key of C.
// The bar is later written on a 12-step grid (units x 2), so a cut or a knock can land
// between the carol's notes.

const G4 = 67, A4 = 69, B4 = 71, C5 = 72, D5 = 74, E5 = 76, F5 = 77, E4 = 64, C4 = 60, D4 = 62, F4 = 65;
const GAG = [[G4, 3], [A4, 1], [G4, 2]];
const AA = [[A4, 4], [A4, 2]];
const CBA = [[C5, 3], [B4, 1], [A4, 2]];

export const CAROL = [
  GAG, [[E4, 6]], GAG, [[E4, 6]], //        Si-lent night, ho-ly night
  [[D5, 4], [D5, 2]], [[B4, 6]], //          all is calm
  [[C5, 4], [C5, 2]], [[G4, 6]], //          all is bright
  AA, CBA, GAG, [[E4, 6]], //                round yon vir-gin, mo-ther and child
  AA, CBA, GAG, [[E4, 6]], //                ho-ly in-fant so ten-der and mild
  [[D5, 4], [D5, 2]], [[F5, 3], [D5, 1], [B4, 2]], // sleep in hea-ven-ly
  [[C5, 6]], [[E5, 6]], //                   peace (the high E held)
  [[C5, 3], [G4, 1], [E4, 2]], [[G4, 3], [F4, 1], [D4, 2]], // sleep in heav-en-ly
  [[C4, 6]], [], //                          peace, then a breath before the carol starts again
];

export const CAROL_BARS = CAROL.length; // 24
export const PHRASE_BARS = 4; // the carol is six phrases of four bars

// One chord per bar. root = pitch class, ints = intervals above it (ascending triads, G7 with its seventh).
const C = { root: 0, ints: [0, 4, 7] };
const G = { root: 7, ints: [0, 4, 7] };
const G7 = { root: 7, ints: [0, 4, 7, 10] };
const F = { root: 5, ints: [0, 4, 7] };
export const CHORDS = [
  C, C, C, C, //  1-4
  G, G, C, C, //  5-8
  F, F, C, C, //  9-12
  F, F, C, C, // 13-16
  G7, G7, C, C, // 17-20
  C, G7, C, C, // 21-24
];

/** Chord tones for a bar as MIDI numbers, ascending, with the key lift applied. */
export function chordTones(barIndex, key = 0, octave = 48) {
  const ch = CHORDS[barIndex % CAROL_BARS];
  return ch.ints.map((i) => octave + ch.root + i + key);
}

/** The carol bar as a Walzer bar group on a 12-step grid. cutAt (in steps) truncates it mid-bar. */
export function carolBar(barIndex, key = 0, { lift = 12, cutAt = 12 } = {}) {
  const notes = CAROL[barIndex % CAROL_BARS];
  if (!notes.length) return "[~@12]";
  const out = [];
  let at = 0;
  for (const [m, units] of notes) {
    if (at >= cutAt) break;
    const len = Math.min(units * 2, cutAt - at);
    out.push(`${m + lift + key}@${len}`);
    at += len;
  }
  if (at < 12) out.push(`~@${12 - at}`);
  return `[${out.join(" ")}]`;
}

/** First melody note of a bar (for the held carol while a note awaits release). */
export function firstNote(barIndex, key = 0, lift = 12) {
  const n = CAROL[barIndex % CAROL_BARS][0] ?? CAROL[(barIndex + CAROL_BARS - 1) % CAROL_BARS][0];
  return n[0] + lift + key;
}
