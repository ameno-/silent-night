// The phone channel: a notifier that talks to one Telegram chat by long polling the Bot API.
//
// Notifier interface (the daemon works the same with none):
//   start(actions)  actions = { open_door(), release(sha), refuse(sha), close_room(), status() }, each returns [code, body]
//   notify(event)   event = { type, ... } with only counts, sizes, hashes and a program from the fixed list
//   stop()
//
// PRIVACY. Every outgoing text is a fixed sentence plus sizes, hashes, counts and a program name
// from PROGRAMS. Nothing from an event or a note is ever put in a message. Errors are logged as
// "telegram <method> failed status=N" (the token is in the URL, so URLs and bodies are never logged).
import { execFile } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, basename } from "node:path";
import { PROGRAMS } from "./reducer.js";

const SHA = /^[0-9a-f]{64}$/;

export function loadTelegram(home, opts = {}) {
  const read = (f) => (existsSync(join(home, f)) ? readFileSync(join(home, f), "utf8").trim() : "");
  const token = read("telegram-token");
  const chat = read("telegram-chat");
  return token && chat ? createTelegram({ token, chat, ...opts }) : null;
}

const button = (text, data) => ({ text, callback_data: data });
const menuKeys = { inline_keyboard: [[button("Open door", "open"), button("Close room", "close")]] };
const confirmKeys = { inline_keyboard: [[button("Yes, close the room", "c1"), button("Keep it open", "c0")]] };

export function createTelegram({
  token, chat, base = "https://api.telegram.org", log = () => {}, pollSeconds = 25, ffmpeg = "ffmpeg", fetchImpl = fetch,
}) {
  chat = String(chat);
  let actions = null;
  let stopped = false;
  let abort = null;
  let loop = null;

  async function call(method, body, form) {
    try {
      const res = await fetchImpl(`${base}/bot${token}/${method}`, {
        method: "POST",
        headers: form ? undefined : { "content-type": "application/json" },
        body: form ?? JSON.stringify(body),
        signal: method === "getUpdates" ? abort?.signal : undefined,
      });
      if (!res.ok) {
        log(`telegram ${method} failed status=${res.status}`);
        return null;
      }
      return (await res.json()).result ?? null;
    } catch {
      if (!stopped) log(`telegram ${method} failed status=0`);
      return null;
    }
  }

  const send = (text, keys) => call("sendMessage", { chat_id: chat, text, ...(keys ? { reply_markup: keys } : {}) });
  const dropKeys = (msg) => call("editMessageReplyMarkup", { chat_id: chat, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
  const toast = (q, text) => call("answerCallbackQuery", { callback_query_id: q.id, text });

  const ffmpegAudio = (wav) =>
    new Promise((ok) => {
      const out = wav.replace(/\.wav$/, "") + ".m4a";
      execFile(ffmpeg, ["-y", "-loglevel", "error", "-i", wav, "-af", "volume=-1.5dB", "-c:a", "aac", "-b:a", "96k", out], (err) => ok(!err && existsSync(out) ? out : null));
    });

  async function sendReceipt(wav, caption) {
    const form = (file, mime, field, extra) => {
      const f = new FormData();
      f.set("chat_id", chat);
      f.set("caption", extra);
      f.set(field, new Blob([readFileSync(file)], { type: mime }), basename(file));
      return f;
    };
    const small = (p) => existsSync(p) && statSync(p).size > 0;
    if (!small(wav)) return send(caption);
    const m4a = await ffmpegAudio(wav);
    if (m4a) return call("sendAudio", null, form(m4a, "audio/mp4", "audio", caption));
    return call("sendDocument", null, form(wav, "audio/wav", "document", caption + " (sent as a wav file: ffmpeg is not installed here)"));
  }

  const knock = (prog, count) => {
    const who = PROGRAMS.includes(prog) ? (prog === "a program" ? "A program" : prog) : "A program";
    return `Knock. ${who} in the room tried to leave. Blocked.${count > 1 ? ` (${Math.min(3, count)} times)` : ""}`;
  };
  const short = (sha) => (SHA.test(sha) ? sha.slice(0, 8) + "…" : "?");

  async function notify(ev) {
    if (stopped) return;
    switch (ev.type) {
      case "room_open":
        return send("Room open. I can hear it. I can't see in.", menuKeys);
      case "door_open":
        return send("Door open. One note, then it closes.");
      case "knock":
        return send(knock(ev.program, ev.count ?? 1));
      case "note":
        return send(`One note in the outbox: ${Number(ev.size) | 0} bytes, sha256 ${short(ev.sha256)}. Release?`, {
          inline_keyboard: [[button("Release", "r:" + ev.sha256.slice(0, 16)), button("Refuse", "x:" + ev.sha256.slice(0, 16))]],
        });
      case "door_closed":
        return send("Door closed.");
      case "room_closed":
        return sendReceipt(ev.wav, `Room closed. Receipt below. sha256 ${short(ev.sha256)}`);
    }
  }

  async function onCallback(q) {
    const data = String(q.data ?? "");
    const msg = q.message;
    if (data === "open") {
      const [code] = await actions.open_door();
      return toast(q, code === 200 ? "Opening the door" : "The door cannot open now");
    }
    if (data === "close") {
      await toast(q, "");
      return send("Close the room? This ends the session and destroys the conversation.", confirmKeys);
    }
    if (data === "c0") {
      await dropKeys(msg);
      return toast(q, "Kept open");
    }
    if (data === "c1") {
      await dropKeys(msg);
      const [code] = await actions.close_room();
      return toast(q, code === 200 ? "Room closed" : "Already closed");
    }
    const m = /^([rx]):([0-9a-f]{16})$/.exec(data);
    if (m) {
      const waiting = actions.status().note;
      if (!waiting || !waiting.sha256.startsWith(m[2])) return toast(q, "That note is no longer waiting");
      const [code] = await (m[1] === "r" ? actions.release : actions.refuse)(waiting.sha256);
      await dropKeys(msg);
      return toast(q, code === 200 ? (m[1] === "r" ? "Released" : "Refused") : "Could not do that");
    }
  }

  async function onUpdate(u) {
    const q = u.callback_query;
    if (q) {
      if (String(q.message?.chat?.id) !== chat) return; // any other chat is ignored
      return onCallback(q);
    }
    const m = u.message;
    if (!m || String(m.chat?.id) !== chat) return;
    if (m.text === "/start" || m.text === "/menu") return notify({ type: "room_open" });
  }

  async function poll() {
    let offset = 0;
    while (!stopped) {
      abort = new AbortController();
      const updates = await call("getUpdates", { offset, timeout: pollSeconds, allowed_updates: ["message", "callback_query"] });
      if (!updates) {
        if (!stopped) await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      for (const u of updates) {
        offset = Math.max(offset, u.update_id + 1);
        try { await onUpdate(u); } catch { log("telegram update failed"); }
      }
    }
  }

  return {
    start(a) {
      actions = a;
      loop = poll();
    },
    notify,
    async stop() {
      stopped = true;
      abort?.abort();
      await loop;
    },
  };
}
