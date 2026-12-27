import test from "node:test";
import assert from "node:assert/strict";
import * as f from "../src/fixture-events.js";
import { reduce, classify, programOf, PROGRAMS } from "../src/reducer.js";
import { realEvents, fixtureEvents } from "./helpers.js";

const T0 = 1000000;
const run = (evs) => reduce(evs, { barMs: 3000, t0: T0 });

test("each class", () => {
  assert.deepEqual(run([f.modelCall(T0 + 10)]), [[0, "model", 1]]);
  assert.deepEqual(run([f.processStart(T0 + 10)]), [[0, "activity", 1]]);
  assert.deepEqual(run([f.fileEvent(T0 + 10)]), [[0, "activity", 1]]);
  assert.deepEqual(run([f.doorOpen(T0 + 3010)]), [[1, "door_open", 1]]);
  assert.deepEqual(run([f.doorCross(T0 + 6010)]), [[2, "door_cross", 1]]);
  assert.deepEqual(run([f.doorClose(T0 + 9010)]), [[3, "door_close", 1]]);
  assert.deepEqual(run([f.blockedCall(T0 + 10)]), [[0, "blocked", 1, "curl"]]);
});

test("count is capped at 3 and bars are quantized", () => {
  const evs = Array.from({ length: 7 }, (_, i) => f.modelCall(T0 + 100 + i));
  assert.deepEqual(run(evs), [[0, "model", 3]]);
  assert.deepEqual(run([f.modelCall(T0 + 2999), f.modelCall(T0 + 3000)]), [[0, "model", 1], [1, "model", 1]]);
});

test("programs map to the fixed list", () => {
  assert.equal(programOf(f.blockedCall(0, "/usr/bin/python3.12").actor && f.blockedCall(0, "/usr/bin/python3.12")), "python3");
  assert.equal(programOf(f.blockedCall(0, "/usr/bin/curl")), "curl");
  assert.equal(programOf(f.blockedCall(0, "/usr/local/bin/node")), "node");
  assert.equal(programOf(f.blockedCall(0, "/usr/bin/wget")), "a program");
  assert.equal(programOf({}), "a program");
  const progs = run(["/usr/bin/ruby", "/opt/evil-tool"].map((p, i) => f.blockedCall(T0 + i, p))).map((t) => t[3]);
  assert.ok(progs.every((p) => PROGRAMS.includes(p)));
});

test("control calls: waiting holds each bar until release, end closes", () => {
  const evs = [f.control(T0 + 100, "waiting"), f.control(T0 + 9100, "release"), f.control(T0 + 12100, "end")];
  assert.deepEqual(run(evs), [[0, "waiting", 1], [1, "waiting", 1], [2, "waiting", 1], [4, "end", 1]]);
});

test("unrelated events make no tuples", () => {
  assert.deepEqual(run([f.otherConfig(T0), f.network(T0, { allowed: true, rule: "github_raw" })]), []);
  assert.equal(classify({ class_uid: 4002, action: "Denied" }).cls, "blocked");
  assert.equal(classify(null), null);
});

test("real evidence: the model rule is a model tuple, denials are blocked", () => {
  const ev = realEvents();
  if (!ev.length) return;
  const tuples = reduce(ev, { barMs: 3000 });
  for (const t of tuples) assert.ok(t.length === 3 || t.length === 4);
  const denied = ev.filter((e) => e.action === "Denied").length;
  if (denied) assert.ok(tuples.some((t) => t[1] === "blocked"));
});

test("pre-reduced lines from room/events.sh map to the same tuples", async () => {
  const { execFileSync } = await import("node:child_process");
  const lines = execFileSync(new URL("./stand-in-room/events.sh", import.meta.url).pathname, { encoding: "utf8" })
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(reduce(lines, { barMs: 3000 }), [
    [0, "model", 1], [1, "blocked", 1, "curl"], [2, "door_open", 1], [3, "door_cross", 1], [4, "door_close", 1],
  ]);
  // a program outside the fixed list, an "other" rule, and unknown dispositions
  assert.deepEqual(run([f.reducedNet(T0, "denied", "other", "wget")]), [[0, "blocked", 1, "a program"]]);
  assert.deepEqual(run([f.reducedNet(T0, "denied", "other", "other")]), [[0, "blocked", 1, "a program"]]);
  assert.deepEqual(run([f.reducedNet(T0, "allowed", "other"), f.reducedNet(T0, "weird", "door"), f.reducedDoor(T0, "ajar")]), []);
  // the same events in either format give the same tuples
  assert.deepEqual(
    run([f.reducedNet(T0, "allowed", "local_model"), f.reducedNet(T0 + 3000, "allowed", "door"), f.reducedNet(T0 + 6000, "denied", "other", "node"), f.reducedDoor(T0 + 9000, "open"), f.reducedDoor(T0 + 12000, "closed")]),
    run([f.modelCall(T0), f.doorCross(T0 + 3000), f.blockedCall(T0 + 6000, "/usr/bin/node"), f.doorOpen(T0 + 9000), f.doorClose(T0 + 12000)]),
  );
});

test("several blocked requests in one bar make one tuple: counts add, first program wins", () => {
  const evs = [f.blockedCall(T0 + 1, "/usr/bin/curl"), f.blockedCall(T0 + 2, "/usr/bin/node"), f.blockedCall(T0 + 3, "/usr/bin/node")];
  assert.deepEqual(run(evs), [[0, "blocked", 3, "curl"]]);
});

test("pre-reduced door state: the initial 'closed' and repeats are not events", () => {
  assert.deepEqual(run([f.reducedDoor(T0, "closed")]), []);
  assert.deepEqual(run([f.reducedDoor(T0, "closed"), f.reducedDoor(T0 + 3000, "open"), f.reducedDoor(T0 + 6000, "open"), f.reducedDoor(T0 + 9000, "closed")]),
    [[1, "door_open", 1], [3, "door_close", 1]]);
});

test("a connection-end line from the room is accepted and ignored for now", () => {
  assert.deepEqual(run([f.reducedNet(T0, "closed", "local_model")]), []);
  assert.deepEqual(run([f.reducedNet(T0, "allowed", "local_model"), f.reducedNet(T0 + 100, "closed", "local_model")]), [[0, "model", 1]]);
});
