import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { demoSession } from "../src/demo-session.js";
import { reduceSession, writeReceipt } from "../src/session.js";
import { summarize } from "../src/summary.js";

const BIN = new URL("../bin/doorbell", import.meta.url).pathname;
const run = (dir) => new Promise((ok) => execFile(process.execPath, [BIN, "verify", dir], (e, out, err) => ok({ code: e?.code ?? 0, out, err })));

function receiptDir() {
  const dir = mkdtempSync(join(tmpdir(), "sn-verify-"));
  writeReceipt(reduceSession(demoSession()), dir, { wav: false });
  return dir;
}

test("summarize: plain words from tuples only", () => {
  const t = [[0, "model", 3], [1, "model", 1], [2, "blocked", 1, "python3"], [4, "blocked", 1, "curl"], [5, "blocked", 1, "a program"], [6, "door_open", 1], [7, "door_cross", 1], [8, "door_close", 1], [9, "end", 1]];
  assert.equal(summarize(t), "at least 4 model calls, 3 blocked (python3, curl, a program), door opened once, 1 note out, room closed properly");
});

test("verify: untouched receipt passes, an edited score fails with exit 1", async () => {
  const dir = receiptDir();
  const ok = await run(dir);
  assert.equal(ok.code, 0);
  assert.match(ok.out, /^OK: .*\n.*2 blocked \(python3, curl\).*door opened once, 1 note out/s);

  const f = join(dir, "receipt.score.json");
  const score = JSON.parse(readFileSync(f, "utf8"));
  score.events.find((e) => score.tracks[e.track].name === "knockThud").note += 1;
  writeFileSync(f, JSON.stringify(score));
  const bad = await run(dir);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /FAILED/);

  const meta = join(dir, "receipt.json"); // even with the file hash removed, the tuple hash catches a changed knock
  const m = JSON.parse(readFileSync(meta, "utf8")); delete m.scoreSha256; writeFileSync(meta, JSON.stringify(m));
  const bad2 = await run(dir);
  assert.equal(bad2.code, 1);
  assert.match(bad2.err, /does not match its hash/);
});
