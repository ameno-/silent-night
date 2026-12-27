import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, existsSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createDaemon } from "../src/daemon.js";
import { verifyReceipt } from "../src/receipt.js";
import * as f from "../src/fixture-events.js";

const CANARY = "ZXQCANARY7731";
const ROOM_DIR = new URL("./stand-in-room/", import.meta.url).pathname;
const SEND = new URL("../door/send_note.py", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => createHash("sha256").update(s).digest("hex");

function allFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(join(dir, e.name)) : [join(dir, e.name)]));
}

async function start(extra = {}) {
  const home = mkdtempSync(join(tmpdir(), "sn-home-"));
  const calls = join(home, "calls.log");
  process.env.STAND_IN_LOG = calls;
  const logs = [];
  const d = await createDaemon({ room: "testroom", port: 0, doorPort: 0, home, roomDir: ROOM_DIR, barMs: 150, graceMs: 400, wav: false, log: (l) => logs.push(l), ...extra });
  const call = async (verb, body, token = d.token) => {
    const get = verb === "status";
    const r = await fetch(`http://127.0.0.1:${d.port}/api/${verb}`, {
      method: get ? "GET" : "POST", headers: { authorization: `Bearer ${token}` }, body: get ? undefined : JSON.stringify(body ?? {}),
    });
    return { code: r.status, json: await r.json() };
  };
  const send = (file, port) =>
    new Promise((ok) => execFile("python3", ["-I", SEND, file], { env: { ...process.env, SILENT_NIGHT_OUTBOX: `http://127.0.0.1:${port}/note` } }, (err, out) => ok({ code: err ? 1 : 0, out })));
  const calllog = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");
  return { d, home, logs, call, send, calllog };
}

test("the API refuses a missing or wrong token", async () => {
  const s = await start();
  try {
    assert.equal((await s.call("status", null, "nope")).code, 401);
    assert.equal((await fetch(`http://127.0.0.1:${s.d.port}/api/status`)).status, 401);
    assert.equal((await s.call("status")).code, 200);
    assert.equal(statSync(join(s.home, "api-token")).mode & 0o777, 0o600);
  } finally { await s.d.close(); }
});

test("one session: note arrives, hash mismatch refused, release, late note blocked, receipt verifies", async () => {
  const s = await start();
  try {
    const events = [f.reducedNet(Date.now(), "allowed", "local_model"), f.reducedNet(Date.now(), "denied", "other", "curl")];
    for (const e of events) s.d.ingest({ ...e, host: CANARY });
    const note = join(s.home, "note.txt");
    const content = `private note ${CANARY}`;
    writeFileSync(note, content);

    const open = await s.call("open_door");
    assert.equal(open.code, 200);
    assert.match(s.calllog(), new RegExp(`open ${open.json.port} room=testroom`));
    assert.equal((await s.call("open_door")).code, 409); // already open

    const sent = await s.send(note, open.json.port);
    assert.equal(sent.code, 0);
    assert.match(sent.out, new RegExp(`sha256=${sha(content)} size=${content.length}`));
    await sleep(50);
    let st = (await s.call("status")).json;
    assert.deepEqual(st.note, { size: content.length, sha256: sha(content) });
    assert.equal(JSON.stringify(st).includes(CANARY), false);
    assert.match(s.calllog(), /close room=testroom/); // closed after the one note

    // a second note, after the close, is dropped and counted as blocked
    const late = await s.send(note, open.json.port);
    assert.equal(late.code, 1);

    assert.equal((await s.call("release_note", { sha256: sha("something else") })).code, 400);
    assert.equal((await s.call("release_note", { sha256: "zz" })).code, 400);
    assert.equal(existsSync(join(s.home, "outbox")), false);
    assert.equal((await s.call("release_note", { sha256: sha(content) })).code, 200);
    assert.equal(readFileSync(join(s.home, "outbox", sha(content) + ".bin"), "utf8"), content);
    assert.equal(statSync(join(s.home, "outbox", sha(content) + ".bin")).mode & 0o777, 0o600);
    st = (await s.call("status")).json;
    assert.equal(st.note, null);
    assert.equal((await s.call("release_note", { sha256: sha(content) })).code, 409);

    await sleep(500);
    const end = await s.call("close_room");
    assert.equal(end.code, 200);
    assert.equal(end.json.verified, true);
    assert.match(s.calllog(), /down room=testroom/);
    assert.equal((await s.call("close_room")).code, 409);

    const dir = end.json.dir;
    const meta = JSON.parse(readFileSync(join(dir, "receipt.json"), "utf8"));
    assert.ok(verifyReceipt(readFileSync(join(dir, "receipt.score.json"), "utf8"), meta.sha256).ok);
    const t = JSON.parse(readFileSync(join(dir, "tuples.json"), "utf8"));
    const classes = new Set(t.map((x) => x[1]));
    for (const c of ["model", "blocked", "waiting", "end"]) assert.ok(classes.has(c), c);
    assert.ok(t.filter((x) => x[1] === "blocked").reduce((n, x) => n + x[2], 0) >= 2); // the curl denial and the late note

    // privacy: the canary is in no log and no receipt file; the note is only in the outbox
    assert.ok(!s.logs.join("\n").includes(CANARY));
    for (const file of allFiles(join(s.home, "receipts"))) assert.ok(!readFileSync(file).includes(CANARY), file);
  } finally { await s.d.close(); }
});

test("refusing a note clears waiting and writes nothing; the door times out by itself", async () => {
  const s = await start({ openMs: 200 });
  try {
    const open = await s.call("open_door");
    await sleep(500);
    assert.match(s.calllog(), /close room=testroom/);
    assert.equal((await s.call("status")).json.door, "closed");

    const note = join(s.home, "n.txt");
    writeFileSync(note, "x");
    const o2 = await s.call("open_door");
    await s.send(note, o2.json.port);
    await sleep(50);
    assert.equal((await s.call("refuse_note", { sha256: sha("x") })).code, 200);
    assert.equal((await s.call("status")).json.note, null);
    assert.equal(existsSync(join(s.home, "outbox")), false);
    void open;
  } finally { await s.d.close(); }
});

test("a failing door-open script closes the door and reports 502", async () => {
  const s = await start({ roomDir: join(tmpdir(), "no-such-room-dir") });
  try {
    assert.equal((await s.call("open_door")).code, 502);
    assert.equal((await s.call("status")).json.door, "close_failed");
  } finally { await s.d.close(); }
});

test("open-room starts the feed, runs up.sh, and reports its one line when it fails", async () => {
  const s = await start({ awaitRoom: true });
  try {
    assert.equal((await s.call("open_room", {})).code, 400);
    const bad = await s.call("open_room", { docs: "/x/broken" });
    assert.equal(bad.code, 502);
    assert.equal(bad.json.message, "model server not answering on 127.0.0.1:1");
    const ok = await s.call("open_room", { docs: "/x/docs" });
    assert.equal(ok.code, 200);
    assert.match(s.calllog(), /up \/x\/docs room=testroom/);
    assert.equal((await s.call("open_room", { docs: "/x/docs" })).code, 409);
    await sleep(600); // the stand-in feed prints its lines; they reach the reducer
    await s.call("close_room");
    assert.ok(s.d.tuples.some((t) => t[1] === "blocked"));
  } finally { await s.d.close(); }
});
