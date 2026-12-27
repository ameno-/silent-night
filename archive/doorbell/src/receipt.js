// The receipt: the session squeezed to at most ~60 s, one bar per stretch of activity, written
// as a Walzer score that holds no content, plus a decoder that reads the score back into the
// tuple list and checks its SHA-256.
import { createHash } from "node:crypto";
import { evaluate, compileProgram } from "walzerjs";
import { CLASSES, compareTuples } from "./reducer.js";
import { planAll, MODEL_GAIN, KNOCK_GAIN, KNOCK_NOTE } from "./plan.js";
import { songSource } from "./song.js";
import { groupBars } from "./demo-session.js";

export const RECEIPT_MAX_SECONDS = 60;
export const RECEIPT_BAR_SEC = 2;
const COUNTED = new Set(["model", "activity", "blocked"]); // classes whose count is audible

const keyOf = (tuples) => tuples.map((t) => `${t[1]}|${t[3] ?? ""}`).join(",");

/**
 * Session tuples -> receipt tuples [receiptBar, class, count(, program)].
 * A stretch is a run of consecutive bars with the same set of classes (and programs); idle bars
 * are dropped and neighbouring identical stretches merge. Counts add up (capped at 3) for the
 * classes whose count is audible and are 1 for the rest.
 */
export function compress(tuples) {
  const bars = groupBars(tuples).filter((b) => b.length);
  const stretches = [];
  for (const b of bars) {
    const last = stretches[stretches.length - 1];
    if (last && keyOf(last.tuples) === keyOf(b) && !b.some((t) => t[1] === "end")) {
      last.tuples = last.tuples.map((t, i) => [t[0], t[1], COUNTED.has(t[1]) ? Math.min(3, t[2] + b[i][2]) : 1, ...(t[3] ? [t[3]] : [])]);
    } else stretches.push({ tuples: b.map((t) => [...t]) });
  }
  // Beyond 120 stretches (a bar can shrink to 0.5 s) keep the first 119 and the last one.
  const kept = stretches.length > 120 ? [...stretches.slice(0, 119), stretches[stretches.length - 1]] : stretches;
  return kept.flatMap((s, i) => s.tuples.map((t) => [i, t[1], COUNTED.has(t[1]) ? t[2] : 1, ...(t[3] ? [t[3]] : [])])).sort(compareTuples);
}

export const barSecFor = (nBars) => Math.min(RECEIPT_BAR_SEC, Math.max(0.5, RECEIPT_MAX_SECONDS / Math.max(1, nBars)));

export const canonical = (tuples) => JSON.stringify([...tuples].sort(compareTuples));
export const hashTuples = (tuples) => createHash("sha256").update(canonical(tuples)).digest("hex");

/** Receipt tuples -> { source, score (compiled, as a JSON string), hash, bars, barSec }. */
export function buildReceipt(receiptTuples) {
  const nBars = Math.max(0, ...receiptTuples.map((t) => t[0])) + 1;
  const barSec = barSecFor(nBars);
  const bars = planAll(groupBars(receiptTuples, nBars));
  const source = songSource(bars, { barSec, loop: false, title: "Silent Night receipt" });
  const { score, warnings } = compileProgram(evaluate(source));
  if (warnings.length) throw new Error("receipt song has warnings: " + warnings.join("; "));
  return { source, score: JSON.stringify(score), hash: hashTuples(receiptTuples), bars: nBars, barSec };
}

const nearest = (v, table) => table.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(table[best] - v) ? i : best), 0);
const progOf = (note) => Object.entries(KNOCK_NOTE).find(([, n]) => n === note)?.[0] ?? "a program";

/** Read a compiled score (JSON string or object) back into the receipt tuple list. */
export function decodeScore(scoreJson) {
  const score = typeof scoreJson === "string" ? JSON.parse(scoreJson) : scoreJson;
  const perBar = new Map();
  for (const e of score.events) {
    const bar = Math.floor(e.t * score.cps + 1e-6); // t is in seconds, cps is bars per second
    const name = score.tracks[e.track].name;
    if (!perBar.has(bar)) perBar.set(bar, {});
    (perBar.get(bar)[name] ??= []).push(e);
  }
  const out = [];
  for (const [bar, tr] of [...perBar].sort((a, b) => a[0] - b[0])) {
    const push = (cls, count = 1, prog) => out.push(prog ? [bar, cls, count, prog] : [bar, cls, count]);
    if (tr.choir) push("model", nearest(tr.choir[0].p.gain, MODEL_GAIN) + 1);
    if (tr.celesta) push("activity", Math.min(3, tr.celesta.length));
    if (tr.bellsEnter) push("door_open");
    if (tr.cross) push("door_cross");
    if (tr.cadence) push("door_close");
    if (tr.doorbell) push("waiting");
    if (tr.knockThud) push("blocked", nearest(tr.knockThud[0].p.gain, KNOCK_GAIN) + 1, progOf(tr.knockThud[0].note));
    if (tr.endChoir) push("end");
  }
  return out.sort(compareTuples);
}

/** Decode and verify against a hash. Returns { ok, tuples, hash }. */
export function verifyReceipt(scoreJson, expectedHash) {
  const tuples = decodeScore(scoreJson);
  const hash = hashTuples(tuples);
  return { ok: hash === expectedHash, tuples, hash };
}

export { CLASSES };
