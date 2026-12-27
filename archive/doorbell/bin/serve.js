#!/usr/bin/env node
// node bin/serve.js [--port 8787] [--replay events.jsonl [--speed 1]] [--stdin]
// Starts the live speaker on 127.0.0.1. Open the printed URL and click once to start the sound.
import { startSpeaker } from "../src/server.js";
import { replayFile, stdinEvents } from "../src/sources.js";

const args = process.argv.slice(2);
const opt = (name, d) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : d);
const speaker = await startSpeaker({ port: Number(opt("port", 8787)) });
console.log(`speaker: http://127.0.0.1:${speaker.port}/  (click the page once to start the sound)`);

if (args.includes("--replay")) {
  // Timed replay: each event is ingested when its own time says, so bars fall as they did.
  const speed = Number(opt("speed", 1));
  const events = [];
  for await (const e of replayFile(opt("replay"))) events.push(e);
  const t0 = opt("t0") ? Number(opt("t0")) : (events.find((e) => typeof e.time === "number")?.time ?? 0);
  const start = Date.now();
  for (const e of events) {
    const wait = ((e.time ?? t0) - t0) / speed - (Date.now() - start);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    speaker.ingest(e);
  }
  console.log("replay finished");
}
if (args.includes("--stdin")) {
  for await (const e of stdinEvents()) speaker.ingest(e);
  console.log("stdin closed");
}
