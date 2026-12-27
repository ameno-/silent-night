import test from "node:test";
import assert from "node:assert/strict";
import { reduceSession, liveSource } from "../src/session.js";
import { compress, buildReceipt } from "../src/receipt.js";
import * as f from "../src/fixture-events.js";
import { realEvents, fixtureEvents, demoEvents, plantCanary, countStrings } from "./helpers.js";

const CANARY = "ZXQCANARY7731";

function captureLogs(fn) {
  const logs = [];
  const wrap = (orig) => (...a) => (logs.push(a.map(String).join(" ")), true);
  const o = { out: process.stdout.write, err: process.stderr.write, log: console.log, warn: console.warn, error: console.error };
  process.stdout.write = wrap(); process.stderr.write = wrap();
  console.log = console.warn = console.error = (...a) => logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  try { fn(); } finally {
    process.stdout.write = o.out; process.stderr.write = o.err; console.log = o.log; console.warn = o.warn; console.error = o.error;
  }
  return logs;
}

for (const [name, events] of [["fixtures", fixtureEvents()], ["demo session", demoEvents()], ["real evidence", realEvents()]]) {
  test(`canary never leaves the reducer: ${name}`, () => {
    assert.ok(events.length > 0, "no events");
    const planted = events.map((e) => plantCanary(e, CANARY));
    assert.ok(planted.every((e, i) => countStrings(e) === countStrings(events[i])));
    assert.ok(planted.some((e) => JSON.stringify(e).includes(CANARY)), "canary was planted");
    let tuples, source, score, hash;
    const logs = captureLogs(() => {
      tuples = reduceSession(planted);
      const nBars = Math.max(0, ...tuples.map((t) => t[0])) + 1;
      source = liveSource(tuples, nBars);
      const r = buildReceipt(compress(tuples));
      score = r.score; hash = r.hash;
    });
    assert.ok(tuples.length > 0 || name === "real evidence");
    for (const [what, text] of [["tuples", JSON.stringify(tuples)], ["song source", source], ["score", score], ["hash", hash], ["logs", logs.join("\n")]])
      assert.ok(!text.includes(CANARY), `canary found in ${what}`);
  });

  test(`planted events give the same tuples as clean ones: ${name}`, () => {
    assert.deepEqual(reduceSession(events.map((e) => plantCanary(e, CANARY))), reduceSession(events));
  });
}

test("canary in a pre-reduced line never reaches tuples or score", () => {
  const evs = [f.reducedNet(1000, "allowed", "local_model"), f.reducedNet(4000, "denied", "other", "curl"), f.reducedDoor(7000, "open")];
  const dirty = evs.map((e) => ({ ...e, host: "h-" + CANARY, path: "/p/" + CANARY, extra: { cmd: CANARY } }));
  const t = reduceSession(dirty);
  assert.deepEqual(t, reduceSession(evs));
  const hostile = reduceSession([{ ...evs[1], program: "curl " + CANARY }]);
  assert.ok(!JSON.stringify(hostile).includes(CANARY));
  assert.ok(!buildReceipt(compress(t)).score.includes(CANARY));
});

test("no host, path, url or command text in demo tuples or score", () => {
  const tuples = reduceSession(demoEvents());
  const text = JSON.stringify(tuples) + buildReceipt(compress(tuples)).score;
  for (const s of ["example", "evil", "/home", "/v1", "sk-123", "Bearer", "analyze.py", "report.md", "4821", "5921024"]) assert.ok(!text.includes(s), s);
});
