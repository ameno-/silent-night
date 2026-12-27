import { createHash } from "node:crypto";
// Whole-session helpers shared by the demo and the receipt command.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { reduce } from "./reducer.js";
import { planAll } from "./plan.js";
import { songSource } from "./song.js";
import { groupBars } from "./demo-session.js";
import { compress, buildReceipt, verifyReceipt } from "./receipt.js";
import { renderWav } from "./render.js";

export const BAR_MS = 3000;

/** Events -> tuples, as the session would have produced them live. */
export const reduceSession = (events, opts = {}) => reduce(events, { barMs: BAR_MS, ...opts });

/** The session as heard live: one 3 s bar per bar of the session. */
export function liveSource(tuples, nBars) {
  return songSource(planAll(groupBars(tuples, nBars)), { barSec: BAR_MS / 1000, title: "Silent Night live" });
}

/** Write receipt.{music.js,score.json,json} and optionally the wav. Returns the verification. */
export function writeReceipt(tuples, dir, { wav = true, name = "receipt" } = {}) {
  mkdirSync(dir, { recursive: true });
  const rt = compress(tuples);
  const r = buildReceipt(rt);
  writeFileSync(join(dir, `${name}.music.js`), r.source);
  writeFileSync(join(dir, `${name}.score.json`), r.score);
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ format: "silent-night-receipt/1", sha256: r.hash, scoreSha256: createHash("sha256").update(r.score).digest("hex"), bars: r.bars, barSec: r.barSec }, null, 2) + "\n");
  if (wav) renderWav(r.source, join(dir, `${name}.wav`), { tail: 3 });
  return { ...r, receiptTuples: rt, verify: verifyReceipt(r.score, r.hash) };
}
