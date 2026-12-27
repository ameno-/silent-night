import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { replayFile, lines } from "../src/sources.js";
import { modelCall } from "../src/fixture-events.js";

const collect = async (it) => { const o = []; for await (const e of it) o.push(e); return o; };

test("replay and stream give the same events; junk lines are skipped", async () => {
  const text = [JSON.stringify(modelCall(1)), "not json", "", JSON.stringify(modelCall(2))].join("\n") + "\n";
  const p = join(mkdtempSync(join(tmpdir(), "sn-")), "e.jsonl");
  writeFileSync(p, text);
  const a = await collect(replayFile(p));
  const b = await collect(lines(Readable.from([text.slice(0, 40), text.slice(40)])));
  assert.equal(a.length, 2);
  assert.deepEqual(a, b);
});
