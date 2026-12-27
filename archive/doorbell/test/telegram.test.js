import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, existsSync, readdirSync, chmodSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { createDaemon } from "../src/daemon.js";
import { createTelegram } from "../src/telegram.js";
import * as f from "../src/fixture-events.js";

const CANARY = "ZXQCANARY7731";
const CHAT = "4242";
const ROOM_DIR = new URL("./stand-in-room/", import.meta.url).pathname;
const SEND = new URL("../door/send_note.py", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in for the Telegram Bot API: records every request body, serves queued updates to getUpdates.
async function stubBotApi() {
  const calls = []; // { method, raw: Buffer, json }
  const queue = [];
  let id = 0;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    const method = req.url.split("/").pop();
    let json = null;
    try { json = JSON.parse(raw.toString()); } catch { /* multipart */ }
    if (method === "getUpdates") {
      const end = Date.now() + 300;
      while (!queue.length && Date.now() < end) await sleep(20);
      return res.end(JSON.stringify({ ok: true, result: queue.splice(0) }));
    }
    calls.push({ method, raw, json, url: req.url });
    res.end(JSON.stringify({ ok: true, result: { message_id: ++id } }));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  return {
    base: `http://127.0.0.1:${server.address().port}`,
    calls,
    push: (u) => queue.push({ update_id: ++id, ...u }),
    texts: () => calls.filter((c) => c.method === "sendMessage").map((c) => c.json.text),
    close: () => server.close(),
  };
}
const press = (data, chat = CHAT) => ({ callback_query: { id: "q" + data, data, message: { message_id: 1, chat: { id: Number(chat) } } } });
const waitFor = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(30); } return false; };

test("phone channel: wording, buttons, other chats ignored, confirm before close, no content in messages", async () => {
  const api = await stubBotApi();
  const home = mkdtempSync(join(tmpdir(), "sn-tg-"));
  writeFileSync(join(home, "telegram-token"), "123:TESTTOKEN\n");
  writeFileSync(join(home, "telegram-chat"), CHAT + "\n");
  const calls = join(home, "calls.log");
  process.env.STAND_IN_LOG = calls;
  const logs = [];
  const d = await createDaemon({ room: "testroom", port: 0, doorPort: 0, home, roomDir: ROOM_DIR, barMs: 120, graceMs: 200, wav: true, telegramBase: api.base, log: (l) => logs.push(l) });
  try {
    assert.ok(await waitFor(() => api.texts().length >= 1));
    assert.equal(api.texts()[0], "Room open. I can hear it. I can't see in.");
    const menu = api.calls.find((c) => c.method === "sendMessage").json.reply_markup.inline_keyboard[0].map((b) => b.text);
    assert.deepEqual(menu, ["Open door", "Close room"]);

    // another chat cannot do anything
    api.push(press("open", "999"));
    await sleep(500);
    assert.equal(existsSync(calls), false);

    api.push(press("open"));
    assert.ok(await waitFor(() => api.texts().includes("Door open. One note, then it closes.")));
    const port = d.outbox.port;

    // events with a canary in every extra field; a hostile program name
    d.ingest({ ...f.reducedNet(Date.now(), "denied", "other", "curl " + CANARY), host: CANARY, path: "/" + CANARY });
    d.ingest({ ...f.reducedNet(Date.now(), "denied", "other", "python3"), host: CANARY });
    assert.ok(await waitFor(() => api.texts().some((t) => t.startsWith("Knock."))));

    const content = `note body ${CANARY}`;
    const file = join(home, "n.txt");
    writeFileSync(file, content);
    await new Promise((ok) => execFile("python3", ["-I", SEND, file], { env: { ...process.env, SILENT_NIGHT_OUTBOX: `http://127.0.0.1:${port}/note` } }, ok));
    assert.ok(await waitFor(() => api.texts().some((t) => t.startsWith("One note in the outbox"))));
    const sha = d.status().note.sha256;
    const noteMsg = api.calls.filter((c) => c.method === "sendMessage").find((c) => c.json.text.startsWith("One note"));
    assert.equal(noteMsg.json.text, `One note in the outbox: ${content.length} bytes, sha256 ${sha.slice(0, 8)}…. Release?`);
    assert.deepEqual(noteMsg.json.reply_markup.inline_keyboard[0].map((b) => b.text), ["Release", "Refuse"]);
    assert.ok(noteMsg.json.reply_markup.inline_keyboard[0].every((b) => Buffer.byteLength(b.callback_data) <= 64));
    assert.ok(await waitFor(() => api.texts().includes("Door closed.")));

    api.push(press("r:" + sha.slice(0, 16), "999")); // wrong chat: ignored
    await sleep(500);
    assert.ok(d.status().note);
    api.push(press("r:" + "0".repeat(16))); // wrong hash: nothing released
    await sleep(500);
    assert.ok(d.status().note);
    api.push(press("r:" + sha.slice(0, 16)));
    assert.ok(await waitFor(() => d.status().note === null));
    assert.ok(existsSync(join(home, "outbox", sha + ".bin")));

    // close asks once, then closes only on the yes
    api.push(press("close"));
    assert.ok(await waitFor(() => api.texts().some((t) => t.startsWith("Close the room?"))));
    api.push(press("c0"));
    await sleep(500);
    assert.equal(d.status().ended, false);
    api.push(press("close"));
    await waitFor(() => api.texts().filter((t) => t.startsWith("Close the room?")).length === 2);
    api.push(press("c1"));
    assert.ok(await waitFor(() => d.status().ended, 30000));
    assert.ok(await waitFor(() => api.calls.some((c) => c.method === "sendDocument" || c.method === "sendAudio"), 30000));
    const rc = api.calls.find((c) => c.method === "sendDocument" || c.method === "sendAudio");
    assert.ok(rc.raw.length > 10000); // the receipt wav
    assert.match(rc.raw.toString("utf8"), /Room closed\. Receipt below\. sha256 [0-9a-f]{8}…/);
    assert.match(rc.raw.toString("utf8"), /ffmpeg is not installed|filename="receipt\.m4a"/);

    // privacy: no outgoing body (JSON, multipart, wav bytes) or log line holds the canary or the note text
    for (const c of api.calls) {
      assert.ok(!c.raw.includes(CANARY), c.method);
      assert.ok(!c.raw.includes("note body"), c.method);
    }
    assert.ok(api.texts().includes("Knock. curl in the room tried to leave. Blocked.") || api.texts().includes("Knock. python3 in the room tried to leave. Blocked. (2 times)") || api.texts().some((t) => /^Knock\. (curl|python3|A program)/.test(t)));
    for (const t of api.texts()) assert.ok(!/ZXQ|example|http|\/home/.test(t), t);
    assert.ok(!logs.join("\n").includes("TESTTOKEN"));
    assert.ok(!logs.join("\n").includes(CANARY));
  } finally { await d.close(); api.close(); }
});

test("without the token or chat file the daemon makes no phone traffic", async () => {
  const api = await stubBotApi();
  const home = mkdtempSync(join(tmpdir(), "sn-tg-none-"));
  writeFileSync(join(home, "telegram-token"), "123:TESTTOKEN\n"); // chat file missing
  const d = await createDaemon({ room: "r", port: 0, doorPort: 0, home, roomDir: ROOM_DIR, wav: false, telegramBase: api.base, log: () => {} });
  try { await sleep(400); assert.equal(api.calls.length, 0); } finally { await d.close(); api.close(); }
});

test("receipt goes out as compressed audio when ffmpeg exists, as a wav document when not", async () => {
  const api = await stubBotApi();
  const dir = mkdtempSync(join(tmpdir(), "sn-ff-"));
  const wav = join(dir, "receipt.wav");
  writeFileSync(wav, Buffer.alloc(2000, 1));
  const fake = join(dir, "ffmpeg");
  writeFileSync(fake, '#!/bin/sh\nfor a; do out=$a; done\necho compressed > "$out"\n');
  chmodSync(fake, 0o755);
  const sha = "ab".repeat(32);
  const withFfmpeg = createTelegram({ token: "t", chat: CHAT, base: api.base, ffmpeg: fake, pollSeconds: 1 });
  await withFfmpeg.notify({ type: "room_closed", sha256: sha, wav });
  const without = createTelegram({ token: "t", chat: CHAT, base: api.base, ffmpeg: join(dir, "nope"), pollSeconds: 1 });
  await without.notify({ type: "room_closed", sha256: sha, wav });
  try {
    assert.deepEqual(api.calls.map((c) => c.method), ["sendAudio", "sendDocument"]);
    assert.match(api.calls[0].raw.toString(), /filename="receipt\.m4a"/);
    assert.match(api.calls[1].raw.toString(), /ffmpeg is not installed/);
    assert.match(api.calls[0].raw.toString(), /sha256 abababab…/);
  } finally { api.close(); }
});

// Real compressed-audio path with a static ffmpeg, when one is installed (see README). Skipped otherwise.
const REAL_FFMPEG = process.env.SILENT_NIGHT_FFMPEG || join(process.env.HOME, "dev/openclaw-challenge/tools/ffmpeg");
const RECEIPT_WAV = new URL("../out/demo-receipt.wav", import.meta.url).pathname;
test("real ffmpeg turns the receipt wav into a shorter m4a of the same length and level", { skip: !existsSync(REAL_FFMPEG) || !existsSync(RECEIPT_WAV) }, async () => {
  const api = await stubBotApi();
  const dir = mkdtempSync(join(tmpdir(), "sn-real-"));
  const wav = join(dir, "receipt.wav");
  writeFileSync(wav, (await import("node:fs")).readFileSync(RECEIPT_WAV));
  const tg = createTelegram({ token: "t", chat: CHAT, base: api.base, ffmpeg: REAL_FFMPEG, pollSeconds: 1 });
  await tg.notify({ type: "room_closed", sha256: "cd".repeat(32), wav });
  try {
    assert.deepEqual(api.calls.map((c) => c.method), ["sendAudio"]);
    const m4a = join(dir, "receipt.m4a");
    assert.ok(existsSync(m4a));
    const probe = (f) => new Promise((ok) => execFile(REAL_FFMPEG, ["-hide_banner", "-i", f, "-af", "volumedetect", "-f", "null", "-"], (e, so, se) => ok(se)));
    const num = (t, re) => Number(t.match(re)[1]);
    const dur = (t) => { const m = t.match(/Duration: (\d+):(\d+):([\d.]+)/); return +m[1] * 3600 + +m[2] * 60 + +m[3]; };
    const a = await probe(wav), b = await probe(m4a);
    assert.ok(Math.abs(dur(a) - dur(b)) < 0.2, `${dur(a)} vs ${dur(b)}`);
    assert.ok(statSync(m4a).size < statSync(wav).size / 4);
    assert.ok(num(b, /mean_volume: (-?[\d.]+) dB/) > -50);
    const drop = num(a, /mean_volume: (-?[\d.]+) dB/) - num(b, /mean_volume: (-?[\d.]+) dB/);
    assert.ok(drop > 1 && drop < 2, `level drop ${drop}`); // lowered about 1.5 dB so the encode cannot clip
    assert.ok(num(b, /max_volume: (-?[\d.]+) dB/) < -0.5);
  } finally { api.close(); }
});
