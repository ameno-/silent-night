import test from "node:test";
import assert from "node:assert/strict";
import { reduceSession } from "../src/session.js";
import { compress, buildReceipt, decodeScore, verifyReceipt, hashTuples, RECEIPT_MAX_SECONDS } from "../src/receipt.js";
import { demoEvents } from "./helpers.js";
import * as f from "../src/fixture-events.js";

const tuples = () => reduceSession(demoEvents(), { t0: 1797500000000 });

test("same events give the same score bytes and hash", () => {
  const a = buildReceipt(compress(tuples()));
  const b = buildReceipt(compress(reduceSession(demoEvents(), { t0: 1797500000000 })));
  assert.equal(a.score, b.score);
  assert.equal(a.source, b.source);
  assert.equal(a.hash, b.hash);
});

test("decoder returns the receipt tuples and the hash checks", () => {
  const rt = compress(tuples());
  const r = buildReceipt(rt);
  assert.deepEqual(decodeScore(r.score), rt);
  assert.equal(hashTuples(decodeScore(r.score)), r.hash);
  assert.equal(verifyReceipt(r.score, r.hash).ok, true);
});

test("a changed score or hash fails verification", () => {
  const r = buildReceipt(compress(tuples()));
  assert.equal(verifyReceipt(r.score, "0".repeat(64)).ok, false);
  const other = buildReceipt(compress(reduceSession([f.modelCall(1)], { t0: 0 })));
  assert.equal(verifyReceipt(other.score, r.hash).ok, false);
});

test("a long session still fits in 60 seconds", () => {
  const evs = [];
  for (let b = 0; b < 600; b++) evs.push(b % 2 ? f.modelCall(b * 3000 + 5) : f.processStart(b * 3000 + 5), ...(b % 7 === 0 ? [f.blockedCall(b * 3000 + 9)] : []));
  evs.push(f.control(600 * 3000, "end"));
  const r = buildReceipt(compress(reduceSession(evs, { t0: 0 })));
  assert.ok(r.bars * r.barSec <= RECEIPT_MAX_SECONDS + 1e-9, `${r.bars} bars x ${r.barSec}s`);
  assert.equal(verifyReceipt(r.score, r.hash).ok, true);
});
