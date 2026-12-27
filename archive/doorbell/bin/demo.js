#!/usr/bin/env node
// Replay the scripted session and write out/demo-live.wav and out/demo-receipt.wav.
import { mkdirSync, writeFileSync } from "node:fs";
import { demoSession, DEMO_BARS, DEMO_T0 } from "../src/demo-session.js";
import { replayFile } from "../src/sources.js";
import { reduceSession, liveSource, writeReceipt } from "../src/session.js";
import { renderWav } from "../src/render.js";

const out = new URL("../out/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const sessionFile = out + "demo-session.jsonl";
writeFileSync(sessionFile, demoSession().map((e) => JSON.stringify(e)).join("\n") + "\n");

const events = [];
for await (const e of replayFile(sessionFile)) events.push(e);
const tuples = reduceSession(events, { t0: DEMO_T0 });
console.log("tuples:", JSON.stringify(tuples));
writeFileSync(out + "demo-tuples.json", JSON.stringify(tuples) + "\n");

const src = liveSource(tuples, DEMO_BARS);
writeFileSync(out + "demo-live.music.js", src);
renderWav(src, out + "demo-live.wav", { tail: 3 });
const r = writeReceipt(tuples, out, { name: "demo-receipt" });
console.log("receipt bars:", r.bars, "barSec:", r.barSec, "sha256:", r.hash, "decode ok:", r.verify.ok);
if (!r.verify.ok) process.exit(1);
console.log("wrote", out + "demo-live.wav", out + "demo-receipt.wav");
