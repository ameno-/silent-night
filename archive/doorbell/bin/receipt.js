#!/usr/bin/env node
// node bin/receipt.js <events.jsonl | -> [outDir]   Reduce a session and write its receipt.
import { replayFile, stdinEvents } from "../src/sources.js";
import { reduceSession, writeReceipt } from "../src/session.js";

const [input, dir = "out"] = process.argv.slice(2);
if (!input) {
  console.error("usage: receipt.js <events.jsonl | -> [outDir]");
  process.exit(2);
}
const events = [];
for await (const e of input === "-" ? stdinEvents() : replayFile(input)) events.push(e);
const r = writeReceipt(reduceSession(events), dir);
console.log(`receipt: ${r.bars} bars, ${r.barSec}s each, sha256 ${r.hash}, decode ${r.verify.ok ? "ok" : "FAILED"}`);
process.exit(r.verify.ok ? 0 : 1);
