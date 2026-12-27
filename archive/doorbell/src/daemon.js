// The doorbell daemon: the live speaker plus a token-protected control API and the outbox
// listener. Loopback only. It keeps tuples, sizes and hashes; a note's content stays in memory
// until it is released into the outbox folder or discarded.
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { startSpeaker } from "./server.js";
import { createOutbox } from "./outbox.js";
import { writeReceipt } from "./session.js";
import { loadTelegram } from "./telegram.js";
import { lines } from "./sources.js";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SHA = /^[0-9a-f]{64}$/;

export function loadToken(file) {
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, randomBytes(32).toString("hex") + "\n", { mode: 0o600, flag: "wx" });
  }
  chmodSync(file, 0o600);
  return readFileSync(file, "utf8").trim();
}

const sameToken = (a, b) => {
  const h = (s) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
};

/**
 * Starts the daemon. Options: room (name), port (page + API), doorPort (outbox listener; 0 picks
 * one), home (default ~/SilentNight), roomDir (scripts: door-open.sh <port>, door-close.sh, down.sh),
 * openMs (door auto-close), graceMs (listener stays up to count late notes), wav (render receipt audio).
 * notifier (optional; default: Telegram when ~/SilentNight/telegram-token and telegram-chat exist, else none) gets
 * only counts, sizes, hashes and a program from the fixed list. awaitRoom: true holds "Room open" until open_room
 * (the verb that runs up.sh) succeeds; otherwise it is sent at start. log(line) receives fixed-template lines only: event names, sizes, hashes, exit codes.
 */
export async function createDaemon({
  room, port = 8788, doorPort = 19002, home = join(homedir(), "SilentNight"), roomDir = join(repo, "room"),
  openMs = 180000, graceMs = 5000, wav = true, barMs, log = (l) => console.log(l), notifier, telegramBase, ffmpeg = process.env.SILENT_NIGHT_FFMPEG, awaitRoom = false,
} = {}) {
  const token = loadToken(join(home, "api-token"));
  notifier = notifier === undefined ? loadTelegram(home, { log, ...(telegramBase ? { base: telegramBase } : {}), ...(ffmpeg ? { ffmpeg } : {}) }) : notifier;
  const pending = new Set();
  const tell = (ev) => {
    if (!notifier) return;
    const p = notifier.notify(ev).catch(() => {}).finally(() => pending.delete(p));
    pending.add(p);
  };
  const tuples = [];
  let door = "closed"; // closed | opening | open | closing | close_failed
  let note = null; // { buf, sha256, size }
  let timer = null;
  let graceTimer = null;
  let ended = false;
  let closing = null;
  let roomUp = false;

  const runScript = (name, args = []) =>
    new Promise((ok) =>
      execFile(join(roomDir, name), args, { env: { ...process.env, SILENT_NIGHT_ROOM: room }, timeout: 30000 }, (err) =>
        ok(err ? (typeof err.code === "number" ? err.code : 1) : 0)));

  const clearNote = () => {
    note?.buf.fill(0);
    note = null;
    speaker.control("release");
  };

  const outbox = createOutbox({
    onDrop: () => { speaker.control("blocked"); log("note dropped"); },
    onNote(buf, sha256) {
      note = { buf, sha256, size: buf.length };
      speaker.control("waiting");
      log(`note waiting size=${buf.length} sha256=${sha256}`);
      tell({ type: "note", size: buf.length, sha256 });
      closeDoor();
    },
  });

  async function closeDoor() {
    if (closing) return closing;
    if (door === "closed") return 0;
    closing = (async () => {
      clearTimeout(timer);
      door = "closing";
      outbox.setAccepting(false);
      let code = 1;
      for (let i = 0; i < 3 && code !== 0; i++) code = await runScript("door-close.sh");
      door = code === 0 ? "closed" : "close_failed";
      log(`door ${door} exit=${code}`);
      if (code === 0) tell({ type: "door_closed" });
      clearTimeout(graceTimer);
      graceTimer = setTimeout(() => outbox.stop(), graceMs); // late notes are still counted as blocked
      closing = null;
      return code;
    })();
    return closing;
  }

  async function openDoor() {
    if (ended) return [409, "room is closed"];
    if (door !== "closed" || note) return [409, note ? "a note is waiting" : `door is ${door}`];
    door = "opening";
    clearTimeout(graceTimer);
    try {
      await outbox.start(doorPort);
    } catch {
      door = "closed";
      return [502, "cannot listen on the door port"];
    }
    const code = await runScript("door-open.sh", [String(outbox.port)]);
    log(`door open exit=${code} port=${outbox.port}`);
    if (code !== 0) {
      await closeDoor();
      return [502, "door-open failed"];
    }
    door = "open";
    tell({ type: "door_open" });
    outbox.setAccepting(true);
    timer = setTimeout(closeDoor, openMs);
    return [200, { port: outbox.port, closesInMs: openMs }];
  }

  const writeNote = (dir) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, note.sha256 + ".bin"), note.buf, { mode: 0o600, flag: "wx" });
  };

  // open_room: start the feed from the room's creation, then bring the room up. "Room open" goes out only if up.sh succeeds.
  let feed = null;
  const stopFeed = () => { feed?.kill(); feed = null; };
  async function openRoom(docs) {
    if (ended) return [409, "room is closed"];
    if (feed || roomUp) return [409, "room is already open"];
    if (typeof docs !== "string" || !docs) return [400, "documents directory required"];
    const child = spawn(join(roomDir, "events.sh"), [room, "--from-start"], { stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, SILENT_NIGHT_ROOM: room } });
    feed = child;
    child.on("error", () => {});
    (async () => { for await (const e of lines(child.stdout)) speaker.ingest(e); })().catch(() => {});
    const out = await new Promise((ok) =>
      execFile(join(roomDir, "up.sh"), [docs], { env: { ...process.env, SILENT_NIGHT_ROOM: room }, timeout: 600000 }, (err, so, se) =>
        ok(err ? { code: typeof err.code === "number" ? err.code : 1, line: `${se}${so}`.trim().split("\n").pop() ?? "" } : { code: 0 })));
    log(`room up exit=${out.code}`);
    if (out.code !== 0) { stopFeed(); return [502, out.line || "up.sh failed"]; }
    roomUp = true;
    tell({ type: "room_open" });
    return [200, "room open"];
  }

  async function closeRoom() {
    if (ended) return [409, "room already closed"];
    ended = true;
    await closeDoor();
    if (note) clearNote();
    speaker.control("end");
    speaker.flush();
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "Z");
    const dir = join(home, "receipts", `receipt-${stamp}`);
    const r = writeReceipt(tuples, dir, { wav });
    writeFileSync(join(dir, "tuples.json"), JSON.stringify(tuples) + "\n");
    log(`receipt written sha256=${r.hash} verified=${r.verify?.ok ?? r.verify}`);
    stopFeed();
    const code = await runScript("down.sh");
    log(`room down exit=${code}`);
    tell({ type: "room_closed", sha256: r.hash, wav: wav ? join(dir, "receipt.wav") : "" });
    return [200, { dir, sha256: r.hash, verified: r.verify?.ok ?? r.verify, down: code }];
  }

  const status = () => ({
    room, door, ended, tuples: tuples.length,
    note: note ? { size: note.size, sha256: note.sha256 } : null,
  });

  async function body(req) {
    const chunks = [];
    for await (const c of req) { chunks.push(c); if (chunks.reduce((n, x) => n + x.length, 0) > 4096) break; }
    try { return JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { return {}; }
  }

  function resolveNote(release, sha256) {
    if (typeof sha256 !== "string" || !SHA.test(sha256)) return [400, "sha256 required"];
    if (!note) return [409, "no note is waiting"];
    if (sha256 !== note.sha256) { log("refused: hash mismatch"); return [400, "hash does not match the waiting note"]; }
    if (release) {
      writeNote(join(home, "outbox"));
      log(`note released size=${note.size} sha256=${note.sha256}`);
    } else log(`note refused sha256=${note.sha256}`);
    clearNote();
    return [200, "ok"];
  }

  async function api(verb, req) {
    if (verb === "status") return [200, status()];
    if (verb === "open_door") return openDoor();
    if (verb === "close_room") return closeRoom();
    if (verb === "open_room") return openRoom((await body(req)).docs);
    if (verb === "release_note" || verb === "refuse_note") {
      const { sha256 } = await body(req);
      return resolveNote(verb === "release_note", sha256);
    }
    return [404, "unknown verb"];
  }

  const route = async (req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (!path.startsWith("/api/")) return false;
    const verb = path.slice(5);
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const send = (code, v) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(typeof v === "string" ? { message: v } : v));
    if (!auth || !sameToken(auth, token)) { send(401, "unauthorized"); return true; }
    if ((verb === "status") !== (req.method === "GET")) { send(405, "wrong method"); return true; }
    try { send(...(await api(verb, req))); } catch { send(500, "failed"); }
    return true;
  };

  const speaker = await startSpeaker({ port, barMs, route, onFrame: (_bar, t) => {
    tuples.push(...t);
    for (const x of t) if (x[1] === "blocked") tell({ type: "knock", program: x[3], count: x[2] });
  } });
  log(`daemon listening port=${speaker.port} room=${room}`);
  await notifier?.start({
    open_door: openDoor, close_room: closeRoom, status,
    release: async (sha) => resolveNote(true, sha), refuse: async (sha) => resolveNote(false, sha),
  });
  if (!awaitRoom) tell({ type: "room_open" });
  return {
    port: speaker.port, token, ingest: speaker.ingest, tuples, status, outbox, home,
    async close() { stopFeed(); await Promise.all(pending); await notifier?.stop(); clearTimeout(timer); clearTimeout(graceTimer); speaker.close(); await outbox.stop(); },
  };
}
