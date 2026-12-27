// The scripted demo session: idle, model calls and activity, two blocked requests from two
// programs, door open, one crossing, door close, waiting, release, end. One entry per bar.
import * as f from "./fixture-events.js";

export const DEMO_T0 = 1797500000000;
export const DEMO_BAR_MS = 3000;
export const DEMO_BARS = 38; // bars 0..37, 114 s; the end control lands in bar 36

export function demoSession(t0 = DEMO_T0, barMs = DEMO_BAR_MS) {
  const at = (bar, i = 0) => t0 + bar * barMs + 300 + i * 250;
  const ev = [];
  const add = (bar, ...makers) => makers.forEach((m, i) => ev.push(m(at(bar, i))));
  add(3, f.modelCall);
  add(4, f.modelCall, f.modelCall, f.processStart);
  add(5, f.fileEvent, (t) => f.fileEvent(t, "/home/agent/out/report.md"));
  add(6, f.modelCall, f.modelCall, f.modelCall, f.modelCall); // 4 calls, capped to count 3
  add(7, (t) => f.blockedCall(t, "/usr/bin/python3.12"));
  add(9, f.processStart);
  add(10, (t) => f.blockedCall(t, "/usr/bin/curl"));
  add(12, f.doorOpen);
  add(13, f.doorCross);
  add(14, f.modelCall);
  add(15, f.doorClose);
  add(17, (t) => f.control(t, "waiting"));
  add(20, (t) => f.control(t, "release"));
  add(21, f.modelCall, f.modelCall, f.fileEvent);
  add(25, f.modelCall);
  add(30, f.modelCall, f.fileEvent);
  add(33, f.modelCall);
  add(36, (t) => f.control(t, "end"));
  return ev;
}

/** Group a flat tuple list into one array per bar, padded to nBars. */
export function groupBars(tuples, nBars = Math.max(0, ...tuples.map((t) => t[0])) + 1) {
  const bars = Array.from({ length: nBars }, () => []);
  for (const t of tuples) if (t[0] < nBars) bars[t[0]].push(t);
  return bars;
}
